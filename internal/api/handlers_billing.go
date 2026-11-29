package api

import (
	"errors"
	"io"
	"net/http"

	"github.com/AuZanPs/wirepost/internal/billing"
	"github.com/AuZanPs/wirepost/internal/store"
)

func (s *Server) billingOff(w http.ResponseWriter, r *http.Request) bool {
	if s.billing == nil {
		writeError(w, r, http.StatusNotImplemented, "billing_disabled", "Billing is not configured on this installation.")
		return true
	}
	return false
}

func (s *Server) billingStatus(w http.ResponseWriter, r *http.Request) {
	if s.billingOff(w, r) {
		return
	}
	org, err := s.store.GetOrg(r.Context(), orgFrom(r.Context()).ID)
	if err != nil {
		s.writeStoreError(w, r, err, "Organization")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"plan":             org.Plan,
		"status":           org.BillingStatus,
		"currentPeriodEnd": org.BillingPeriodEnd,
		"provider":         s.billing.Name(),
		"testMode":         s.billing.TestMode(),
	})
}

func (s *Server) billingCheckout(w http.ResponseWriter, r *http.Request) {
	if s.billingOff(w, r) {
		return
	}
	var in struct {
		Plan     string `json:"plan"`
		Interval string `json:"interval"`
	}
	if !decode(w, r, 1<<10, &in) {
		return
	}
	if in.Interval == "" {
		in.Interval = "month"
	}
	org := orgFrom(r.Context())
	email := ""
	if org.Email != nil {
		email = *org.Email
	}
	url, err := s.billing.Checkout(r.Context(), billing.CheckoutInput{
		OrgID: org.ID, OrgName: org.Name, Email: email, Plan: in.Plan, Interval: in.Interval,
		ReturnURL: s.cfg.PublicURL + "/app/settings?checkout=done",
	})
	if errors.Is(err, billing.ErrUnknownPlan) {
		writeValidation(w, r, map[string]string{"plan": "Choose starter or growth, monthly or yearly."})
		return
	}
	if err != nil {
		s.log.ErrorContext(r.Context(), "checkout failed", "err", err)
		writeError(w, r, http.StatusBadGateway, "billing_error", "The payment provider didn't respond. Try again.")
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"url": url})
}

func (s *Server) billingPortal(w http.ResponseWriter, r *http.Request) {
	if s.billingOff(w, r) {
		return
	}
	org, err := s.store.GetOrg(r.Context(), orgFrom(r.Context()).ID)
	if err != nil {
		s.writeStoreError(w, r, err, "Organization")
		return
	}
	customer := ""
	if org.BillingCustomerID != nil {
		customer = *org.BillingCustomerID
	}
	url, err := s.billing.Portal(r.Context(), customer, s.cfg.PublicURL+"/app/settings")
	if errors.Is(err, billing.ErrNoCustomer) {
		writeError(w, r, http.StatusConflict, "no_subscription", "Subscribe to a plan first.")
		return
	}
	if err != nil {
		s.log.ErrorContext(r.Context(), "billing portal failed", "err", err)
		writeError(w, r, http.StatusBadGateway, "billing_error", "The payment provider didn't respond. Try again.")
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"url": url})
}

// billingWebhook receives subscription changes from the provider. Retried
// events are deduplicated by their webhook-id.
func (s *Server) billingWebhook(w http.ResponseWriter, r *http.Request) {
	if s.billingOff(w, r) {
		return
	}
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 256<<10))
	if err != nil {
		writeError(w, r, http.StatusRequestEntityTooLarge, "payload_too_large", "Body too large.")
		return
	}
	ev, err := s.billing.ParseWebhook(r.Header, body)
	if err != nil {
		writeError(w, r, http.StatusUnauthorized, "bad_signature", "Signature check failed.")
		return
	}
	fresh, err := s.store.FirstSeenBillingEvent(r.Context(), ev.ID, ev.Type)
	if err != nil {
		s.writeStoreError(w, r, err, "Event")
		return
	}
	if !fresh || ev.OrgID == "" {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	err = s.store.UpdateBilling(r.Context(), ev.OrgID, store.BillingUpdate{
		Plan: ev.Plan, CustomerID: ev.CustomerID, SubscriptionID: ev.SubscriptionID, Status: ev.Status, PeriodEnd: ev.PeriodEnd,
	})
	if err != nil && !errors.Is(err, store.ErrNotFound) {
		s.writeStoreError(w, r, err, "Organization")
		return
	}
	s.log.InfoContext(r.Context(), "billing event", "event", "billing."+ev.Type, "org_id", ev.OrgID, "plan", ev.Plan)
	w.WriteHeader(http.StatusNoContent)
}
