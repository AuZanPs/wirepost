// Package config reads Wirepost's settings from the environment.
package config

import (
	"errors"
	"fmt"
	"os"
	"strconv"
	"strings"
	"time"
)

// DefaultRetrySchedule is the delay before each attempt. Eight attempts spread
// over roughly 28 hours, the same shape the large vendors use.
const DefaultRetrySchedule = "0s,5s,5m,30m,2h,5h,10h,10h"

// Config holds every setting. Zero values are never used directly: Load fills defaults.
type Config struct {
	Env            string
	Port           string
	DatabaseURL    string
	DBMaxConns     int32
	Queue          string // postgres | pubsub
	GCPProject     string
	PubSubTopic    string
	PushAudience   string
	PushSAEmail    string
	TokenSecret    []byte
	PublicURL      string
	AllowPrivate   bool
	RetrySchedule  []time.Duration
	RetentionDays  int
	Concurrency    int
	Region         string
	OTLPEndpoint   string
	ServiceName    string
	LogLevel       string
	RequestTimeout time.Duration
	MaxPayload     int64
	SignupEnabled  bool

	Billing BillingConfig
}

// BillingConfig configures the payment provider.
type BillingConfig struct {
	Provider      string // none | dodo
	APIKey        string
	WebhookSecret string
	Environment   string // test_mode | live_mode
	Products      map[string]string
}

// Production reports whether strict production rules apply.
func (c Config) Production() bool { return c.Env == "production" }

// Load reads the environment. role names the process for telemetry.
func Load(role string) (Config, error) {
	c := Config{
		Env:          env("WIREPOST_ENV", "development"),
		Port:         env("PORT", "8080"),
		DatabaseURL:  env("DATABASE_URL", "postgres://wirepost:wirepost@localhost:5432/wirepost?sslmode=disable"),
		Queue:        env("WIREPOST_QUEUE", "postgres"),
		GCPProject:   firstNonEmpty(os.Getenv("GOOGLE_CLOUD_PROJECT"), os.Getenv("GCP_PROJECT")),
		PubSubTopic:  env("WIREPOST_PUBSUB_TOPIC", "wirepost-deliveries"),
		PushAudience: os.Getenv("WIREPOST_PUSH_AUDIENCE"),
		PushSAEmail:  os.Getenv("WIREPOST_PUSH_SERVICE_ACCOUNT"),
		PublicURL:    strings.TrimRight(env("WIREPOST_PUBLIC_URL", "http://localhost:8080"), "/"),
		Region:       env("WIREPOST_REGION", "asia-southeast2"),
		OTLPEndpoint: os.Getenv("OTEL_EXPORTER_OTLP_ENDPOINT"),
		ServiceName:  env("OTEL_SERVICE_NAME", "wirepost-"+role),
		LogLevel:     env("LOG_LEVEL", "info"),
		Billing: BillingConfig{
			Provider:      env("WIREPOST_BILLING_PROVIDER", "none"),
			APIKey:        os.Getenv("DODO_PAYMENTS_API_KEY"),
			WebhookSecret: os.Getenv("DODO_PAYMENTS_WEBHOOK_SECRET"),
			Environment:   env("DODO_PAYMENTS_ENVIRONMENT", "test_mode"),
			Products: map[string]string{
				"starter:month": os.Getenv("DODO_PRODUCT_STARTER_MONTHLY"),
				"starter:year":  os.Getenv("DODO_PRODUCT_STARTER_YEARLY"),
				"growth:month":  os.Getenv("DODO_PRODUCT_GROWTH_MONTHLY"),
				"growth:year":   os.Getenv("DODO_PRODUCT_GROWTH_YEARLY"),
			},
		},
	}

	var errs []error
	c.TokenSecret = []byte(os.Getenv("WIREPOST_TOKEN_SECRET"))
	if len(c.TokenSecret) == 0 {
		if c.Production() {
			errs = append(errs, errors.New("WIREPOST_TOKEN_SECRET is required in production"))
		}
		c.TokenSecret = []byte("development-only-token-secret-change-me!!")
	} else if len(c.TokenSecret) < 32 {
		errs = append(errs, errors.New("WIREPOST_TOKEN_SECRET must be at least 32 bytes"))
	}

	var err error
	if c.AllowPrivate, err = boolEnv("WIREPOST_ALLOW_PRIVATE_NETWORKS", !c.Production()); err != nil {
		errs = append(errs, err)
	}
	if c.SignupEnabled, err = boolEnv("WIREPOST_SIGNUP_ENABLED", true); err != nil {
		errs = append(errs, err)
	}
	if c.RetentionDays, err = intEnv("WIREPOST_RETENTION_DAYS", 30); err != nil {
		errs = append(errs, err)
	}
	if c.Concurrency, err = intEnv("WIREPOST_WORKER_CONCURRENCY", 32); err != nil {
		errs = append(errs, err)
	}
	conns, err := intEnv("WIREPOST_DB_MAX_CONNS", 20)
	if err != nil {
		errs = append(errs, err)
	}
	c.DBMaxConns = int32(conns) //nolint:gosec // bounded by config
	if c.RetrySchedule, err = ParseSchedule(env("WIREPOST_RETRY_SCHEDULE", DefaultRetrySchedule)); err != nil {
		errs = append(errs, err)
	}
	timeout, err := time.ParseDuration(env("WIREPOST_REQUEST_TIMEOUT", "15s"))
	if err != nil {
		errs = append(errs, fmt.Errorf("WIREPOST_REQUEST_TIMEOUT: %w", err))
	}
	c.RequestTimeout = timeout
	maxKB, err := intEnv("WIREPOST_MAX_PAYLOAD_KB", 256)
	if err != nil {
		errs = append(errs, err)
	}
	c.MaxPayload = int64(maxKB) * 1024

	switch c.Queue {
	case "postgres":
	case "pubsub":
		if c.GCPProject == "" {
			errs = append(errs, errors.New("GOOGLE_CLOUD_PROJECT is required when WIREPOST_QUEUE=pubsub"))
		}
	default:
		errs = append(errs, fmt.Errorf("WIREPOST_QUEUE must be postgres or pubsub, got %q", c.Queue))
	}
	switch c.Billing.Provider {
	case "none":
	case "dodo":
		if c.Billing.APIKey == "" || c.Billing.WebhookSecret == "" {
			errs = append(errs, errors.New("dodo billing needs DODO_PAYMENTS_API_KEY and DODO_PAYMENTS_WEBHOOK_SECRET"))
		}
	default:
		errs = append(errs, fmt.Errorf("WIREPOST_BILLING_PROVIDER must be none or dodo, got %q", c.Billing.Provider))
	}
	return c, errors.Join(errs...)
}

// ParseSchedule parses "0s,5s,5m" into durations.
func ParseSchedule(s string) ([]time.Duration, error) {
	var out []time.Duration
	for _, part := range strings.Split(s, ",") {
		part = strings.TrimSpace(part)
		if part == "" {
			continue
		}
		d, err := time.ParseDuration(part)
		if err != nil || d < 0 {
			return nil, fmt.Errorf("WIREPOST_RETRY_SCHEDULE: bad entry %q", part)
		}
		out = append(out, d)
	}
	if len(out) == 0 {
		return nil, errors.New("WIREPOST_RETRY_SCHEDULE is empty")
	}
	return out, nil
}

func env(key, def string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return def
}

func firstNonEmpty(vals ...string) string {
	for _, v := range vals {
		if v != "" {
			return v
		}
	}
	return ""
}

func boolEnv(key string, def bool) (bool, error) {
	v := os.Getenv(key)
	if v == "" {
		return def, nil
	}
	b, err := strconv.ParseBool(v)
	if err != nil {
		return def, fmt.Errorf("%s: %w", key, err)
	}
	return b, nil
}

func intEnv(key string, def int) (int, error) {
	v := os.Getenv(key)
	if v == "" {
		return def, nil
	}
	n, err := strconv.Atoi(v)
	if err != nil || n < 0 {
		return def, fmt.Errorf("%s: must be a non-negative integer", key)
	}
	return n, nil
}
