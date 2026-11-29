// Package delivery sends webhooks and decides what happens after each attempt.
package delivery

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"strings"
	"time"

	"go.opentelemetry.io/contrib/instrumentation/net/http/otelhttp"

	"github.com/AuZanPs/wirepost/internal/store"
	"github.com/AuZanPs/wirepost/pkg/webhook"
)

// UserAgent identifies Wirepost to receivers.
const UserAgent = "Wirepost-Webhooks/1.0"

const (
	maxResponseKept = 4 << 10  // stored in the attempt log
	maxResponseRead = 64 << 10 // drained so the connection can be reused
)

// reservedHeaders can't be overridden by an endpoint's custom headers.
var reservedHeaders = map[string]bool{
	"host": true, "content-length": true, "content-type": true, "user-agent": true,
	"webhook-id": true, "webhook-timestamp": true, "webhook-signature": true,
	"transfer-encoding": true, "connection": true,
}

// Sender performs one HTTP attempt.
type Sender struct {
	client *http.Client
	now    func() time.Time
}

// NewSender builds an HTTP client with the SSRF-guarded dialer. It never
// follows redirects: a 3xx is recorded as a failure, because following one
// could leave the address that was checked.
func NewSender(timeout time.Duration, allowPrivate bool) *Sender {
	transport := &http.Transport{
		Proxy:                 nil,
		DialContext:           NewDialer(allowPrivate).DialContext,
		ForceAttemptHTTP2:     true,
		MaxIdleConns:          512,
		MaxIdleConnsPerHost:   32,
		IdleConnTimeout:       90 * time.Second,
		TLSHandshakeTimeout:   5 * time.Second,
		ResponseHeaderTimeout: timeout,
	}
	return &Sender{
		client: &http.Client{
			Timeout:   timeout,
			Transport: otelhttp.NewTransport(transport),
			CheckRedirect: func(*http.Request, []*http.Request) error {
				return http.ErrUseLastResponse
			},
		},
		now: time.Now,
	}
}

// Envelope is the body every endpoint receives, per Standard Webhooks.
type Envelope struct {
	Type      string          `json:"type"`
	Timestamp time.Time       `json:"timestamp"`
	Data      json.RawMessage `json:"data"`
}

// Result is the raw outcome of one request.
type Result struct {
	StatusCode      int
	Duration        time.Duration
	Body            string
	ResponseHeaders http.Header
	RequestHeaders  map[string]string
	Err             error
}

// Send posts the message to the endpoint and returns what happened.
func (s *Sender) Send(ctx context.Context, w store.Work) Result {
	body, _ := json.Marshal(Envelope{Type: w.EventType, Timestamp: w.MessageAt.UTC(), Data: w.Payload})

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, w.Endpoint.URL, bytes.NewReader(body))
	if err != nil {
		return Result{Err: fmt.Errorf("build request: %w", err)}
	}
	for k, v := range w.Endpoint.Headers {
		if !reservedHeaders[strings.ToLower(k)] {
			req.Header.Set(k, v)
		}
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("User-Agent", UserAgent)
	now := s.now()
	if err := webhook.SignHeaders(req.Header, w.MessageID, now, body, w.Endpoint.ActiveSecrets(now)...); err != nil {
		return Result{Err: err}
	}

	res := Result{RequestHeaders: flatten(req.Header, true)}
	start := time.Now()
	resp, err := s.client.Do(req)
	res.Duration = time.Since(start)
	if err != nil {
		res.Err = describe(err)
		return res
	}
	defer resp.Body.Close()

	limited := io.LimitReader(resp.Body, maxResponseRead)
	kept, _ := io.ReadAll(io.LimitReader(limited, maxResponseKept))
	_, _ = io.Copy(io.Discard, limited)
	res.StatusCode = resp.StatusCode
	res.Body = string(kept)
	res.ResponseHeaders = resp.Header
	return res
}

// describe turns transport errors into messages a customer can act on.
func describe(err error) error {
	var dnsErr *net.DNSError
	switch {
	case errors.Is(err, ErrBlockedAddress):
		return errors.New("blocked: endpoint resolves to a private or reserved address")
	case errors.Is(err, context.DeadlineExceeded) || strings.Contains(err.Error(), "Client.Timeout"):
		return errors.New("timed out waiting for a response")
	case errors.As(err, &dnsErr):
		return fmt.Errorf("DNS lookup failed for %s", dnsErr.Name)
	case strings.Contains(err.Error(), "connection refused"):
		return errors.New("connection refused")
	case strings.Contains(err.Error(), "certificate"):
		return errors.New("TLS certificate error: " + lastPart(err.Error()))
	default:
		return errors.New(lastPart(err.Error()))
	}
}

func lastPart(s string) string {
	if i := strings.LastIndex(s, ": "); i >= 0 && i+2 < len(s) {
		return s[i+2:]
	}
	return s
}

// flatten keeps the first value of each header. When redactSignature is set the
// signature is shortened so the log never stores a full, replayable header set.
func flatten(h http.Header, redactSignature bool) map[string]string {
	out := make(map[string]string, len(h))
	for k, v := range h {
		if len(v) == 0 {
			continue
		}
		val := v[0]
		if redactSignature && strings.EqualFold(k, webhook.HeaderSignature) && len(val) > 16 {
			val = val[:16] + "…"
		}
		out[strings.ToLower(k)] = val
	}
	return out
}
