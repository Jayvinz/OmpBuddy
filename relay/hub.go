package main

import (
	"errors"
	"sync"

	"github.com/gorilla/websocket"
)

var (
	errAgentOffline = errors.New("agent_offline")
	errRoomFull     = errors.New("room_full")
	errTooManyRooms = errors.New("too_many_rooms")
)

type room struct {
	agent   *peer
	clients map[string]*peer
}

// hub is the in-memory room table. Mutex guards only map/pointer updates; peers
// are never closed under the lock.
type hub struct {
	mu                sync.RWMutex
	rooms             map[string]*room
	maxClientsPerRoom int
	maxRooms          int
}

func newHub(maxClientsPerRoom, maxRooms int) *hub {
	return &hub{
		rooms:             make(map[string]*room),
		maxClientsPerRoom: maxClientsPerRoom,
		maxRooms:          maxRooms,
	}
}

// AttachAgent installs p as the room's agent. It returns the previous agent and
// its clients, if any, so the caller can close them outside the lock.
func (h *hub) AttachAgent(roomHash string, p *peer) (*peer, []*peer, error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	r := h.rooms[roomHash]
	if r == nil {
		if h.maxRooms > 0 && len(h.rooms) >= h.maxRooms {
			return nil, nil, errTooManyRooms
		}
		r = &room{clients: make(map[string]*peer)}
		h.rooms[roomHash] = r
	}
	old := r.agent
	var clients []*peer
	if old != nil {
		clients = make([]*peer, 0, len(r.clients))
		for _, c := range r.clients {
			clients = append(clients, c)
		}
		r.clients = make(map[string]*peer)
	}
	r.agent = p
	return old, clients, nil
}

// DetachAgent removes the room only if p is still the current agent. It returns
// the clients that must be closed by the caller.
func (h *hub) DetachAgent(roomHash string, p *peer) []*peer {
	h.mu.Lock()
	r := h.rooms[roomHash]
	if r == nil || r.agent != p {
		h.mu.Unlock()
		return nil
	}
	clients := make([]*peer, 0, len(r.clients))
	for _, c := range r.clients {
		clients = append(clients, c)
	}
	delete(h.rooms, roomHash)
	h.mu.Unlock()
	return clients
}

func (h *hub) IsCurrentAgent(roomHash string, p *peer) bool {
	h.mu.RLock()
	defer h.mu.RUnlock()
	r := h.rooms[roomHash]
	return r != nil && r.agent == p
}

func (h *hub) AgentOnline(roomHash string) bool {
	h.mu.RLock()
	defer h.mu.RUnlock()
	r := h.rooms[roomHash]
	return r != nil && r.agent != nil
}

func (h *hub) ClientCount(roomHash string) int {
	h.mu.RLock()
	defer h.mu.RUnlock()
	r := h.rooms[roomHash]
	if r == nil {
		return 0
	}
	return len(r.clients)
}

func (h *hub) RoomCount() int {
	h.mu.RLock()
	defer h.mu.RUnlock()
	return len(h.rooms)
}

func (h *hub) Client(roomHash, connID string) *peer {
	h.mu.RLock()
	defer h.mu.RUnlock()
	r := h.rooms[roomHash]
	if r == nil {
		return nil
	}
	return r.clients[connID]
}

// AttachClient atomically checks the agent and room capacity, then registers p.
func (h *hub) AttachClient(roomHash, connID string, p *peer) error {
	h.mu.Lock()
	defer h.mu.Unlock()
	r := h.rooms[roomHash]
	if r == nil || r.agent == nil {
		return errAgentOffline
	}
	if len(r.clients) >= h.maxClientsPerRoom {
		return errRoomFull
	}
	r.clients[connID] = p
	return nil
}

// DetachClient removes connID if p is nil (any client) or matches. It returns
// the room's current agent and the removed client; both may be nil.
func (h *hub) DetachClient(roomHash, connID string, p *peer) (agent *peer, removed *peer) {
	h.mu.Lock()
	defer h.mu.Unlock()
	r := h.rooms[roomHash]
	if r == nil {
		return nil, nil
	}
	c := r.clients[connID]
	if c == nil || (p != nil && c != p) {
		return nil, nil
	}
	delete(r.clients, connID)
	return r.agent, c
}

// ForwardToAgent enqueues a message to the room's current agent.
func (h *hub) ForwardToAgent(roomHash string, msgType int, data []byte) bool {
	h.mu.RLock()
	r := h.rooms[roomHash]
	var a *peer
	if r != nil {
		a = r.agent
	}
	h.mu.RUnlock()
	if a == nil {
		return false
	}
	return a.TryEnqueue(msgType, data)
}

// CloseAll closes every agent and client peer (used for graceful shutdown).
func (h *hub) CloseAll() {
	h.mu.Lock()
	var peers []*peer
	for _, r := range h.rooms {
		if r.agent != nil {
			peers = append(peers, r.agent)
		}
		for _, c := range r.clients {
			peers = append(peers, c)
		}
	}
	h.rooms = make(map[string]*room)
	h.mu.Unlock()
	for _, p := range peers {
		p.Close(websocket.CloseGoingAway, "shutdown")
	}
}
