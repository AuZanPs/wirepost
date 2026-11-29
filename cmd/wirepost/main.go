// Command wirepost runs every Wirepost role from one binary:
//
//	wirepost serve-api         public API and dashboard
//	wirepost serve-dispatcher  Pub/Sub push target and sweep endpoint
//	wirepost worker            Postgres-polling delivery worker
//	wirepost dev               api + worker + sweeper in one process
//	wirepost migrate           apply database migrations
//	wirepost seed              create a demo organization and print its key
//	wirepost echo              demo webhook receiver
package main

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/AuZanPs/wirepost/internal/api"
	"github.com/AuZanPs/wirepost/internal/billing"
	"github.com/AuZanPs/wirepost/internal/config"
	"github.com/AuZanPs/wirepost/internal/db"
	"github.com/AuZanPs/wirepost/internal/delivery"
	"github.com/AuZanPs/wirepost/internal/echo"
	"github.com/AuZanPs/wirepost/internal/queue"
	"github.com/AuZanPs/wirepost/internal/store"
	"github.com/AuZanPs/wirepost/internal/telemetry"
	"github.com/AuZanPs/wirepost/web"
)

var version = "dev"

func main() {
	cmd := "serve-api"
	if len(os.Args) > 1 {
		cmd = os.Args[1]
	}
	if cmd == "-h" || cmd == "--help" || cmd == "help" {
		fmt.Println("usage: wirepost [serve-api|serve-dispatcher|worker|dev|migrate|seed|echo|version]")
		return
	}
	if cmd == "version" {
		fmt.Println(version)
		return
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if err := run(ctx, cmd); err != nil {
		slog.Error("exit", "cmd", cmd, "err", err)
		os.Exit(1)
	}
}

// app bundles what every role needs.
type app struct {
	cfg     config.Config
	log     *slog.Logger
	pool    *pgxpool.Pool
	store   *store.Store
	metrics *telemetry.Metrics
}

func setup(ctx context.Context, role string) (*app, func(), error) {
	cfg, err := config.Load(role)
	if err != nil {
		return nil, nil, err
	}
	log := telemetry.NewLogger(os.Stdout, cfg.LogLevel, cfg.GCPProject).With("service", cfg.ServiceName)
	slog.SetDefault(log)

	shutdown, err := telemetry.Setup(ctx, cfg.ServiceName, version, cfg.OTLPEndpoint)
	if err != nil {
		return nil, nil, fmt.Errorf("telemetry: %w", err)
	}
	metrics, err := telemetry.NewMetrics()
	if err != nil {
		return nil, nil, err
	}
	pool, err := db.Open(ctx, cfg.DatabaseURL, cfg.DBMaxConns)
	if err != nil {
		return nil, nil, err
	}
	cleanup := func() {
		pool.Close()
		sctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = shutdown(sctx)
	}
	return &app{cfg: cfg, log: log, pool: pool, store: store.New(pool), metrics: metrics}, cleanup, nil
}

func (a *app) publisher(ctx context.Context) (queue.Publisher, error) {
	if a.cfg.Queue == "pubsub" {
		return queue.NewPubSub(ctx, a.cfg.GCPProject, a.cfg.PubSubTopic)
	}
	return queue.PGNotify{Pool: a.pool}, nil
}

func (a *app) engine() *delivery.Engine {
	sender := delivery.NewSender(a.cfg.RequestTimeout, a.cfg.AllowPrivate)
	return delivery.NewEngine(a.store, sender, a.cfg.RetrySchedule, a.cfg.RequestTimeout, a.metrics, a.log)
}

func run(ctx context.Context, cmd string) error {
	switch cmd {
	case "echo":
		return serve(ctx, envOr("PORT", "9000"), echo.Handler(os.Getenv("WIREPOST_ECHO_SECRET"), slog.Default()))
	case "serve-api", "serve-dispatcher", "worker", "dev", "migrate", "seed":
	default:
		return fmt.Errorf("unknown command %q", cmd)
	}

	role := map[string]string{"serve-api": "api", "serve-dispatcher": "dispatcher"}[cmd]
	if role == "" {
		role = cmd
	}
	a, cleanup, err := setup(ctx, role)
	if err != nil {
		return err
	}
	defer cleanup()

	switch cmd {
	case "migrate":
		return db.Migrate(ctx, a.pool, a.log)
	case "seed":
		return seed(ctx, a)
	}

	if a.cfg.Production() && cmd == "serve-dispatcher" && a.cfg.PushAudience == "" {
		return errors.New("WIREPOST_PUSH_AUDIENCE is required for the dispatcher in production")
	}
	pub, err := a.publisher(ctx)
	if err != nil {
		return err
	}
	defer pub.Close()
	bill, err := billing.New(a.cfg.Billing)
	if err != nil {
		return err
	}
	eng := a.engine()
	sweeper := &delivery.Sweeper{Store: a.store, Publisher: pub, Metrics: a.metrics, Log: a.log, RetentionDays: a.cfg.RetentionDays}
	srv := api.New(api.Deps{
		Config: a.cfg, Store: a.store, Publisher: pub, Billing: bill, Metrics: a.metrics,
		Log: a.log, Version: version, Engine: eng, Sweeper: sweeper,
	})
	worker := &delivery.Worker{Engine: eng, Store: a.store, Pool: a.pool, Concurrency: a.cfg.Concurrency, Log: a.log}

	switch cmd {
	case "serve-api":
		return serve(ctx, a.cfg.Port, srv.APIHandler(dist()))
	case "serve-dispatcher":
		return serve(ctx, a.cfg.Port, srv.DispatcherHandler())
	case "worker":
		go sweeper.Loop(ctx, time.Minute)
		go func() { _ = serve(ctx, a.cfg.Port, srv.DispatcherHandler()) }() // health checks
		return worker.Run(ctx)
	default: // dev
		if err := db.Migrate(ctx, a.pool, a.log); err != nil {
			return err
		}
		go sweeper.Loop(ctx, time.Minute)
		go func() {
			if err := worker.Run(ctx); err != nil {
				a.log.Error("worker", "err", err)
			}
		}()
		a.log.Info("wirepost dev server", "url", a.cfg.PublicURL)
		return serve(ctx, a.cfg.Port, srv.APIHandler(dist()))
	}
}

func dist() fs.FS {
	d := web.Dist()
	if _, err := fs.Stat(d, "index.html"); err != nil {
		return d // the SPA handler explains how to build it
	}
	return d
}

func seed(ctx context.Context, a *app) error {
	if a.cfg.Production() {
		return errors.New("seed is for local development only")
	}
	if err := db.Migrate(ctx, a.pool, a.log); err != nil {
		return err
	}
	org, key, err := a.store.CreateOrg(ctx, "Acme Demo", "demo@example.com")
	if err != nil {
		return err
	}
	fmt.Printf("Organization: %s (%s)\nSecret key:   %s\n\nSign in at %s/login with this key. It is shown only once.\n",
		org.Name, org.ID, key, a.cfg.PublicURL)
	return nil
}

// serve runs an HTTP server and shuts it down gracefully on SIGTERM, which is
// what Cloud Run sends before stopping an instance.
func serve(ctx context.Context, port string, h http.Handler) error {
	srv := &http.Server{
		Addr:              ":" + port,
		Handler:           h,
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      90 * time.Second,
		IdleTimeout:       120 * time.Second,
	}
	errCh := make(chan error, 1)
	go func() { errCh <- srv.ListenAndServe() }()
	slog.Info("listening", "addr", srv.Addr)
	select {
	case err := <-errCh:
		if errors.Is(err, http.ErrServerClosed) {
			return nil
		}
		return err
	case <-ctx.Done():
	}
	sctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	return srv.Shutdown(sctx)
}

func envOr(k, def string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return def
}
