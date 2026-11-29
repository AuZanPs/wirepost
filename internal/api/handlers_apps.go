package api

import (
	"context"
	"encoding/json"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/AuZanPs/wirepost/internal/store"
)

var (
	eventTypePattern = regexp.MustCompile(`^[a-z0-9_]+(\.[a-z0-9_]+)*$`)
	uidPattern       = regexp.MustCompile(`^[A-Za-z0-9_.:\-]{1,128}$`)
)

// loadApp resolves {appId} (an ID or the org's own uid) for nested routes.
func (s *Server) loadApp(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		app, err := s.store.GetApp(r.Context(), orgFrom(r.Context()).ID, chi.URLParam(r, "appId"))
		if err != nil {
			s.writeStoreError(w, r, err, "Application")
			return
		}
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), keyApp, app)))
	})
}

type appInput struct {
	Name     *string           `json:"name"`
	UID      *string           `json:"uid"`
	Metadata map[string]string `json:"metadata"`
}

func (in appInput) validate(create bool) map[string]string {
	f := map[string]string{}
	if in.Name != nil {
		*in.Name = strings.TrimSpace(*in.Name)
	}
	if create && (in.Name == nil || *in.Name == "") {
		f["name"] = "Name is required."
	} else if in.Name != nil && (*in.Name == "" || len(*in.Name) > 120) {
		f["name"] = "Use 1 to 120 characters."
	}
	if in.UID != nil && !uidPattern.MatchString(*in.UID) {
		f["uid"] = "Use up to 128 letters, digits, or _ . : -"
	}
	if len(in.Metadata) > 20 {
		f["metadata"] = "At most 20 keys."
	}
	return f
}

func (s *Server) listApps(w http.ResponseWriter, r *http.Request) {
	p, err := s.store.ListApps(r.Context(), orgFrom(r.Context()).ID, listOpts(r))
	if err != nil {
		s.writeStoreError(w, r, err, "Applications")
		return
	}
	writeJSON(w, http.StatusOK, p)
}

func (s *Server) createApp(w http.ResponseWriter, r *http.Request) {
	var in appInput
	if !decode(w, r, 16<<10, &in) {
		return
	}
	if f := in.validate(true); len(f) > 0 {
		writeValidation(w, r, f)
		return
	}
	app, err := s.store.CreateApp(r.Context(), orgFrom(r.Context()).ID, store.AppInput{Name: in.Name, UID: in.UID, Metadata: in.Metadata})
	if err != nil {
		s.writeStoreError(w, r, err, "An application with this uid")
		return
	}
	writeJSON(w, http.StatusCreated, app)
}

func (s *Server) getApp(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, appFrom(r.Context()))
}

func (s *Server) updateApp(w http.ResponseWriter, r *http.Request) {
	var in appInput
	if !decode(w, r, 16<<10, &in) {
		return
	}
	if f := in.validate(false); len(f) > 0 {
		writeValidation(w, r, f)
		return
	}
	app, err := s.store.UpdateApp(r.Context(), orgFrom(r.Context()).ID, appFrom(r.Context()).ID,
		store.AppInput{Name: in.Name, UID: in.UID, Metadata: in.Metadata})
	if err != nil {
		s.writeStoreError(w, r, err, "Application")
		return
	}
	writeJSON(w, http.StatusOK, app)
}

func (s *Server) deleteApp(w http.ResponseWriter, r *http.Request) {
	if err := s.store.DeleteApp(r.Context(), orgFrom(r.Context()).ID, appFrom(r.Context()).ID); err != nil {
		s.writeStoreError(w, r, err, "Application")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) mintPortalToken(w http.ResponseWriter, r *http.Request) {
	var in struct {
		TTLMinutes int `json:"ttlMinutes"`
	}
	if r.ContentLength != 0 && !decode(w, r, 1<<10, &in) {
		return
	}
	if in.TTLMinutes == 0 {
		in.TTLMinutes = 60
	}
	if in.TTLMinutes < 5 || in.TTLMinutes > 1440 {
		writeValidation(w, r, map[string]string{"ttlMinutes": "Use 5 to 1440 minutes."})
		return
	}
	app := appFrom(r.Context())
	exp := time.Now().Add(time.Duration(in.TTLMinutes) * time.Minute).UTC()
	token := s.signer.Mint(app.OrgID, app.ID, exp)
	writeJSON(w, http.StatusCreated, map[string]any{
		"token":     token,
		"url":       s.cfg.PublicURL + "/portal#token=" + token,
		"expiresAt": exp,
	})
}

type eventTypeInput struct {
	Name          string          `json:"name"`
	Description   string          `json:"description"`
	SchemaExample json.RawMessage `json:"schemaExample"`
}

func (s *Server) listEventTypes(w http.ResponseWriter, r *http.Request) {
	all := !isPortal(r.Context()) && r.URL.Query().Get("includeArchived") == "true"
	ets, err := s.store.ListEventTypes(r.Context(), orgFrom(r.Context()).ID, all)
	if err != nil {
		s.writeStoreError(w, r, err, "Event types")
		return
	}
	writeJSON(w, http.StatusOK, store.Page[store.EventType]{Data: ets})
}

func (s *Server) upsertEventType(w http.ResponseWriter, r *http.Request) {
	var in eventTypeInput
	if !decode(w, r, 64<<10, &in) {
		return
	}
	f := map[string]string{}
	if !eventTypePattern.MatchString(in.Name) || len(in.Name) > 100 {
		f["name"] = "Use lowercase dotted names like invoice.paid."
	}
	if len(in.Description) > 500 {
		f["description"] = "At most 500 characters."
	}
	if len(in.SchemaExample) > 0 && string(in.SchemaExample) != "null" {
		var obj map[string]any
		if json.Unmarshal(in.SchemaExample, &obj) != nil {
			f["schemaExample"] = "Must be a JSON object."
		}
	} else {
		in.SchemaExample = nil
	}
	if len(f) > 0 {
		writeValidation(w, r, f)
		return
	}
	et, err := s.store.UpsertEventType(r.Context(), orgFrom(r.Context()).ID,
		store.EventType{Name: in.Name, Description: in.Description, SchemaExample: in.SchemaExample})
	if err != nil {
		s.writeStoreError(w, r, err, "Event type")
		return
	}
	writeJSON(w, http.StatusCreated, et)
}

func (s *Server) archiveEventType(w http.ResponseWriter, r *http.Request) {
	if err := s.store.ArchiveEventType(r.Context(), orgFrom(r.Context()).ID, chi.URLParam(r, "name")); err != nil {
		s.writeStoreError(w, r, err, "Event type")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
