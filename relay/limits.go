package main

import (
	"sync"
	"time"
)

const (
	defaultAddr              = ":8787"
	defaultMaxFrameBytes     = int64(262144)
	defaultMaxClientsPerRoom = 8
	defaultMaxQueueFrames    = 64
	defaultMaxQueueBytes     = int64(1048576)
	defaultPingInterval      = 20 * time.Second
	defaultPongTimeout       = 60 * time.Second
	defaultRegisterTimeout   = 10 * time.Second
	defaultWriteTimeout      = 10 * time.Second
	defaultClientRateLimit   = 60
	defaultAgentRateLimit    = 60
	defaultMaxRooms          = 10000
	defaultRateLimitWindow   = time.Minute
)

// rateLimiter is a per-key sliding-window counter. limit <= 0 disables it.
type rateLimiter struct {
	mu        sync.Mutex
	limit     int
	window    time.Duration
	now       func() time.Time
	hits      map[string][]time.Time
	lastSweep time.Time
}

func newRateLimiter(limit int, window time.Duration) *rateLimiter {
	if window <= 0 {
		window = defaultRateLimitWindow
	}
	return &rateLimiter{
		limit:  limit,
		window: window,
		now:    time.Now,
		hits:   make(map[string][]time.Time),
	}
}

func (r *rateLimiter) Allow(key string) bool {
	if r.limit <= 0 {
		return true
	}
	r.mu.Lock()
	defer r.mu.Unlock()

	now := r.now()
	cutoff := now.Add(-r.window)
	if r.lastSweep.IsZero() {
		r.lastSweep = now
	}
	if now.Sub(r.lastSweep) >= r.window {
		for k, ts := range r.hits {
			ts = pruneHits(ts, cutoff)
			if len(ts) == 0 {
				delete(r.hits, k)
			} else {
				r.hits[k] = ts
			}
		}
		r.lastSweep = now
	}

	hits := pruneHits(r.hits[key], cutoff)
	if len(hits) >= r.limit {
		r.hits[key] = hits
		return false
	}
	r.hits[key] = append(hits, now)
	return true
}

func pruneHits(hits []time.Time, cutoff time.Time) []time.Time {
	i := 0
	for i < len(hits) && !hits[i].After(cutoff) {
		i++
	}
	return hits[i:]
}
