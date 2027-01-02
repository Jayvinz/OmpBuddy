package main

import (
	"context"
	"errors"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"strings"
	"syscall"
	"time"
)

type config struct {
	Addr              string
	RegistrationKey   string
	MaxFrameBytes     int64
	MaxClientsPerRoom int
	MaxRooms          int
	MaxQueueFrames    int
	MaxQueueBytes     int64
	PingInterval      time.Duration
	PongTimeout       time.Duration
	RegisterTimeout   time.Duration
	WriteTimeout      time.Duration
	ClientRateLimit   int
	AgentRateLimit    int
	RateLimitWindow   time.Duration
	TrustProxy        bool
}

func (c config) validate() error {
	switch {
	case strings.TrimSpace(c.Addr) == "":
		return errors.New("RELAY_ADDR must not be empty")
	case c.MaxFrameBytes <= 0:
		return errors.New("RELAY_MAX_FRAME_BYTES must be positive")
	case c.MaxClientsPerRoom <= 0:
		return errors.New("RELAY_MAX_CLIENTS_PER_ROOM must be positive")
	case c.MaxRooms <= 0:
		return errors.New("RELAY_MAX_ROOMS must be positive")
	case c.MaxQueueFrames <= 0:
		return errors.New("RELAY_MAX_QUEUE_FRAMES must be positive")
	case c.MaxQueueBytes <= 0:
		return errors.New("RELAY_MAX_QUEUE_BYTES must be positive")
	case c.PingInterval <= 0:
		return errors.New("RELAY_PING_INTERVAL must be positive")
	case c.PongTimeout <= 0:
		return errors.New("RELAY_PONG_TIMEOUT must be positive")
	case c.RegisterTimeout <= 0:
		return errors.New("RELAY_REGISTER_TIMEOUT must be positive")
	case c.WriteTimeout <= 0:
		return errors.New("write timeout must be positive")
	case c.ClientRateLimit < 0:
		return errors.New("RELAY_CLIENT_RATE_LIMIT must be >= 0")
	case c.AgentRateLimit < 0:
		return errors.New("RELAY_AGENT_RATE_LIMIT must be >= 0")
	case c.RateLimitWindow <= 0:
		return errors.New("rate limit window must be positive")
	}
	return nil
}

func loadConfig(lookup func(string) string) (config, error) {
	addr := strings.TrimSpace(lookup("RELAY_ADDR"))
	if addr == "" {
		addr = defaultAddr
	}
	cfg := config{
		Addr:            addr,
		RegistrationKey: lookup("RELAY_REGISTRATION_KEY"),
		WriteTimeout:    defaultWriteTimeout,
		RateLimitWindow: defaultRateLimitWindow,
	}
	var err error
	if cfg.MaxFrameBytes, err = envInt64(lookup, "RELAY_MAX_FRAME_BYTES", defaultMaxFrameBytes); err != nil {
		return config{}, err
	}
	if cfg.MaxClientsPerRoom, err = envInt(lookup, "RELAY_MAX_CLIENTS_PER_ROOM", defaultMaxClientsPerRoom, 1); err != nil {
		return config{}, err
	}
	if cfg.MaxRooms, err = envInt(lookup, "RELAY_MAX_ROOMS", defaultMaxRooms, 1); err != nil {
		return config{}, err
	}
	if cfg.MaxQueueFrames, err = envInt(lookup, "RELAY_MAX_QUEUE_FRAMES", defaultMaxQueueFrames, 1); err != nil {
		return config{}, err
	}
	if cfg.MaxQueueBytes, err = envInt64(lookup, "RELAY_MAX_QUEUE_BYTES", defaultMaxQueueBytes); err != nil {
		return config{}, err
	}
	if cfg.PingInterval, err = envDuration(lookup, "RELAY_PING_INTERVAL", defaultPingInterval); err != nil {
		return config{}, err
	}
	if cfg.PongTimeout, err = envDuration(lookup, "RELAY_PONG_TIMEOUT", defaultPongTimeout); err != nil {
		return config{}, err
	}
	if cfg.RegisterTimeout, err = envDuration(lookup, "RELAY_REGISTER_TIMEOUT", defaultRegisterTimeout); err != nil {
		return config{}, err
	}
	if cfg.ClientRateLimit, err = envInt(lookup, "RELAY_CLIENT_RATE_LIMIT", defaultClientRateLimit, 0); err != nil {
		return config{}, err
	}
	if cfg.AgentRateLimit, err = envInt(lookup, "RELAY_AGENT_RATE_LIMIT", defaultAgentRateLimit, 0); err != nil {
		return config{}, err
	}
	switch strings.TrimSpace(lookup("RELAY_TRUST_PROXY")) {
	case "", "0":
		cfg.TrustProxy = false
	case "1":
		cfg.TrustProxy = true
	default:
		return config{}, errors.New("invalid RELAY_TRUST_PROXY: must be 0 or 1")
	}
	if err := cfg.validate(); err != nil {
		return config{}, err
	}
	return cfg, nil
}

func envInt(lookup func(string) string, name string, def, min int) (int, error) {
	raw := strings.TrimSpace(lookup(name))
	if raw == "" {
		return def, nil
	}
	v, err := strconv.Atoi(raw)
	if err != nil || v < min {
		if min <= 0 {
			return 0, fmt.Errorf("invalid %s: must be an integer >= 0", name)
		}
		return 0, fmt.Errorf("invalid %s: must be a positive integer", name)
	}
	return v, nil
}

func envInt64(lookup func(string) string, name string, def int64) (int64, error) {
	raw := strings.TrimSpace(lookup(name))
	if raw == "" {
		return def, nil
	}
	v, err := strconv.ParseInt(raw, 10, 64)
	if err != nil || v <= 0 {
		return 0, fmt.Errorf("invalid %s: must be a positive integer", name)
	}
	return v, nil
}

func envDuration(lookup func(string) string, name string, def time.Duration) (time.Duration, error) {
	raw := strings.TrimSpace(lookup(name))
	if raw == "" {
		return def, nil
	}
	d, err := time.ParseDuration(raw)
	if err != nil || d <= 0 {
		return 0, fmt.Errorf("invalid %s: must be a positive duration", name)
	}
	return d, nil
}

func main() {
	cfg, err := loadConfig(os.Getenv)
	if err != nil {
		log.Fatalf("relay config: %v", err)
	}
	s := newServer(cfg)
	httpSrv := &http.Server{
		Addr:              cfg.Addr,
		Handler:           s.handler(),
		ReadHeaderTimeout: 10 * time.Second,
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	go func() {
		<-ctx.Done()
		s.hub.CloseAll()
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		_ = httpSrv.Shutdown(shutdownCtx)
	}()

	log.Printf("relay listening on %s proto=%d version=%s", cfg.Addr, protoVersion, serverVersion)
	if err := httpSrv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		log.Fatalf("relay server: %v", err)
	}
}
