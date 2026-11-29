package api

import (
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"strconv"
	"strings"

	"github.com/AuZanPs/wirepost/internal/store"
)

type apiError struct {
	Code      string            `json:"code"`
	Message   string            `json:"message"`
	RequestID string            `json:"requestId,omitempty"`
	Fields    map[string]string `json:"fields,omitempty"`
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func writeError(w http.ResponseWriter, r *http.Request, status int, code, msg string) {
	writeJSON(w, status, map[string]apiError{"error": {Code: code, Message: msg, RequestID: requestID(r.Context())}})
}

func writeValidation(w http.ResponseWriter, r *http.Request, fields map[string]string) {
	writeJSON(w, http.StatusUnprocessableEntity, map[string]apiError{"error": {
		Code: "validation_failed", Message: "Some fields are invalid.", RequestID: requestID(r.Context()), Fields: fields,
	}})
}

// writeStoreError maps data-layer errors to HTTP and logs anything unexpected.
func (s *Server) writeStoreError(w http.ResponseWriter, r *http.Request, err error, what string) {
	switch {
	case errors.Is(err, store.ErrNotFound):
		writeError(w, r, http.StatusNotFound, "not_found", what+" not found.")
	case errors.Is(err, store.ErrConflict):
		writeError(w, r, http.StatusConflict, "conflict", what+" conflicts with an existing one.")
	default:
		s.log.ErrorContext(r.Context(), "request failed", "err", err, "path", r.URL.Path)
		writeError(w, r, http.StatusInternalServerError, "internal", "Something went wrong on our side. Try again.")
	}
}

// decode reads a JSON body with a size cap and rejects unknown fields so typos
// fail loudly instead of being silently ignored.
func decode(w http.ResponseWriter, r *http.Request, limit int64, v any) bool {
	r.Body = http.MaxBytesReader(w, r.Body, limit)
	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()
	if err := dec.Decode(v); err != nil {
		var maxErr *http.MaxBytesError
		switch {
		case errors.As(err, &maxErr):
			writeError(w, r, http.StatusRequestEntityTooLarge, "payload_too_large",
				"Body is larger than "+strconv.FormatInt(limit/1024, 10)+" KiB.")
		case errors.Is(err, io.EOF):
			writeError(w, r, http.StatusBadRequest, "bad_request", "Request body is empty.")
		default:
			writeError(w, r, http.StatusBadRequest, "bad_request", "Invalid JSON: "+strings.TrimPrefix(err.Error(), "json: "))
		}
		return false
	}
	return true
}

func listOpts(r *http.Request) store.ListOpts {
	q := r.URL.Query()
	limit, _ := strconv.Atoi(q.Get("limit"))
	return store.ListOpts{Cursor: q.Get("cursor"), Limit: limit}
}

func logAttrs(r *http.Request) []any {
	return []any{slog.String("path", r.URL.Path), slog.String("request_id", requestID(r.Context()))}
}
