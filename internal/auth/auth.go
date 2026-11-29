// Package auth issues and checks secret keys and portal tokens.
package auth

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"math/big"
	"strings"
	"time"
)

const (
	SecretKeyPrefix   = "wp_sk_"
	PortalTokenPrefix = "wp_pt_"
	base62            = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"
)

var (
	ErrMalformed = errors.New("auth: malformed token")
	ErrExpired   = errors.New("auth: token expired")
	ErrSignature = errors.New("auth: bad token signature")
)

// NewSecretKey returns a new key, its display prefix and the hash to store.
// Only the hash is kept, so a database leak doesn't leak working keys.
func NewSecretKey() (key, prefix string, hash []byte) {
	var sb strings.Builder
	sb.WriteString(SecretKeyPrefix)
	max := big.NewInt(int64(len(base62)))
	for i := 0; i < 40; i++ {
		n, err := rand.Int(rand.Reader, max)
		if err != nil {
			panic(err)
		}
		sb.WriteByte(base62[n.Int64()])
	}
	key = sb.String()
	return key, key[:len(SecretKeyPrefix)+6], HashKey(key)
}

// HashKey is the lookup hash for a secret key.
func HashKey(key string) []byte {
	sum := sha256.Sum256([]byte(key))
	return sum[:]
}

// PortalClaims scope a portal token to one application.
type PortalClaims struct {
	OrgID     string `json:"o"`
	AppID     string `json:"a"`
	ExpiresAt int64  `json:"e"`
}

// Signer mints and checks portal tokens with an HMAC key.
type Signer struct{ key []byte }

// NewSigner returns a Signer using key (at least 32 bytes).
func NewSigner(key []byte) *Signer { return &Signer{key: key} }

// Mint returns a token valid until exp.
func (s *Signer) Mint(orgID, appID string, exp time.Time) string {
	body, _ := json.Marshal(PortalClaims{OrgID: orgID, AppID: appID, ExpiresAt: exp.Unix()})
	payload := base64.RawURLEncoding.EncodeToString(body)
	return PortalTokenPrefix + payload + "." + s.sign(payload)
}

// Parse validates a token and returns its claims.
func (s *Signer) Parse(token string, now time.Time) (PortalClaims, error) {
	var c PortalClaims
	rest, ok := strings.CutPrefix(token, PortalTokenPrefix)
	if !ok {
		return c, ErrMalformed
	}
	payload, sig, ok := strings.Cut(rest, ".")
	if !ok || payload == "" || sig == "" {
		return c, ErrMalformed
	}
	if !hmac.Equal([]byte(sig), []byte(s.sign(payload))) {
		return c, ErrSignature
	}
	body, err := base64.RawURLEncoding.DecodeString(payload)
	if err != nil {
		return c, ErrMalformed
	}
	if err := json.Unmarshal(body, &c); err != nil || c.AppID == "" || c.OrgID == "" {
		return c, ErrMalformed
	}
	if now.Unix() >= c.ExpiresAt {
		return c, ErrExpired
	}
	return c, nil
}

func (s *Signer) sign(payload string) string {
	mac := hmac.New(sha256.New, s.key)
	mac.Write([]byte("wirepost-portal-v1:"))
	mac.Write([]byte(payload))
	return base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
}
