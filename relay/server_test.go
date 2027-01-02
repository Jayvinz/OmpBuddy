package main

import (
	"bytes"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gorilla/websocket"
)

func testConfig() config {
	return config{
		Addr:              ":0",
		MaxFrameBytes:     defaultMaxFrameBytes,
		MaxClientsPerRoom: defaultMaxClientsPerRoom,
		MaxRooms:          defaultMaxRooms,
		MaxQueueFrames:    defaultMaxQueueFrames,
		MaxQueueBytes:     defaultMaxQueueBytes,
		PingInterval:      defaultPingInterval,
		PongTimeout:       defaultPongTimeout,
		RegisterTimeout:   2 * time.Second,
		WriteTimeout:      2 * time.Second,
		ClientRateLimit:   defaultClientRateLimit,
		AgentRateLimit:    defaultAgentRateLimit,
		RateLimitWindow:   defaultRateLimitWindow,
	}
}

type testEnv struct {
	t   *testing.T
	srv *server
	ts  *httptest.Server
}

func newTestEnv(t *testing.T, mutate func(*config)) *testEnv {
	t.Helper()
	cfg := testConfig()
	if mutate != nil {
		mutate(&cfg)
	}
	if err := cfg.validate(); err != nil {
		t.Fatalf("test config: %v", err)
	}
	s := newServer(cfg)
	ts := httptest.NewServer(s.handler())
	t.Cleanup(ts.Close)
	return &testEnv{t: t, srv: s, ts: ts}
}

func (e *testEnv) httpURL(path string) string {
	return e.ts.URL + path
}

func (e *testEnv) wsURL(path string) string {
	return "ws" + strings.TrimPrefix(e.ts.URL, "http") + path
}

func (e *testEnv) dial(path string) *websocket.Conn {
	e.t.Helper()
	c, resp, err := websocket.DefaultDialer.Dial(e.wsURL(path), nil)
	if err != nil {
		if resp != nil {
			resp.Body.Close()
		}
		e.t.Fatalf("dial %s: %v", path, err)
	}
	e.t.Cleanup(func() { _ = c.Close() })
	return c
}

func (e *testEnv) dialAgent(th string) *websocket.Conn {
	e.t.Helper()
	return e.dial("/v1/agent?th=" + th)
}

func (e *testEnv) startAgent(th string) *websocket.Conn {
	e.t.Helper()
	c := e.dialAgent(th)
	sendJSON(e.t, c, map[string]any{"t": "register", "proto": 1})
	if got := readText(e.t, c); got["t"] != "registered" {
		e.t.Fatalf("expected registered, got %v", got)
	}
	return c
}

func (e *testEnv) connectClient(token string) (*websocket.Conn, string) {
	e.t.Helper()
	c := e.dial("/v1/client/" + token)
	ready := readText(e.t, c)
	if ready["t"] != "ready" {
		e.t.Fatalf("expected ready, got %v", ready)
	}
	id, _ := ready["connId"].(string)
	if len(id) != 22 {
		e.t.Fatalf("connId %q has len %d, want 22", id, len(id))
	}
	return c, id
}

func sendJSON(t *testing.T, c *websocket.Conn, v any) {
	t.Helper()
	b, err := json.Marshal(v)
	if err != nil {
		t.Fatal(err)
	}
	_ = c.SetWriteDeadline(time.Now().Add(2 * time.Second))
	if err := c.WriteMessage(websocket.TextMessage, b); err != nil {
		t.Fatalf("write text: %v", err)
	}
}

func readText(t *testing.T, c *websocket.Conn) map[string]any {
	t.Helper()
	_ = c.SetReadDeadline(time.Now().Add(2 * time.Second))
	mt, data, err := c.ReadMessage()
	if err != nil {
		t.Fatalf("read text: %v", err)
	}
	if mt != websocket.TextMessage {
		t.Fatalf("expected text message, got type %d (%q)", mt, data)
	}
	var m map[string]any
	if err := json.Unmarshal(data, &m); err != nil {
		t.Fatalf("decode %q: %v", data, err)
	}
	return m
}

func readBinary(t *testing.T, c *websocket.Conn) []byte {
	t.Helper()
	_ = c.SetReadDeadline(time.Now().Add(2 * time.Second))
	mt, data, err := c.ReadMessage()
	if err != nil {
		t.Fatalf("read binary: %v", err)
	}
	if mt != websocket.BinaryMessage {
		t.Fatalf("expected binary message, got type %d (%q)", mt, data)
	}
	return data
}

// expectClose reads until the connection closes and returns the close error.
func expectClose(t *testing.T, c *websocket.Conn, wantCode int) *websocket.CloseError {
	t.Helper()
	_ = c.SetReadDeadline(time.Now().Add(2 * time.Second))
	for {
		_, _, err := c.ReadMessage()
		if err == nil {
			continue
		}
		var ce *websocket.CloseError
		if !errors.As(err, &ce) {
			t.Fatalf("expected close error (code %d), got %v", wantCode, err)
		}
		if wantCode != 0 && ce.Code != wantCode {
			t.Fatalf("close code = %d (%q), want %d", ce.Code, ce.Text, wantCode)
		}
		return ce
	}
}

func makeRoom(t *testing.T) (token, th string) {
	t.Helper()
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		t.Fatal(err)
	}
	token = base64.RawURLEncoding.EncodeToString(b)
	sum := sha256.Sum256([]byte(token))
	return token, hex.EncodeToString(sum[:])
}

func makeFrame(connID string, payload []byte) []byte {
	f := make([]byte, 0, 2+len(connID)+len(payload))
	f = append(f, frameVersion, byte(len(connID)))
	f = append(f, connID...)
	f = append(f, payload...)
	return f
}

func setupConnected(t *testing.T, mutate func(*config)) (env *testEnv, agent, client *websocket.Conn, connID string) {
	t.Helper()
	env = newTestEnv(t, mutate)
	token, th := makeRoom(t)
	agent = env.startAgent(th)
	client, connID = env.connectClient(token)
	if got := readText(t, agent); got["t"] != "open" || got["connId"] != connID {
		t.Fatalf("expected open for %s, got %v", connID, got)
	}
	return env, agent, client, connID
}

func httpJSONError(t *testing.T, resp *http.Response) string {
	t.Helper()
	defer resp.Body.Close()
	var m map[string]string
	if err := json.NewDecoder(resp.Body).Decode(&m); err != nil {
		t.Fatalf("decode error body: %v", err)
	}
	return m["error"]
}

func waitFor(t *testing.T, timeout time.Duration, cond func() bool) {
	t.Helper()
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		if cond() {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatalf("condition not met within %s", timeout)
}

func TestHealthz(t *testing.T) {
	env := newTestEnv(t, nil)
	resp, err := http.Get(env.httpURL("/healthz"))
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("status = %d, want 200", resp.StatusCode)
	}
	if ct := resp.Header.Get("Content-Type"); ct != "application/json" {
		t.Fatalf("content-type = %q", ct)
	}
	var body struct {
		OK      bool   `json:"ok"`
		Version string `json:"version"`
		Proto   int    `json:"proto"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&body); err != nil {
		t.Fatal(err)
	}
	if !body.OK || body.Proto != protoVersion || body.Version == "" {
		t.Fatalf("healthz body = %+v", body)
	}
}

func TestAgentClientForwarding(t *testing.T) {
	env := newTestEnv(t, nil)
	token, th := makeRoom(t)
	agent := env.startAgent(th)

	sendJSON(t, agent, map[string]any{"t": "ping"})
	if got := readText(t, agent); got["t"] != "pong" {
		t.Fatalf("ping response = %v", got)
	}

	client, connID := env.connectClient(token)
	if got := readText(t, agent); got["t"] != "open" || got["connId"] != connID {
		t.Fatalf("open = %v, want connId %s", got, connID)
	}

	fromAgent := makeFrame(connID, []byte{0x00, 0x01, 0xff, 'a', 'b'})
	_ = agent.SetWriteDeadline(time.Now().Add(2 * time.Second))
	if err := agent.WriteMessage(websocket.BinaryMessage, fromAgent); err != nil {
		t.Fatal(err)
	}
	if got := readBinary(t, client); !bytes.Equal(got, fromAgent) {
		t.Fatalf("client got %x, want %x", got, fromAgent)
	}

	fromClient := makeFrame(connID, []byte("hello-noise"))
	_ = client.SetWriteDeadline(time.Now().Add(2 * time.Second))
	if err := client.WriteMessage(websocket.BinaryMessage, fromClient); err != nil {
		t.Fatal(err)
	}
	if got := readBinary(t, agent); !bytes.Equal(got, fromClient) {
		t.Fatalf("agent got %x, want %x", got, fromClient)
	}

	if err := client.WriteControl(websocket.CloseMessage, websocket.FormatCloseMessage(websocket.CloseNormalClosure, ""), time.Now().Add(time.Second)); err != nil {
		t.Fatal(err)
	}
	if got := readText(t, agent); got["t"] != "close" || got["connId"] != connID {
		t.Fatalf("close notification = %v", got)
	}
}

func TestRegistrationKey(t *testing.T) {
	env := newTestEnv(t, func(c *config) { c.RegistrationKey = "s3cret" })
	_, th := makeRoom(t)

	t.Run("wrong", func(t *testing.T) {
		c := env.dialAgent(th)
		sendJSON(t, c, map[string]any{"t": "register", "proto": 1, "key": "nope"})
		expectClose(t, c, closeAuthFailed)
	})
	t.Run("missing", func(t *testing.T) {
		c := env.dialAgent(th)
		sendJSON(t, c, map[string]any{"t": "register", "proto": 1})
		expectClose(t, c, closeAuthFailed)
	})
	t.Run("correct", func(t *testing.T) {
		c := env.dialAgent(th)
		sendJSON(t, c, map[string]any{"t": "register", "proto": 1, "key": "s3cret"})
		if got := readText(t, c); got["t"] != "registered" {
			t.Fatalf("registered = %v", got)
		}
	})
}

func TestAgentRegisterValidation(t *testing.T) {
	t.Run("invalid th over HTTP", func(t *testing.T) {
		env := newTestEnv(t, nil)
		for _, th := range []string{"", "abc", strings.Repeat("A", 64), strings.Repeat("g", 64), strings.Repeat("a", 63)} {
			resp, err := http.Get(env.httpURL("/v1/agent?th=" + th))
			if err != nil {
				t.Fatal(err)
			}
			resp.Body.Close()
			if resp.StatusCode != http.StatusBadRequest {
				t.Fatalf("th %q: status = %d, want 400", th, resp.StatusCode)
			}
		}
	})
	t.Run("bad proto", func(t *testing.T) {
		env := newTestEnv(t, nil)
		_, th := makeRoom(t)
		c := env.dialAgent(th)
		sendJSON(t, c, map[string]any{"t": "register", "proto": 2})
		expectClose(t, c, closeBadParam)
	})
	t.Run("binary first frame", func(t *testing.T) {
		env := newTestEnv(t, nil)
		_, th := makeRoom(t)
		c := env.dialAgent(th)
		_ = c.WriteMessage(websocket.BinaryMessage, []byte{1, 2, 3})
		expectClose(t, c, closeBadParam)
	})
	t.Run("register timeout", func(t *testing.T) {
		env := newTestEnv(t, func(c *config) { c.RegisterTimeout = 150 * time.Millisecond })
		_, th := makeRoom(t)
		c := env.dialAgent(th)
		expectClose(t, c, closeBadParam)
	})
}

func TestInvalidToken(t *testing.T) {
	env := newTestEnv(t, nil)
	token, _ := makeRoom(t)

	invalid := []string{
		"short",
		strings.Repeat("!", 43),
		base64.RawURLEncoding.EncodeToString(make([]byte, 31)),
	}
	for _, tok := range invalid {
		resp, err := http.Get(env.httpURL("/v1/client/" + tok))
		if err != nil {
			t.Fatal(err)
		}
		resp.Body.Close()
		if resp.StatusCode != http.StatusNotFound {
			t.Fatalf("token %q: status = %d, want 404", tok, resp.StatusCode)
		}
	}

	resp, err := http.Get(env.httpURL("/v1/client/" + token))
	if err != nil {
		t.Fatal(err)
	}
	if resp.StatusCode != http.StatusServiceUnavailable {
		t.Fatalf("offline room: status = %d, want 503", resp.StatusCode)
	}
	if msg := httpJSONError(t, resp); msg != "agent_offline" {
		t.Fatalf("error = %q, want agent_offline", msg)
	}
}

func TestAgentReplaced(t *testing.T) {
	env := newTestEnv(t, nil)
	token, th := makeRoom(t)
	oldAgent := env.startAgent(th)
	oldClient, oldConnID := env.connectClient(token)
	if got := readText(t, oldAgent); got["t"] != "open" || got["connId"] != oldConnID {
		t.Fatalf("old agent open = %v", got)
	}

	newAgent := env.dialAgent(th)
	sendJSON(t, newAgent, map[string]any{"t": "register", "proto": 1})
	if got := readText(t, newAgent); got["t"] != "registered" {
		t.Fatalf("new agent registered = %v", got)
	}
	ce := expectClose(t, oldAgent, closeReplaced)
	if ce.Text != "replaced" {
		t.Fatalf("close reason = %q, want replaced", ce.Text)
	}
	if ce := expectClose(t, oldClient, closeAgentGone); ce.Text != "agent_replaced" {
		t.Fatalf("old client close reason = %q, want agent_replaced", ce.Text)
	}

	client, connID := env.connectClient(token)
	if got := readText(t, newAgent); got["t"] != "open" || got["connId"] != connID {
		t.Fatalf("open = %v", got)
	}
	frame := makeFrame(connID, []byte("after-replace"))
	_ = client.SetWriteDeadline(time.Now().Add(2 * time.Second))
	if err := client.WriteMessage(websocket.BinaryMessage, frame); err != nil {
		t.Fatal(err)
	}
	if got := readBinary(t, newAgent); !bytes.Equal(got, frame) {
		t.Fatalf("new agent got %x, want %x", got, frame)
	}
}

func TestAgentRateLimit(t *testing.T) {
	env := newTestEnv(t, func(c *config) {
		c.AgentRateLimit = 2
	})
	for range 2 {
		_, th := makeRoom(t)
		env.startAgent(th)
	}
	_, th := makeRoom(t)
	resp, err := http.Get(env.httpURL("/v1/agent?th=" + th))
	if err != nil {
		t.Fatal(err)
	}
	if resp.StatusCode != http.StatusTooManyRequests {
		resp.Body.Close()
		t.Fatalf("status = %d, want 429", resp.StatusCode)
	}
	if msg := httpJSONError(t, resp); msg != "rate_limited" {
		t.Fatalf("error = %q, want rate_limited", msg)
	}
}

func TestRoomLimit(t *testing.T) {
	env := newTestEnv(t, func(c *config) {
		c.MaxRooms = 1
	})
	_, th1 := makeRoom(t)
	env.startAgent(th1)
	_, th2 := makeRoom(t)
	agent := env.dialAgent(th2)
	sendJSON(t, agent, map[string]any{"t": "register", "proto": 1})
	ce := expectClose(t, agent, closeTryAgainLater)
	if ce.Text != "too_many_rooms" {
		t.Fatalf("close reason = %q, want too_many_rooms", ce.Text)
	}
}

func TestAgentDisconnectClosesClients(t *testing.T) {
	env := newTestEnv(t, nil)
	token, th := makeRoom(t)
	agent := env.startAgent(th)
	client, connID := env.connectClient(token)
	if got := readText(t, agent); got["t"] != "open" || got["connId"] != connID {
		t.Fatalf("open = %v", got)
	}

	_ = agent.Close()
	expectClose(t, client, closeAgentGone)

	resp, err := http.Get(env.httpURL("/v1/client/" + token))
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusServiceUnavailable {
		t.Fatalf("room after agent disconnect: status = %d, want 503", resp.StatusCode)
	}
}

func TestClientLimit(t *testing.T) {
	env := newTestEnv(t, func(c *config) { c.MaxClientsPerRoom = 2 })
	token, th := makeRoom(t)
	agent := env.startAgent(th)

	c1, id1 := env.connectClient(token)
	if got := readText(t, agent); got["t"] != "open" || got["connId"] != id1 {
		t.Fatalf("open1 = %v", got)
	}
	_, id2 := env.connectClient(token)
	if got := readText(t, agent); got["t"] != "open" || got["connId"] != id2 {
		t.Fatalf("open2 = %v", got)
	}

	resp, err := http.Get(env.httpURL("/v1/client/" + token))
	if err != nil {
		t.Fatal(err)
	}
	if resp.StatusCode != http.StatusServiceUnavailable {
		t.Fatalf("third client: status = %d, want 503", resp.StatusCode)
	}
	if msg := httpJSONError(t, resp); msg != "room_full" {
		t.Fatalf("error = %q, want room_full", msg)
	}

	_ = c1.Close()
	if got := readText(t, agent); got["t"] != "close" || got["connId"] != id1 {
		t.Fatalf("close notification = %v", got)
	}
	waitFor(t, 2*time.Second, func() bool { return env.srv.hub.ClientCount(th) == 1 })

	_, id3 := env.connectClient(token)
	if got := readText(t, agent); got["t"] != "open" || got["connId"] != id3 {
		t.Fatalf("open3 = %v", got)
	}
}

func TestDropControl(t *testing.T) {
	env := newTestEnv(t, nil)
	token, th := makeRoom(t)
	agent := env.startAgent(th)

	c1, id1 := env.connectClient(token)
	if got := readText(t, agent); got["t"] != "open" || got["connId"] != id1 {
		t.Fatalf("open1 = %v", got)
	}
	c2, id2 := env.connectClient(token)
	if got := readText(t, agent); got["t"] != "open" || got["connId"] != id2 {
		t.Fatalf("open2 = %v", got)
	}

	sendJSON(t, agent, map[string]any{"t": "drop", "connId": id1, "reason": "auth"})
	ce := expectClose(t, c1, closeAuthFailed)
	if ce.Text != "auth" {
		t.Fatalf("drop close reason = %q, want auth", ce.Text)
	}

	frame := makeFrame(id2, []byte("still-here"))
	_ = c2.SetWriteDeadline(time.Now().Add(2 * time.Second))
	if err := c2.WriteMessage(websocket.BinaryMessage, frame); err != nil {
		t.Fatal(err)
	}
	if got := readBinary(t, agent); !bytes.Equal(got, frame) {
		t.Fatalf("remaining client frame = %x, want %x", got, frame)
	}

	sendJSON(t, agent, map[string]any{"t": "drop", "connId": id2})
	ce = expectClose(t, c2, closeAuthFailed)
	if ce.Text != "dropped" {
		t.Fatalf("default drop reason = %q, want dropped", ce.Text)
	}
}

func TestFrameValidation(t *testing.T) {
	malformed := map[string][]byte{
		"bad version":   {0x02, 0x01, 'a', 0x00},
		"zero len":      {0x01, 0x00, 0x00},
		"len too large": {0x01, 65, 'a', 0x00},
		"truncated":     {0x01, 0x05, 'a'},
		"empty payload": {0x01, 0x01, 'a'},
	}
	for name, frame := range malformed {
		t.Run("agent "+name, func(t *testing.T) {
			env := newTestEnv(t, nil)
			_, th := makeRoom(t)
			agent := env.startAgent(th)
			_ = agent.WriteMessage(websocket.BinaryMessage, frame)
			expectClose(t, agent, closeProtocolError)
		})
	}

	t.Run("agent unknown connId", func(t *testing.T) {
		_, agent, _, _ := setupConnected(t, nil)
		_ = agent.WriteMessage(websocket.BinaryMessage, makeFrame("unknown-conn-id-00000", []byte("x")))
		expectClose(t, agent, closePolicyViolation)
	})

	t.Run("client connId mismatch", func(t *testing.T) {
		_, _, client, connID := setupConnected(t, nil)
		wrong := "wrong-conn-id-00000000"
		if wrong == connID {
			wrong = "other-conn-id-00000000"
		}
		_ = client.WriteMessage(websocket.BinaryMessage, makeFrame(wrong, []byte("x")))
		expectClose(t, client, closePolicyViolation)
	})

	t.Run("client malformed", func(t *testing.T) {
		_, _, client, _ := setupConnected(t, nil)
		_ = client.WriteMessage(websocket.BinaryMessage, []byte{0x01, 0x00, 0x00})
		expectClose(t, client, closeProtocolError)
	})

	t.Run("oversized frame", func(t *testing.T) {
		_, agent, _, connID := setupConnected(t, func(c *config) { c.MaxFrameBytes = 64 })
		payload := make([]byte, 128)
		_ = agent.WriteMessage(websocket.BinaryMessage, makeFrame(connID, payload))
		expectClose(t, agent, websocket.CloseMessageTooBig)
	})
}

func TestSlowClientDisconnected(t *testing.T) {
	env := newTestEnv(t, func(c *config) {
		c.MaxQueueFrames = 2
		c.MaxQueueBytes = 4096
		c.WriteTimeout = 200 * time.Millisecond
	})
	token, th := makeRoom(t)
	agent := env.startAgent(th)
	client, connID := env.connectClient(token)
	if got := readText(t, agent); got["t"] != "open" || got["connId"] != connID {
		t.Fatalf("open = %v", got)
	}

	// The client never reads; flood large frames until its queue overflows.
	payload := make([]byte, 64*1024)
	for range 200 {
		frame := makeFrame(connID, payload)
		_ = agent.SetWriteDeadline(time.Now().Add(2 * time.Second))
		if err := agent.WriteMessage(websocket.BinaryMessage, frame); err != nil {
			break
		}
	}

	waitFor(t, 3*time.Second, func() bool { return env.srv.hub.ClientCount(th) == 0 })
	_ = client.SetReadDeadline(time.Now().Add(2 * time.Second))
	for {
		_, _, err := client.ReadMessage()
		if err == nil {
			continue
		}
		var ne net.Error
		if errors.As(err, &ne) && ne.Timeout() {
			t.Fatalf("slow client was not closed: %v", err)
		}
		break
	}
	if env.srv.hub.ClientCount(th) != 0 {
		t.Fatalf("client still registered after close")
	}
}

func TestRateLimit(t *testing.T) {
	env := newTestEnv(t, func(c *config) {
		c.ClientRateLimit = 2
		c.MaxClientsPerRoom = 8
	})
	token, th := makeRoom(t)
	agent := env.startAgent(th)
	for range 2 {
		_, id := env.connectClient(token)
		if got := readText(t, agent); got["t"] != "open" || got["connId"] != id {
			t.Fatalf("open = %v", got)
		}
	}

	resp, err := http.Get(env.httpURL("/v1/client/" + token))
	if err != nil {
		t.Fatal(err)
	}
	if resp.StatusCode != http.StatusTooManyRequests {
		t.Fatalf("status = %d, want 429", resp.StatusCode)
	}
	if msg := httpJSONError(t, resp); msg != "rate_limited" {
		t.Fatalf("error = %q, want rate_limited", msg)
	}
}

func TestConcurrentClients(t *testing.T) {
	env := newTestEnv(t, nil)
	token, th := makeRoom(t)
	agent := env.startAgent(th)

	const n = 4
	clients := make([]*websocket.Conn, n)
	ids := make([]string, n)
	for i := range n {
		clients[i], ids[i] = env.connectClient(token)
	}
	seen := map[string]bool{}
	for range n {
		m := readText(t, agent)
		if m["t"] != "open" {
			t.Fatalf("open = %v", m)
		}
		id, _ := m["connId"].(string)
		seen[id] = true
	}
	for _, id := range ids {
		if !seen[id] {
			t.Fatalf("missing open for %s", id)
		}
	}

	var wg sync.WaitGroup
	for i := range n {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			_ = clients[i].SetWriteDeadline(time.Now().Add(2 * time.Second))
			_ = clients[i].WriteMessage(websocket.BinaryMessage, makeFrame(ids[i], []byte(fmt.Sprintf("msg-%d", i))))
		}(i)
	}
	wg.Wait()

	got := map[string]bool{}
	for range n {
		frame := readBinary(t, agent)
		id, err := parseFrame(frame)
		if err != nil {
			t.Fatalf("agent received bad frame %x: %v", frame, err)
		}
		got[string(frame[2+len(id):])] = true
	}
	for i := range n {
		if !got[fmt.Sprintf("msg-%d", i)] {
			t.Fatalf("missing msg-%d", i)
		}
	}

	for i := range n {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			_ = clients[i].WriteControl(websocket.CloseMessage, websocket.FormatCloseMessage(websocket.CloseNormalClosure, ""), time.Now().Add(time.Second))
		}(i)
	}
	wg.Wait()

	closed := map[string]bool{}
	for range n {
		m := readText(t, agent)
		if m["t"] != "close" {
			t.Fatalf("close notification = %v", m)
		}
		id, _ := m["connId"].(string)
		closed[id] = true
	}
	for _, id := range ids {
		if !closed[id] {
			t.Fatalf("missing close for %s", id)
		}
	}
}
