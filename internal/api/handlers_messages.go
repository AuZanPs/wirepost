package api

import (
	"encoding/json"
	"errors"
	"net/http"
	"strings"

	"github.com/go-chi/chi/v5"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/metric"

	"github.com/AuZanPs/wirepost/internal/store"
)

type publishInput struct {
	EventType string          `json:"eventType"`
	EventID   string          `json:"eventId"`
	Payload   json.RawMessage `json:"payload"`
}

func (s *Server) publish(w http.ResponseWriter, r *http.Request) {
	if isPortal(r.Context()) {
		writeError(w, r, http.StatusForbidden, "forbidden", "Portal tokens can't publish messages.")
		return
	}
	var in publishInput
	if !decode(w, r, s.cfg.MaxPayload+4<<10, &in) {
		return
	}
	f := map[string]string{}
	if !eventTypePattern.MatchString(in.EventType) || len(in.EventType) > 100 {
		f["eventType"] = "Use lowercase dotted names like invoice.paid."
	}
	var obj map[string]any
	if len(in.Payload) == 0 || json.Unmarshal(in.Payload, &obj) != nil {
		f["payload"] = "Payload must be a JSON object."
	} else if int64(len(in.Payload)) > s.cfg.MaxPayload {
		f["payload"] = "Payload is too large."
	}
	if key := strings.TrimSpace(r.Header.Get("Idempotency-Key")); key != "" {
		in.EventID = key
	}
	if len(in.EventID) > 255 {
		f["eventId"] = "At most 255 characters."
	}
	if len(f) > 0 {
		writeValidation(w, r, f)
		return
	}

	org := orgFrom(r.Context())
	if quota := store.PlanQuota[org.Plan]; quota > 0 {
		used, err := s.usage(r, org.ID, false)
		if err != nil {
			s.writeStoreError(w, r, err, "Usage")
			return
		}
		if used >= quota {
			writeError(w, r, http.StatusTooManyRequests, "quota_exceeded",
				"Monthly message quota reached for the "+org.Plan+" plan. Upgrade in Settings > Billing.")
			return
		}
	}
	app := appFrom(r.Context())
	s.doPublish(w, r, store.PublishInput{
		OrgID: org.ID, AppID: app.ID, EventType: in.EventType, EventID: in.EventID, Payload: in.Payload,
	})
}

// doPublish stores the message, hands its deliveries to the queue and answers.
func (s *Server) doPublish(w http.ResponseWriter, r *http.Request, in store.PublishInput) {
	in.MarkEnqueued = s.publisher.External()
	res, err := s.store.Publish(r.Context(), in)
	if err != nil {
		s.writeStoreError(w, r, err, "Message")
		return
	}
	if res.Duplicate {
		writeJSON(w, http.StatusOK, res.Message)
		return
	}
	s.bumpUsage(in.OrgID, 1)
	if s.metrics != nil {
		s.metrics.MessagesPublished.Add(r.Context(), 1, metric.WithAttributes(attribute.String("event_type", in.EventType)))
	}
	s.enqueue(r, res.DeliveryIDs)
	writeJSON(w, http.StatusAccepted, res.Message)
}

// enqueue publishes after commit. A failure is logged, not returned: the rows
// are durable and the sweeper re-enqueues them within a couple of minutes.
func (s *Server) enqueue(r *http.Request, idList []string) {
	if len(idList) == 0 {
		return
	}
	if err := s.publisher.Publish(r.Context(), idList); err != nil {
		s.log.WarnContext(r.Context(), "enqueue failed; sweeper will retry", append(logAttrs(r), "err", err, "count", len(idList))...)
		if s.publisher.External() {
			_ = s.store.ClearEnqueued(r.Context(), idList)
		}
	}
}

func (s *Server) listMessages(w http.ResponseWriter, r *http.Request) {
	app := appFrom(r.Context())
	p, err := s.store.ListMessages(r.Context(), app.OrgID, app.ID,
		store.MessageFilter{ListOpts: listOpts(r), EventType: r.URL.Query().Get("eventType")})
	if err != nil {
		s.writeStoreError(w, r, err, "Messages")
		return
	}
	writeJSON(w, http.StatusOK, p)
}

func (s *Server) getMessage(w http.ResponseWriter, r *http.Request) {
	app := appFrom(r.Context())
	m, err := s.store.GetMessage(r.Context(), app.OrgID, app.ID, chi.URLParam(r, "messageId"))
	if err != nil {
		s.writeStoreError(w, r, err, "Message")
		return
	}
	d, err := s.store.ListDeliveries(r.Context(), app.OrgID, store.DeliveryFilter{AppID: app.ID, MessageID: m.ID})
	if err != nil {
		s.writeStoreError(w, r, err, "Deliveries")
		return
	}
	writeJSON(w, http.StatusOK, struct {
		store.Message
		Deliveries []store.Delivery `json:"deliveries"`
	}{m, d.Data})
}

func (s *Server) listDeliveries(w http.ResponseWriter, r *http.Request) {
	app := appFrom(r.Context())
	q := r.URL.Query()
	status := q.Get("status")
	switch status {
	case "", store.StatusPending, store.StatusSending, store.StatusSucceeded, store.StatusFailed, store.StatusCanceled:
	default:
		writeValidation(w, r, map[string]string{"status": "Unknown status."})
		return
	}
	p, err := s.store.ListDeliveries(r.Context(), app.OrgID, store.DeliveryFilter{
		ListOpts: listOpts(r), AppID: app.ID, EndpointID: q.Get("endpointId"), Status: status,
	})
	if err != nil {
		s.writeStoreError(w, r, err, "Deliveries")
		return
	}
	writeJSON(w, http.StatusOK, p)
}

// scopeApp is "" for org keys and the token's app for portal requests.
func scopeApp(r *http.Request) string {
	if isPortal(r.Context()) {
		return appFrom(r.Context()).ID
	}
	return ""
}

func (s *Server) getDelivery(w http.ResponseWriter, r *http.Request) {
	d, err := s.store.GetDelivery(r.Context(), orgFrom(r.Context()).ID, scopeApp(r), chi.URLParam(r, "deliveryId"))
	if err != nil {
		s.writeStoreError(w, r, err, "Delivery")
		return
	}
	writeJSON(w, http.StatusOK, d)
}

func (s *Server) retryDelivery(w http.ResponseWriter, r *http.Request) {
	d, err := s.store.RetryNow(r.Context(), orgFrom(r.Context()).ID, scopeApp(r), chi.URLParam(r, "deliveryId"))
	if errors.Is(err, store.ErrConflict) {
		writeError(w, r, http.StatusConflict, "in_flight", "This delivery is being attempted right now.")
		return
	}
	if err != nil {
		s.writeStoreError(w, r, err, "Delivery")
		return
	}
	s.enqueue(r, []string{d.ID})
	writeJSON(w, http.StatusAccepted, d)
}
