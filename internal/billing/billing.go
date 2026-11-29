// Package billing sells Wirepost plans through Dodo Payments, a merchant of
// record, so tax and invoicing are handled by the provider. Test mode is the
// default; switching to live mode is one environment variable.
package billing

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/AuZanPs/wirepost/internal/config"
	"github.com/AuZanPs/wirepost/pkg/webhook"
)

var (
	// ErrDisabled means no provider is configured.
	ErrDisabled = errors.New("billing is not configured")
	// ErrUnknownPlan means the plan/interval has no product.
	ErrUnknownPlan = errors.New("unknown plan or interval")
	// ErrNoCustomer means the org has never checked out.
	ErrNoCustomer = errors.New("no billing customer yet")
)

// Plans that can be bought online.
var Purchasable = map[string]bool{"starter": true, "growth": true}

// Event is a normalized subscription change.
type Event struct {
	ID             string
	Type           string
	OrgID          string
	Plan           string // empty = leave as is
	Status         string
	CustomerID     string
	SubscriptionID string
	PeriodEnd      *time.Time
}

// Provider is a payment provider.
type Provider interface {
	Name() string
	TestMode() bool
	Checkout(ctx context.Context, in CheckoutInput) (string, error)
	Portal(ctx context.Context, customerID, returnURL string) (string, error)
	ParseWebhook(h http.Header, body []byte) (Event, error)
}

// CheckoutInput is what a checkout needs.
type CheckoutInput struct {
	OrgID, OrgName, Email string
	Plan, Interval        string
	ReturnURL             string
}

// New returns the configured provider, or nil when billing is off.
func New(cfg config.BillingConfig) (Provider, error) {
	switch cfg.Provider {
	case "", "none":
		return nil, nil
	case "dodo":
		v, err := webhook.NewVerifier(cfg.WebhookSecret)
		if err != nil {
			return nil, fmt.Errorf("dodo webhook secret: %w", err)
		}
		base := "https://test.dodopayments.com"
		if cfg.Environment == "live_mode" {
			base = "https://live.dodopayments.com"
		}
		return &Dodo{
			apiKey:   cfg.APIKey,
			baseURL:  base,
			live:     cfg.Environment == "live_mode",
			products: cfg.Products,
			verifier: v,
			http:     &http.Client{Timeout: 15 * time.Second},
		}, nil
	default:
		return nil, fmt.Errorf("unknown billing provider %q", cfg.Provider)
	}
}

// Dodo talks to the Dodo Payments REST API.
type Dodo struct {
	apiKey   string
	baseURL  string
	live     bool
	products map[string]string
	verifier *webhook.Verifier
	http     *http.Client
}

func (d *Dodo) Name() string   { return "dodo" }
func (d *Dodo) TestMode() bool { return !d.live }

// Checkout creates a hosted checkout session and returns its URL.
func (d *Dodo) Checkout(ctx context.Context, in CheckoutInput) (string, error) {
	product := d.products[in.Plan+":"+in.Interval]
	if !Purchasable[in.Plan] || product == "" {
		return "", ErrUnknownPlan
	}
	customer := map[string]string{"name": in.OrgName}
	if in.Email != "" {
		customer["email"] = in.Email
	}
	body := map[string]any{
		"product_cart": []map[string]any{{"product_id": product, "quantity": 1}},
		"customer":     customer,
		"return_url":   in.ReturnURL,
		"metadata":     map[string]string{"org_id": in.OrgID, "plan": in.Plan, "interval": in.Interval},
	}
	var out struct {
		CheckoutURL string `json:"checkout_url"`
	}
	if err := d.do(ctx, http.MethodPost, "/checkouts", body, &out); err != nil {
		return "", err
	}
	if out.CheckoutURL == "" {
		return "", errors.New("dodo: empty checkout url")
	}
	return out.CheckoutURL, nil
}

// Portal returns a link to the provider's self-serve billing page.
func (d *Dodo) Portal(ctx context.Context, customerID, returnURL string) (string, error) {
	if customerID == "" {
		return "", ErrNoCustomer
	}
	var out struct {
		Link string `json:"link"`
	}
	path := "/customers/" + customerID + "/customer-portal/session?return_url=" + url.QueryEscape(returnURL)
	if err := d.do(ctx, http.MethodPost, path, nil, &out); err != nil {
		return "", err
	}
	return out.Link, nil
}

type dodoWebhook struct {
	Type string `json:"type"`
	Data struct {
		SubscriptionID  string            `json:"subscription_id"`
		ProductID       string            `json:"product_id"`
		Status          string            `json:"status"`
		NextBillingDate *time.Time        `json:"next_billing_date"`
		Metadata        map[string]string `json:"metadata"`
		Customer        struct {
			CustomerID string `json:"customer_id"`
		} `json:"customer"`
	} `json:"data"`
}

// ParseWebhook verifies the Standard Webhooks signature and maps the event.
func (d *Dodo) ParseWebhook(h http.Header, body []byte) (Event, error) {
	if err := d.verifier.Verify(h, body); err != nil {
		return Event{}, err
	}
	var wh dodoWebhook
	if err := json.Unmarshal(body, &wh); err != nil {
		return Event{}, fmt.Errorf("decode webhook: %w", err)
	}
	ev := Event{
		ID:             h.Get(webhook.HeaderID),
		Type:           wh.Type,
		OrgID:          wh.Data.Metadata["org_id"],
		Status:         wh.Data.Status,
		CustomerID:     wh.Data.Customer.CustomerID,
		SubscriptionID: wh.Data.SubscriptionID,
		PeriodEnd:      wh.Data.NextBillingDate,
	}
	switch wh.Type {
	case "subscription.active", "subscription.renewed", "subscription.plan_changed", "subscription.updated":
		ev.Plan = d.planFor(wh.Data.ProductID)
		if ev.Plan == "" {
			ev.Plan = wh.Data.Metadata["plan"]
		}
		if wh.Data.Status != "" && wh.Data.Status != "active" {
			ev.Plan = "" // e.g. an update while on hold: keep the plan, record the status
		}
	case "subscription.cancelled", "subscription.expired", "subscription.failed":
		ev.Plan = "free"
	}
	return ev, nil
}

func (d *Dodo) planFor(productID string) string {
	for key, id := range d.products {
		if id != "" && id == productID {
			plan, _, _ := strings.Cut(key, ":")
			return plan
		}
	}
	return ""
}

func (d *Dodo) do(ctx context.Context, method, path string, in, out any) error {
	var body io.Reader
	if in != nil {
		b, err := json.Marshal(in)
		if err != nil {
			return err
		}
		body = bytes.NewReader(b)
	}
	req, err := http.NewRequestWithContext(ctx, method, d.baseURL+path, body)
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+d.apiKey)
	req.Header.Set("Content-Type", "application/json")
	resp, err := d.http.Do(req)
	if err != nil {
		return fmt.Errorf("dodo: %w", err)
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if resp.StatusCode >= 300 {
		return fmt.Errorf("dodo: %s %s returned %d: %s", method, path, resp.StatusCode, truncate(string(raw), 300))
	}
	if out != nil {
		return json.Unmarshal(raw, out)
	}
	return nil
}

func truncate(s string, n int) string {
	if len(s) <= n {
		return s
	}
	return s[:n] + "…"
}
