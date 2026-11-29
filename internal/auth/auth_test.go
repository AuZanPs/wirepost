package auth

import (
	"bytes"
	"errors"
	"strings"
	"testing"
	"time"
)

func TestSecretKey(t *testing.T) {
	key, prefix, hash := NewSecretKey()
	if !strings.HasPrefix(key, SecretKeyPrefix) || len(key) != len(SecretKeyPrefix)+40 {
		t.Fatalf("bad key %q", key)
	}
	if !strings.HasPrefix(key, prefix) {
		t.Fatalf("prefix %q not a prefix of key", prefix)
	}
	if !bytes.Equal(hash, HashKey(key)) {
		t.Fatal("hash mismatch")
	}
	other, _, _ := NewSecretKey()
	if other == key {
		t.Fatal("keys should differ")
	}
}

func TestPortalToken(t *testing.T) {
	s := NewSigner([]byte(strings.Repeat("k", 32)))
	now := time.Now()
	tok := s.Mint("org_1", "app_1", now.Add(time.Hour))

	c, err := s.Parse(tok, now)
	if err != nil || c.AppID != "app_1" || c.OrgID != "org_1" {
		t.Fatalf("parse: %+v %v", c, err)
	}
	if _, err := s.Parse(tok, now.Add(2*time.Hour)); !errors.Is(err, ErrExpired) {
		t.Fatalf("want expired, got %v", err)
	}
	if _, err := NewSigner([]byte(strings.Repeat("x", 32))).Parse(tok, now); !errors.Is(err, ErrSignature) {
		t.Fatalf("want signature error, got %v", err)
	}
	// Swap the payload for another app while keeping the old signature.
	forged := s.Mint("org_1", "app_2", now.Add(time.Hour))
	parts := strings.SplitN(strings.TrimPrefix(tok, PortalTokenPrefix), ".", 2)
	fparts := strings.SplitN(strings.TrimPrefix(forged, PortalTokenPrefix), ".", 2)
	if _, err := s.Parse(PortalTokenPrefix+fparts[0]+"."+parts[1], now); !errors.Is(err, ErrSignature) {
		t.Fatalf("want signature error for forged payload, got %v", err)
	}
	for _, bad := range []string{"", "wp_pt_", "wp_pt_abc", "wp_sk_abc.def"} {
		if _, err := s.Parse(bad, now); err == nil {
			t.Fatalf("expected error for %q", bad)
		}
	}
}
