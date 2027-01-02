package main

import (
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/gorilla/websocket"
)

func newHubTestPeer() *peer {
	return &peer{
		send:           make(chan outbound, 4),
		done:           make(chan struct{}),
		maxQueueFrames: 4,
		maxQueueBytes:  1 << 20,
	}
}

func TestHubAttachDetachAndRouting(t *testing.T) {
	h := newHub(2, defaultMaxRooms)
	a1, a2 := newHubTestPeer(), newHubTestPeer()
	c1, c2, c3 := newHubTestPeer(), newHubTestPeer(), newHubTestPeer()

	if old, clients, err := h.AttachAgent("room", a1); err != nil || old != nil || len(clients) != 0 {
		t.Fatalf("first AttachAgent = (%v, %v, %v), want (nil, nil, nil)", old, clients, err)
	}
	if !h.AgentOnline("room") || h.AgentOnline("other") {
		t.Fatal("unexpected AgentOnline state")
	}
	if err := h.AttachClient("room", "c1", c1); err != nil {
		t.Fatal(err)
	}
	if err := h.AttachClient("room", "c2", c2); err != nil {
		t.Fatal(err)
	}
	if err := h.AttachClient("room", "c3", c3); !errors.Is(err, errRoomFull) {
		t.Fatalf("third AttachClient err = %v, want errRoomFull", err)
	}
	if err := h.AttachClient("missing", "c1", c3); !errors.Is(err, errAgentOffline) {
		t.Fatalf("missing room err = %v, want errAgentOffline", err)
	}
	if h.ClientCount("room") != 2 {
		t.Fatalf("ClientCount = %d, want 2", h.ClientCount("room"))
	}
	if h.Client("room", "c1") != c1 {
		t.Fatal("Client lookup mismatch")
	}

	old, oldClients, err := h.AttachAgent("room", a2)
	if err != nil || old != a1 || len(oldClients) != 2 {
		t.Fatalf("replacement = (%v, %v, %v), want (a1, 2 clients, nil)", old, oldClients, err)
	}
	if h.IsCurrentAgent("room", a1) || !h.IsCurrentAgent("room", a2) {
		t.Fatal("current agent mismatch after replacement")
	}
	if h.ClientCount("room") != 0 {
		t.Fatalf("ClientCount after replacement = %d, want 0", h.ClientCount("room"))
	}
	if clients := h.DetachAgent("room", a1); clients != nil {
		t.Fatalf("stale DetachAgent returned %v, want nil", clients)
	}
	if !h.AgentOnline("room") {
		t.Fatal("stale DetachAgent removed the room")
	}
	if err := h.AttachClient("room", "c1", c1); err != nil {
		t.Fatal(err)
	}

	if !h.ForwardToAgent("room", websocket.TextMessage, []byte("x")) {
		t.Fatal("ForwardToAgent failed")
	}
	select {
	case msg := <-a2.send:
		if msg.msgType != websocket.TextMessage || string(msg.data) != "x" {
			t.Fatalf("agent got %+v", msg)
		}
	default:
		t.Fatal("agent queue is empty")
	}

	if agent, removed := h.DetachClient("room", "c1", c2); agent != nil || removed != nil {
		t.Fatalf("DetachClient with wrong peer = (%v, %v), want (nil, nil)", agent, removed)
	}
	agent, removed := h.DetachClient("room", "c1", c1)
	if agent != a2 || removed != c1 {
		t.Fatalf("DetachClient = (%v, %v), want (a2, c1)", agent, removed)
	}
	if h.ClientCount("room") != 0 {
		t.Fatalf("ClientCount = %d, want 0", h.ClientCount("room"))
	}

	// DetachAgent returns remaining clients and deletes the room.
	if err := h.AttachClient("room", "c3", c3); err != nil {
		t.Fatal(err)
	}
	clients := h.DetachAgent("room", a2)
	if len(clients) != 1 || clients[0] != c3 {
		t.Fatalf("DetachAgent clients = %v, want [c3]", clients)
	}
	if h.AgentOnline("room") || h.RoomCount() != 0 {
		t.Fatal("room still present after DetachAgent")
	}
}

func TestPeerTryEnqueueLimits(t *testing.T) {
	p := &peer{
		send:           make(chan outbound, 2),
		done:           make(chan struct{}),
		maxQueueFrames: 2,
		maxQueueBytes:  8,
	}
	if !p.TryEnqueue(websocket.BinaryMessage, []byte("aaaa")) {
		t.Fatal("first enqueue rejected")
	}
	if !p.TryEnqueue(websocket.BinaryMessage, []byte("bbbb")) {
		t.Fatal("second enqueue rejected")
	}
	if p.TryEnqueue(websocket.BinaryMessage, []byte("c")) {
		t.Fatal("third enqueue accepted beyond frame limit")
	}
	p.Close(websocket.CloseNormalClosure, "")
	if p.TryEnqueue(websocket.TextMessage, []byte("x")) {
		t.Fatal("closed peer accepted enqueue")
	}

	p2 := &peer{
		send:           make(chan outbound, 4),
		done:           make(chan struct{}),
		maxQueueFrames: 4,
		maxQueueBytes:  5,
	}
	if !p2.TryEnqueue(websocket.BinaryMessage, []byte("abc")) {
		t.Fatal("3-byte enqueue rejected")
	}
	if p2.TryEnqueue(websocket.BinaryMessage, []byte("def")) {
		t.Fatal("enqueue accepted beyond byte limit")
	}
}

func TestParseFrame(t *testing.T) {
	connID := "abcdefghijklmnopqrstuv"
	frame := makeFrame(connID, []byte{1, 2, 3})
	got, err := parseFrame(frame)
	if err != nil || got != connID {
		t.Fatalf("parseFrame = (%q, %v), want (%q, nil)", got, err, connID)
	}

	bad := [][]byte{
		nil,
		{},
		{0x01},
		{0x02, 0x01, 'a', 0x00},
		{0x01, 0x00, 0x00},
		{0x01, 65, 'a', 0x00},
		{0x01, 0x02, 'a'},
		{0x01, 0x01, 'a'},
		{0x01, 0x03, 'a', 'b', 'c'},
	}
	for _, b := range bad {
		if _, err := parseFrame(b); !errors.Is(err, errBadFrame) {
			t.Fatalf("parseFrame(%x) err = %v, want errBadFrame", b, err)
		}
	}
}

func TestTokenAndRoomHashValidation(t *testing.T) {
	token := strings.Repeat("A", 42) + "A"
	// 43 'A's decode to 32 zero bytes (non-canonical trailing bits are accepted).
	if !validToken(token) {
		t.Fatalf("validToken(%q) = false", token)
	}
	if validToken(strings.Repeat("A", 42)) || validToken(strings.Repeat("A", 44)) || validToken(strings.Repeat("!", 43)) {
		t.Fatal("invalid token accepted")
	}
	hash := roomHashFor(token)
	if !validRoomHash(hash) {
		t.Fatalf("roomHash %q is not valid hex", hash)
	}
	if validRoomHash(strings.ToUpper(hash)) || validRoomHash(hash[:63]) || validRoomHash(strings.Repeat("g", 64)) {
		t.Fatal("invalid room hash accepted")
	}
}

func TestRateLimiter(t *testing.T) {
	now := time.Unix(1000, 0)
	r := newRateLimiter(2, time.Minute)
	r.now = func() time.Time { return now }

	if !r.Allow("1.2.3.4") || !r.Allow("1.2.3.4") {
		t.Fatal("first two requests rejected")
	}
	if r.Allow("1.2.3.4") {
		t.Fatal("third request allowed")
	}
	if !r.Allow("5.6.7.8") {
		t.Fatal("other IP rejected")
	}
	now = now.Add(61 * time.Second)
	if !r.Allow("1.2.3.4") {
		t.Fatal("request after window rejected")
	}

	off := newRateLimiter(0, time.Minute)
	for range 100 {
		if !off.Allow("x") {
			t.Fatal("disabled limiter rejected request")
		}
	}
}

func TestLoadConfig(t *testing.T) {
	cfg, err := loadConfig(func(string) string { return "" })
	if err != nil {
		t.Fatal(err)
	}
	if cfg.Addr != defaultAddr || cfg.RegistrationKey != "" || cfg.MaxFrameBytes != defaultMaxFrameBytes ||
		cfg.MaxClientsPerRoom != defaultMaxClientsPerRoom || cfg.MaxRooms != defaultMaxRooms ||
		cfg.MaxQueueFrames != defaultMaxQueueFrames ||
		cfg.MaxQueueBytes != defaultMaxQueueBytes || cfg.PingInterval != defaultPingInterval ||
		cfg.PongTimeout != defaultPongTimeout || cfg.RegisterTimeout != defaultRegisterTimeout ||
		cfg.ClientRateLimit != defaultClientRateLimit || cfg.AgentRateLimit != defaultAgentRateLimit || cfg.TrustProxy {
		t.Fatalf("unexpected defaults: %+v", cfg)
	}

	env := map[string]string{
		"RELAY_ADDR":                 "127.0.0.1:9999",
		"RELAY_REGISTRATION_KEY":     "supersecret",
		"RELAY_MAX_FRAME_BYTES":      "1024",
		"RELAY_MAX_CLIENTS_PER_ROOM": "3",
		"RELAY_MAX_ROOMS":            "7",
		"RELAY_MAX_QUEUE_FRAMES":     "5",
		"RELAY_MAX_QUEUE_BYTES":      "2048",
		"RELAY_PING_INTERVAL":        "5s",
		"RELAY_PONG_TIMEOUT":         "15s",
		"RELAY_REGISTER_TIMEOUT":     "3s",
		"RELAY_CLIENT_RATE_LIMIT":    "0",
		"RELAY_AGENT_RATE_LIMIT":     "4",
		"RELAY_TRUST_PROXY":          "1",
	}
	cfg, err = loadConfig(func(k string) string { return env[k] })
	if err != nil {
		t.Fatal(err)
	}
	if cfg.Addr != "127.0.0.1:9999" || cfg.RegistrationKey != "supersecret" || cfg.MaxFrameBytes != 1024 ||
		cfg.MaxClientsPerRoom != 3 || cfg.MaxRooms != 7 || cfg.MaxQueueFrames != 5 || cfg.MaxQueueBytes != 2048 ||
		cfg.PingInterval != 5*time.Second || cfg.PongTimeout != 15*time.Second ||
		cfg.RegisterTimeout != 3*time.Second || cfg.ClientRateLimit != 0 || cfg.AgentRateLimit != 4 || !cfg.TrustProxy {
		t.Fatalf("unexpected overrides: %+v", cfg)
	}

	invalid := []struct{ key, value string }{
		{"RELAY_MAX_FRAME_BYTES", "0"},
		{"RELAY_MAX_FRAME_BYTES", "abc"},
		{"RELAY_MAX_CLIENTS_PER_ROOM", "0"},
		{"RELAY_MAX_ROOMS", "0"},
		{"RELAY_MAX_ROOMS", "abc"},
		{"RELAY_MAX_QUEUE_FRAMES", "-2"},
		{"RELAY_MAX_QUEUE_BYTES", "x"},
		{"RELAY_PING_INTERVAL", "0s"},
		{"RELAY_PING_INTERVAL", "soon"},
		{"RELAY_PONG_TIMEOUT", "0"},
		{"RELAY_REGISTER_TIMEOUT", "0s"},
		{"RELAY_CLIENT_RATE_LIMIT", "-1"},
		{"RELAY_CLIENT_RATE_LIMIT", "abc"},
		{"RELAY_AGENT_RATE_LIMIT", "-1"},
		{"RELAY_AGENT_RATE_LIMIT", "abc"},
		{"RELAY_TRUST_PROXY", "true"},
	}
	for _, tc := range invalid {
		bad := map[string]string{
			tc.key:                   tc.value,
			"RELAY_REGISTRATION_KEY": "supersecret",
		}
		_, err := loadConfig(func(k string) string { return bad[k] })
		if err == nil {
			t.Fatalf("%s=%q accepted", tc.key, tc.value)
		}
		if strings.Contains(err.Error(), "supersecret") {
			t.Fatalf("error leaks registration key: %v", err)
		}
	}
}
