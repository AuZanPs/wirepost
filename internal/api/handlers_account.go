package api

import (
	"net/http"
	"net/mail"
	"strings"
	"time"

	"github.com/AuZanPs/wirepost/internal/store"
)

func (s *Server) me(w http.ResponseWriter, r *http.Request) {
	org := orgFrom(r.Context())
	key, _ := r.Context().Value(keyAPIKey).(store.APIKey)
	used, err := s.usage(r, org.ID, true)
	if err != nil {
		s.writeStoreError(w, r, err, "Usage")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"org": map[string]any{
			"id": org.ID, "name": org.Name, "plan": org.Plan, "region": s.cfg.Region, "createdAt": org.CreatedAt,
		},
		"key":   map[string]any{"id": key.ID, "name": key.Name, "prefix": key.Prefix},
		"usage": map[string]any{"messagesThisMonth": used, "messageQuota": store.PlanQuota[org.Plan]},
	})
}

// usage returns this month's message count, cached briefly so the publish hot
// path doesn't run a count on every request.
func (s *Server) usage(r *http.Request, orgID string, fresh bool) (int, error) {
	s.quotaMu.Lock()
	e, ok := s.quotaCache[orgID]
	s.quotaMu.Unlock()
	if ok && !fresh && time.Since(e.at) < 30*time.Second {
		return e.used, nil
	}
	n, err := s.store.MessagesThisMonth(r.Context(), orgID)
	if err != nil {
		return 0, err
	}
	s.quotaMu.Lock()
	s.quotaCache[orgID] = quotaEntry{used: n, at: time.Now()}
	s.quotaMu.Unlock()
	return n, nil
}

func (s *Server) bumpUsage(orgID string, n int) {
	s.quotaMu.Lock()
	if e, ok := s.quotaCache[orgID]; ok {
		e.used += n
		s.quotaCache[orgID] = e
	}
	s.quotaMu.Unlock()
}

func windowParam(r *http.Request) (string, bool) {
	wnd := r.URL.Query().Get("window")
	if wnd == "" {
		wnd = "24h"
	}
	_, ok := store.Windows[wnd]
	return wnd, ok
}

func (s *Server) orgStats(w http.ResponseWriter, r *http.Request) {
	wnd, ok := windowParam(r)
	if !ok {
		writeValidation(w, r, map[string]string{"window": "Use one of 1h, 24h, 7d, 30d."})
		return
	}
	f := store.StatsFilter{}
	if appID := r.URL.Query().Get("appId"); appID != "" {
		app, err := s.store.GetApp(r.Context(), orgFrom(r.Context()).ID, appID)
		if err != nil {
			s.writeStoreError(w, r, err, "Application")
			return
		}
		f.AppID = app.ID
	}
	st, err := s.store.Stats(r.Context(), orgFrom(r.Context()).ID, wnd, f)
	if err != nil {
		s.writeStoreError(w, r, err, "Stats")
		return
	}
	writeJSON(w, http.StatusOK, st)
}

type signupInput struct {
	OrgName string `json:"orgName"`
	Email   string `json:"email"`
}

// signup creates an organization and returns its first key, once.
func (s *Server) signup(w http.ResponseWriter, r *http.Request) {
	if !s.cfg.SignupEnabled {
		writeError(w, r, http.StatusForbidden, "signup_closed", "Sign-ups are closed on this installation.")
		return
	}
	if !s.signupLimiter.allow(clientIP(r), w) {
		writeError(w, r, http.StatusTooManyRequests, "rate_limited", "Too many sign-ups from this address. Try again later.")
		return
	}
	var in signupInput
	if !decode(w, r, 4<<10, &in) {
		return
	}
	in.OrgName = strings.TrimSpace(in.OrgName)
	in.Email = strings.TrimSpace(in.Email)
	fields := map[string]string{}
	if in.OrgName == "" || len(in.OrgName) > 120 {
		fields["orgName"] = "Give your organization a name (up to 120 characters)."
	}
	if addr, err := mail.ParseAddress(in.Email); err != nil || addr.Address != in.Email {
		fields["email"] = "Enter a valid email address."
	}
	if len(fields) > 0 {
		writeValidation(w, r, fields)
		return
	}
	org, key, err := s.store.CreateOrg(r.Context(), in.OrgName, in.Email)
	if err != nil {
		s.writeStoreError(w, r, err, "Organization")
		return
	}
	s.log.InfoContext(r.Context(), "org signup", "event", "org.signup", "org_id", org.ID)
	writeJSON(w, http.StatusCreated, map[string]any{
		"org":       map[string]any{"id": org.ID, "name": org.Name, "plan": org.Plan, "region": s.cfg.Region, "createdAt": org.CreatedAt},
		"secretKey": key,
	})
}
