// Package webhook signs and verifies webhooks in the Standard Webhooks format
// (https://www.standardwebhooks.com), the format Wirepost uses for every delivery.
//
// Receivers can import this package to verify requests:
//
//	wh, err := webhook.NewVerifier(os.Getenv("WIREPOST_SECRET"))
//	if err != nil { ... }
//	if err := wh.Verify(r.Header, body); err != nil {
//		http.Error(w, "bad signature", http.StatusUnauthorized)
//		return
//	}
package webhook

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"
)

// Header names defined by Standard Webhooks.
const (
	HeaderID        = "webhook-id"
	HeaderTimestamp = "webhook-timestamp"
	HeaderSignature = "webhook-signature"

	secretPrefix = "whsec_"
)

// DefaultTolerance is how far a timestamp may drift before Verify rejects it.
const DefaultTolerance = 5 * time.Minute

var (
	ErrMissingHeaders   = errors.New("webhook: missing signature headers")
	ErrInvalidTimestamp = errors.New("webhook: invalid timestamp")
	ErrTimestampTooOld  = errors.New("webhook: timestamp outside tolerance")
	ErrNoMatch          = errors.New("webhook: no matching signature")
	ErrInvalidSecret    = errors.New("webhook: invalid secret")
)

// NewSecret returns a random secret in the whsec_<base64> format.
func NewSecret() string {
	b := make([]byte, 24)
	if _, err := rand.Read(b); err != nil {
		panic(err)
	}
	return secretPrefix + base64.StdEncoding.EncodeToString(b)
}

// DecodeSecret turns "whsec_..." (or bare base64) into the HMAC key.
func DecodeSecret(secret string) ([]byte, error) {
	key, err := base64.StdEncoding.DecodeString(strings.TrimPrefix(secret, secretPrefix))
	if err != nil || len(key) == 0 {
		return nil, ErrInvalidSecret
	}
	return key, nil
}

// Sign returns the "v1,<base64>" signature for one secret.
func Sign(key []byte, id string, ts time.Time, body []byte) string {
	mac := hmac.New(sha256.New, key)
	mac.Write([]byte(id))
	mac.Write([]byte{'.'})
	mac.Write([]byte(strconv.FormatInt(ts.Unix(), 10)))
	mac.Write([]byte{'.'})
	mac.Write(body)
	return "v1," + base64.StdEncoding.EncodeToString(mac.Sum(nil))
}

// SignHeaders sets the three Standard Webhooks headers on h. Passing more than
// one secret produces a space-separated list, which is how secret rotation
// works: receivers accept the request if any signature matches.
func SignHeaders(h http.Header, id string, ts time.Time, body []byte, secrets ...string) error {
	sigs := make([]string, 0, len(secrets))
	for _, s := range secrets {
		if s == "" {
			continue
		}
		key, err := DecodeSecret(s)
		if err != nil {
			return err
		}
		sigs = append(sigs, Sign(key, id, ts, body))
	}
	if len(sigs) == 0 {
		return ErrInvalidSecret
	}
	h.Set(HeaderID, id)
	h.Set(HeaderTimestamp, strconv.FormatInt(ts.Unix(), 10))
	h.Set(HeaderSignature, strings.Join(sigs, " "))
	return nil
}

// Verifier checks incoming webhooks against one secret.
type Verifier struct {
	key       []byte
	Tolerance time.Duration
	now       func() time.Time
}

// NewVerifier builds a Verifier from a whsec_ secret.
func NewVerifier(secret string) (*Verifier, error) {
	key, err := DecodeSecret(secret)
	if err != nil {
		return nil, err
	}
	return &Verifier{key: key, Tolerance: DefaultTolerance, now: time.Now}, nil
}

// Verify checks the headers and raw body. Always pass the exact bytes received.
func (v *Verifier) Verify(h http.Header, body []byte) error {
	id, tsRaw, sigHeader := h.Get(HeaderID), h.Get(HeaderTimestamp), h.Get(HeaderSignature)
	if id == "" || tsRaw == "" || sigHeader == "" {
		return ErrMissingHeaders
	}
	sec, err := strconv.ParseInt(tsRaw, 10, 64)
	if err != nil {
		return ErrInvalidTimestamp
	}
	ts := time.Unix(sec, 0)
	if d := v.now().Sub(ts); d > v.Tolerance || d < -v.Tolerance {
		return fmt.Errorf("%w (%s)", ErrTimestampTooOld, d.Round(time.Second))
	}
	want := []byte(Sign(v.key, id, ts, body))
	for _, candidate := range strings.Fields(sigHeader) {
		if !strings.HasPrefix(candidate, "v1,") {
			continue
		}
		if subtle.ConstantTimeCompare([]byte(candidate), want) == 1 {
			return nil
		}
	}
	return ErrNoMatch
}
