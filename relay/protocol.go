package main

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"regexp"
)

const (
	protoVersion  = 1
	serverVersion = "1.0.0"
	frameVersion  = byte(0x01)
	maxConnIDLen  = 64
	connIDBytes   = 16
	tokenBytes    = 32
)

var (
	errBadFrame = errors.New("bad frame")
	roomHashRe  = regexp.MustCompile(`^[0-9a-f]{64}$`)
)

type registerMessage struct {
	T     string `json:"t"`
	Proto int    `json:"proto"`
	Key   string `json:"key"`
}

type registeredMessage struct {
	T     string `json:"t"`
	Proto int    `json:"proto"`
}

type readyMessage struct {
	T      string `json:"t"`
	ConnID string `json:"connId"`
}

type connMessage struct {
	T      string `json:"t"`
	ConnID string `json:"connId"`
}

type agentControl struct {
	T      string `json:"t"`
	ConnID string `json:"connId"`
	Reason string `json:"reason"`
}

type pongMessage struct {
	T string `json:"t"`
}

// validRoomHash reports whether th is 64 lowercase hex characters.
func validRoomHash(th string) bool {
	return roomHashRe.MatchString(th)
}

// validToken reports whether token is 43-character unpadded base64url of 32 bytes.
func validToken(token string) bool {
	if len(token) != 43 {
		return false
	}
	b, err := base64.RawURLEncoding.DecodeString(token)
	return err == nil && len(b) == tokenBytes
}

func roomHashFor(token string) string {
	sum := sha256.Sum256([]byte(token))
	return hex.EncodeToString(sum[:])
}

// parseFrame validates 0x01 | u8 connIdLen (1..64) | connId ASCII | non-empty payload.
func parseFrame(data []byte) (string, error) {
	if len(data) < 3 || data[0] != frameVersion {
		return "", errBadFrame
	}
	n := int(data[1])
	if n < 1 || n > maxConnIDLen || len(data) < 2+n+1 {
		return "", errBadFrame
	}
	return string(data[2 : 2+n]), nil
}

func newConnID() (string, error) {
	b := make([]byte, connIDBytes)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(b), nil
}
