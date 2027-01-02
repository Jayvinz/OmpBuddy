package main

import (
	"crypto/subtle"
	"encoding/json"
	"errors"
	"log"
	"net"
	"net/http"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/gorilla/websocket"
)

const (
	closeReplaced        = 4000
	closeBadParam        = 4002
	closeAuthFailed      = 4003
	closeProtocolError   = websocket.CloseProtocolError
	closePolicyViolation = websocket.ClosePolicyViolation
	closeAgentGone       = websocket.CloseServiceRestart
	closeTryAgainLater   = websocket.CloseTryAgainLater
)

type outbound struct {
	msgType int
	data    []byte
}

// peer wraps one WebSocket connection: a single writer goroutine drains send,
// while the handler goroutine reads.
type peer struct {
	conn *websocket.Conn

	send chan outbound
	done chan struct{}

	closeOnce   sync.Once
	closeCode   int
	closeReason string

	maxQueueFrames int
	maxQueueBytes  int64
	queuedFrames   atomic.Int64
	queuedBytes    atomic.Int64
}

func newPeer(conn *websocket.Conn, maxFrames int, maxBytes int64) *peer {
	if maxFrames < 1 {
		maxFrames = 1
	}
	return &peer{
		conn:           conn,
		send:           make(chan outbound, maxFrames),
		done:           make(chan struct{}),
		maxQueueFrames: maxFrames,
		maxQueueBytes:  maxBytes,
	}
}

// TryEnqueue never blocks; false means the peer is closed or its bounds are hit.
func (p *peer) TryEnqueue(msgType int, data []byte) bool {
	select {
	case <-p.done:
		return false
	default:
	}
	if p.queuedFrames.Add(1) > int64(p.maxQueueFrames) {
		p.queuedFrames.Add(-1)
		return false
	}
	n := int64(len(data))
	if p.queuedBytes.Add(n) > p.maxQueueBytes {
		p.queuedBytes.Add(-n)
		p.queuedFrames.Add(-1)
		return false
	}
	select {
	case p.send <- outbound{msgType: msgType, data: data}:
		return true
	case <-p.done:
	default:
	}
	p.queuedBytes.Add(-n)
	p.queuedFrames.Add(-1)
	return false
}

// Close is idempotent and never blocks; writePump sends the close frame.
func (p *peer) Close(code int, reason string) {
	p.closeOnce.Do(func() {
		p.closeCode = code
		p.closeReason = reason
		close(p.done)
	})
}

func (p *peer) writePump(cfg config) {
	ticker := time.NewTicker(cfg.PingInterval)
	defer ticker.Stop()
	defer p.conn.Close()
	for {
		select {
		case msg := <-p.send:
			p.queuedFrames.Add(-1)
			p.queuedBytes.Add(-int64(len(msg.data)))
			select {
			case <-p.done:
				p.writeCloseFrame(cfg.WriteTimeout)
				return
			default:
			}
			_ = p.conn.SetWriteDeadline(time.Now().Add(cfg.WriteTimeout))
			if err := p.conn.WriteMessage(msg.msgType, msg.data); err != nil {
				return
			}
		case <-ticker.C:
			if err := p.conn.WriteControl(websocket.PingMessage, nil, time.Now().Add(cfg.WriteTimeout)); err != nil {
				return
			}
		case <-p.done:
			p.writeCloseFrame(cfg.WriteTimeout)
			return
		}
	}
}

func (p *peer) writeCloseFrame(timeout time.Duration) {
	code := p.closeCode
	if code == 0 {
		code = websocket.CloseNormalClosure
	}
	_ = p.conn.WriteControl(websocket.CloseMessage, websocket.FormatCloseMessage(code, p.closeReason), time.Now().Add(timeout))
}

type server struct {
	cfg          config
	hub          *hub
	limiter      *rateLimiter
	agentLimiter *rateLimiter
	upgrader     websocket.Upgrader
}

func newServer(cfg config) *server {
	return &server{
		cfg:          cfg,
		hub:          newHub(cfg.MaxClientsPerRoom, cfg.MaxRooms),
		limiter:      newRateLimiter(cfg.ClientRateLimit, cfg.RateLimitWindow),
		agentLimiter: newRateLimiter(cfg.AgentRateLimit, cfg.RateLimitWindow),
		upgrader:     websocket.Upgrader{HandshakeTimeout: 10 * time.Second},
	}
}

type healthResponse struct {
	OK      bool   `json:"ok"`
	Version string `json:"version"`
	Proto   int    `json:"proto"`
}

type errorResponse struct {
	Error string `json:"error"`
}

func (s *server) handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", s.handleHealthz)
	mux.HandleFunc("GET /v1/agent", s.handleAgent)
	mux.HandleFunc("GET /v1/client/{token}", s.handleClient)
	return mux
}

func (s *server) handleHealthz(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, healthResponse{OK: true, Version: serverVersion, Proto: protoVersion})
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func writeJSONError(w http.ResponseWriter, status int, code string) {
	writeJSON(w, status, errorResponse{Error: code})
}

func mustMarshal(v any) []byte {
	b, err := json.Marshal(v)
	if err != nil {
		panic(err)
	}
	return b
}

func (s *server) keyOK(got string) bool {
	if s.cfg.RegistrationKey == "" {
		return true
	}
	return subtle.ConstantTimeCompare([]byte(got), []byte(s.cfg.RegistrationKey)) == 1
}

func (s *server) prepareRead(p *peer, timeout time.Duration) {
	p.conn.SetReadLimit(s.cfg.MaxFrameBytes)
	_ = p.conn.SetReadDeadline(time.Now().Add(timeout))
	p.conn.SetPongHandler(func(string) error {
		return p.conn.SetReadDeadline(time.Now().Add(s.cfg.PongTimeout))
	})
	// Close echoes are sent by writePump so only one goroutine writes data frames.
	p.conn.SetCloseHandler(func(int, string) error { return nil })
}

func (s *server) clientIP(r *http.Request) string {
	if s.cfg.TrustProxy {
		if xff := r.Header.Get("X-Forwarded-For"); xff != "" {
			if i := strings.IndexByte(xff, ','); i >= 0 {
				xff = xff[:i]
			}
			if ip := strings.TrimSpace(xff); ip != "" {
				return ip
			}
		}
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}

func shortID(id string) string {
	if len(id) > 8 {
		return id[:8]
	}
	return id
}

func (s *server) handleAgent(w http.ResponseWriter, r *http.Request) {
	th := r.URL.Query().Get("th")
	if !validRoomHash(th) {
		writeJSONError(w, http.StatusBadRequest, "invalid_th")
		return
	}
	if !s.agentLimiter.Allow(s.clientIP(r)) {
		writeJSONError(w, http.StatusTooManyRequests, "rate_limited")
		return
	}
	conn, err := s.upgrader.Upgrade(w, r, nil)
	if err != nil {
		return
	}
	p := newPeer(conn, s.cfg.MaxQueueFrames, s.cfg.MaxQueueBytes)
	go p.writePump(s.cfg)

	roomShort := shortID(th)
	registered := false
	defer func() {
		p.Close(websocket.CloseNormalClosure, "")
		if !registered {
			return
		}
		clients := s.hub.DetachAgent(th, p)
		for _, c := range clients {
			c.Close(closeAgentGone, "agent_disconnected")
		}
		log.Printf("agent disconnected room=%s", roomShort)
	}()

	s.prepareRead(p, s.cfg.RegisterTimeout)
	msgType, data, err := p.conn.ReadMessage()
	if err != nil {
		p.Close(closeBadParam, "register_failed")
		return
	}
	if msgType != websocket.TextMessage {
		p.Close(closeBadParam, "register_required")
		return
	}
	var reg registerMessage
	if err := json.Unmarshal(data, &reg); err != nil || reg.T != "register" {
		p.Close(closeBadParam, "bad_register")
		return
	}
	if reg.Proto != protoVersion {
		p.Close(closeBadParam, "bad_proto")
		return
	}
	if !s.keyOK(reg.Key) {
		p.Close(closeAuthFailed, "unauthorized")
		return
	}

	old, oldClients, err := s.hub.AttachAgent(th, p)
	if err != nil {
		p.Close(closeTryAgainLater, err.Error())
		return
	}
	if old != nil {
		old.Close(closeReplaced, "replaced")
	}
	for _, c := range oldClients {
		c.Close(closeAgentGone, "agent_replaced")
	}
	registered = true
	if !p.TryEnqueue(websocket.TextMessage, mustMarshal(registeredMessage{T: "registered", Proto: protoVersion})) {
		return
	}
	log.Printf("agent connected room=%s", roomShort)
	_ = p.conn.SetReadDeadline(time.Now().Add(s.cfg.PongTimeout))

	for {
		msgType, data, err := p.conn.ReadMessage()
		if err != nil {
			return
		}
		if !s.hub.IsCurrentAgent(th, p) {
			return
		}
		switch msgType {
		case websocket.TextMessage:
			var ctrl agentControl
			if err := json.Unmarshal(data, &ctrl); err != nil {
				continue
			}
			switch ctrl.T {
			case "ping":
				p.TryEnqueue(websocket.TextMessage, mustMarshal(pongMessage{T: "pong"}))
			case "drop":
				reason := ctrl.Reason
				if reason == "" {
					reason = "dropped"
				}
				_, removed := s.hub.DetachClient(th, ctrl.ConnID, nil)
				if removed != nil {
					removed.Close(closeAuthFailed, reason)
				}
			}
		case websocket.BinaryMessage:
			connID, err := parseFrame(data)
			if err != nil {
				p.Close(closeProtocolError, "bad_frame")
				return
			}
			c := s.hub.Client(th, connID)
			if c == nil {
				p.Close(closePolicyViolation, "unknown_conn")
				return
			}
			if !c.TryEnqueue(websocket.BinaryMessage, data) {
				_, removed := s.hub.DetachClient(th, connID, c)
				if removed != nil {
					removed.Close(closeTryAgainLater, "slow_client")
					p.TryEnqueue(websocket.TextMessage, mustMarshal(connMessage{T: "close", ConnID: connID}))
				}
			}
		}
	}
}

func (s *server) handleClient(w http.ResponseWriter, r *http.Request) {
	token := r.PathValue("token")
	if !validToken(token) {
		writeJSONError(w, http.StatusNotFound, "not_found")
		return
	}
	roomHash := roomHashFor(token)
	if !s.hub.AgentOnline(roomHash) {
		writeJSONError(w, http.StatusServiceUnavailable, "agent_offline")
		return
	}
	if s.hub.ClientCount(roomHash) >= s.cfg.MaxClientsPerRoom {
		writeJSONError(w, http.StatusServiceUnavailable, "room_full")
		return
	}
	if !s.limiter.Allow(s.clientIP(r)) {
		writeJSONError(w, http.StatusTooManyRequests, "rate_limited")
		return
	}
	connID, err := newConnID()
	if err != nil {
		writeJSONError(w, http.StatusInternalServerError, "internal")
		return
	}
	conn, err := s.upgrader.Upgrade(w, r, nil)
	if err != nil {
		return
	}
	p := newPeer(conn, s.cfg.MaxQueueFrames, s.cfg.MaxQueueBytes)
	go p.writePump(s.cfg)

	roomShort := shortID(roomHash)
	connShort := shortID(connID)
	opened := false
	defer func() {
		p.Close(websocket.CloseNormalClosure, "")
		agent, removed := s.hub.DetachClient(roomHash, connID, p)
		if removed == nil {
			return
		}
		if opened && agent != nil {
			agent.TryEnqueue(websocket.TextMessage, mustMarshal(connMessage{T: "close", ConnID: connID}))
		}
		log.Printf("client disconnected room=%s conn=%s", roomShort, connShort)
	}()

	if err := s.hub.AttachClient(roomHash, connID, p); err != nil {
		code := closeTryAgainLater
		if errors.Is(err, errAgentOffline) {
			code = closeAgentGone
		}
		p.Close(code, err.Error())
		return
	}
	if !p.TryEnqueue(websocket.TextMessage, mustMarshal(readyMessage{T: "ready", ConnID: connID})) {
		return
	}
	if !s.hub.ForwardToAgent(roomHash, websocket.TextMessage, mustMarshal(connMessage{T: "open", ConnID: connID})) {
		p.Close(closeAgentGone, "agent_overloaded")
		return
	}
	opened = true
	log.Printf("client connected room=%s conn=%s", roomShort, connShort)

	s.prepareRead(p, s.cfg.PongTimeout)
	for {
		msgType, data, err := p.conn.ReadMessage()
		if err != nil {
			return
		}
		if msgType != websocket.BinaryMessage {
			continue
		}
		frameConnID, err := parseFrame(data)
		if err != nil {
			p.Close(closeProtocolError, "bad_frame")
			return
		}
		if frameConnID != connID {
			p.Close(closePolicyViolation, "conn_id_mismatch")
			return
		}
		if !s.hub.ForwardToAgent(roomHash, websocket.BinaryMessage, data) {
			p.Close(closeAgentGone, "agent_overloaded")
			return
		}
	}
}
