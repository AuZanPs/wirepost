package api

import (
	"bytes"
	"encoding/json"
	"net/http"
	"regexp"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/AuZanPs/wirepost/internal/delivery"
	"github.com/AuZanPs/wirepost/internal/store"
)

var headerNamePattern = regexp.MustCompile("^[A-Za-z0-9!#$%&'*+.^_`|~-]{1,64}$")

type endpointInput struct {
	URL             *string           `json:"url"`
	Description     *string           `json:"description"`
	EventTypes      *[]string         `json:"eventTypes"`
	RateLimitPerSec json.RawMessage   `json:"rateLimitPerSec"`
	Headers         map[string]string `json:"headers"`
	Disabled        *bool             `json:"disabled"`
}

func (s *Server) parseEndpoint(r *http.Request, in endpointInput, create bool) (store.EndpointInput, map[string]string) {
	f := map[string]string{}
	out := store.EndpointInput{URL: in.URL, Description: in.Description, EventTypes: in.EventTypes,
		Headers: in.Headers, Disabled: in.Disabled}
	if create && in.URL == nil {
		f["url"] = "URL is required."
	} else if in.URL != nil {
		if err := delivery.ValidateURL(r.Context(), *in.URL, s.cfg.Production(), s.cfg.AllowPrivate); err != nil {
			f["url"] = "URL " + err.Error() + "."
		}
	}
	if in.Description != nil && len(*in.Description) > 500 {
		f["description"] = "At most 500 characters."
	}
	if in.EventTypes != nil {
		if len(*in.EventTypes) > 100 {
			f["eventTypes"] = "At most 100 event types."
		}
		for _, t := range *in.EventTypes {
			if !eventTypePattern.MatchString(t) {
				f["eventTypes"] = "Invalid event type " + t + "."
			}
		}
	}
	if len(in.RateLimitPerSec) > 0 {
		var rate *int
		if !bytes.Equal(in.RateLimitPerSec, []byte("null")) {
			var n int
			if json.Unmarshal(in.RateLimitPerSec, &n) != nil || n < 1 || n > 1000 {
				f["rateLimitPerSec"] = "Use a whole number from 1 to 1000, or null."
			}
			rate = &n
		}
		out.RateLimitPerSec = &rate
	}
	if len(in.Headers) > 20 {
		f["headers"] = "At most 20 headers."
	}
	for k, v := range in.Headers {
		if !headerNamePattern.MatchString(k) || len(v) > 1024 {
			f["headers"] = "Invalid header " + k + "."
		}
	}
	return out, f
}

func (s *Server) listEndpoints(w http.ResponseWriter, r *http.Request) {
	app := appFrom(r.Context())
	p, err := s.store.ListEndpoints(r.Context(), app.OrgID, app.ID, listOpts(r))
	if err != nil {
		s.writeStoreError(w, r, err, "Endpoints")
		return
	}
	writeJSON(w, http.StatusOK, p)
}

func (s *Server) createEndpoint(w http.ResponseWriter, r *http.Request) {
	var in endpointInput
	if !decode(w, r, 32<<10, &in) {
		return
	}
	parsed, f := s.parseEndpoint(r, in, true)
	if len(f) > 0 {
		writeValidation(w, r, f)
		return
	}
	app := appFrom(r.Context())
	ep, err := s.store.CreateEndpoint(r.Context(), app.OrgID, app.ID, parsed)
	if err != nil {
		s.writeStoreError(w, r, err, "Endpoint")
		return
	}
	writeJSON(w, http.StatusCreated, ep)
}

func (s *Server) endpoint(w http.ResponseWriter, r *http.Request) (store.Endpoint, bool) {
	app := appFrom(r.Context())
	ep, err := s.store.GetEndpoint(r.Context(), app.OrgID, app.ID, chi.URLParam(r, "endpointId"))
	if err != nil {
		s.writeStoreError(w, r, err, "Endpoint")
		return ep, false
	}
	return ep, true
}

func (s *Server) getEndpoint(w http.ResponseWriter, r *http.Request) {
	if ep, ok := s.endpoint(w, r); ok {
		writeJSON(w, http.StatusOK, ep)
	}
}

func (s *Server) updateEndpoint(w http.ResponseWriter, r *http.Request) {
	var in endpointInput
	if !decode(w, r, 32<<10, &in) {
		return
	}
	parsed, f := s.parseEndpoint(r, in, false)
	if len(f) > 0 {
		writeValidation(w, r, f)
		return
	}
	app := appFrom(r.Context())
	ep, err := s.store.UpdateEndpoint(r.Context(), app.OrgID, app.ID, chi.URLParam(r, "endpointId"), parsed)
	if err != nil {
		s.writeStoreError(w, r, err, "Endpoint")
		return
	}
	writeJSON(w, http.StatusOK, ep)
}

func (s *Server) deleteEndpoint(w http.ResponseWriter, r *http.Request) {
	app := appFrom(r.Context())
	if err := s.store.DeleteEndpoint(r.Context(), app.OrgID, app.ID, chi.URLParam(r, "endpointId")); err != nil {
		s.writeStoreError(w, r, err, "Endpoint")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func secretBody(ep store.Endpoint) map[string]any {
	var prev *time.Time
	if ep.PreviousSecretExpiresAt != nil && time.Now().Before(*ep.PreviousSecretExpiresAt) {
		prev = ep.PreviousSecretExpiresAt
	}
	return map[string]any{"secret": ep.Secret, "previousSecretExpiresAt": prev}
}

func (s *Server) getSecret(w http.ResponseWriter, r *http.Request) {
	if ep, ok := s.endpoint(w, r); ok {
		writeJSON(w, http.StatusOK, secretBody(ep))
	}
}

func (s *Server) rotateSecret(w http.ResponseWriter, r *http.Request) {
	app := appFrom(r.Context())
	ep, err := s.store.RotateSecret(r.Context(), app.OrgID, app.ID, chi.URLParam(r, "endpointId"))
	if err != nil {
		s.writeStoreError(w, r, err, "Endpoint")
		return
	}
	writeJSON(w, http.StatusOK, secretBody(ep))
}

func (s *Server) testEndpoint(w http.ResponseWriter, r *http.Request) {
	ep, ok := s.endpoint(w, r)
	if !ok {
		return
	}
	var in struct {
		EventType string `json:"eventType"`
	}
	if r.ContentLength > 0 && !decode(w, r, 1<<10, &in) {
		return
	}
	if in.EventType == "" {
		in.EventType = "wirepost.test"
	}
	payload, _ := json.Marshal(map[string]any{"message": "This is a test event from Wirepost.", "endpointId": ep.ID})
	s.doPublish(w, r, store.PublishInput{
		OrgID: ep.OrgID, AppID: ep.AppID, EventType: in.EventType, Payload: payload, OnlyEndpointID: ep.ID,
	})
}

func (s *Server) recoverEndpoint(w http.ResponseWriter, r *http.Request) {
	ep, ok := s.endpoint(w, r)
	if !ok {
		return
	}
	var in struct {
		Since time.Time `json:"since"`
	}
	if !decode(w, r, 1<<10, &in) {
		return
	}
	if in.Since.IsZero() || in.Since.Before(time.Now().AddDate(0, 0, -s.cfg.RetentionDays-1)) {
		writeValidation(w, r, map[string]string{"since": "Give a time within the retention period."})
		return
	}
	idList, err := s.store.Recover(r.Context(), ep.OrgID, ep.ID, in.Since)
	if err != nil {
		s.writeStoreError(w, r, err, "Deliveries")
		return
	}
	s.enqueue(r, idList)
	writeJSON(w, http.StatusAccepted, map[string]int{"requeued": len(idList)})
}

func (s *Server) endpointStats(w http.ResponseWriter, r *http.Request) {
	ep, ok := s.endpoint(w, r)
	if !ok {
		return
	}
	wnd, valid := windowParam(r)
	if !valid {
		writeValidation(w, r, map[string]string{"window": "Use one of 1h, 24h, 7d, 30d."})
		return
	}
	st, err := s.store.Stats(r.Context(), ep.OrgID, wnd, store.StatsFilter{EndpointID: ep.ID})
	if err != nil {
		s.writeStoreError(w, r, err, "Stats")
		return
	}
	writeJSON(w, http.StatusOK, st)
}
