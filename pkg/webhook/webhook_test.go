package webhook

import (
	"errors"
	"net/http"
	"strings"
	"testing"
	"time"
)

// Vector from the Standard Webhooks specification test suite.
func TestSignMatchesSpecVector(t *testing.T) {
	key, err := DecodeSecret("whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw")
	if err != nil {
		t.Fatal(err)
	}
	got := Sign(key, "msg_p5jXN8AQM9LWM0D4loKWxJek", time.Unix(1614265330, 0), []byte(`{"test": 2432232314}`))
	want := "v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE="
	if got != want {
		t.Fatalf("signature mismatch\n got %s\nwant %s", got, want)
	}
}

func TestRoundTripWithRotation(t *testing.T) {
	oldSecret, newSecret := NewSecret(), NewSecret()
	body := []byte(`{"type":"invoice.paid"}`)
	h := http.Header{}
	now := time.Now()
	if err := SignHeaders(h, "msg_1", now, body, newSecret, oldSecret); err != nil {
		t.Fatal(err)
	}
	if n := len(strings.Fields(h.Get(HeaderSignature))); n != 2 {
		t.Fatalf("want 2 signatures during rotation, got %d", n)
	}
	for _, s := range []string{oldSecret, newSecret} {
		v, _ := NewVerifier(s)
		if err := v.Verify(h, body); err != nil {
			t.Fatalf("verify with %s: %v", s[:10], err)
		}
	}
	other, _ := NewVerifier(NewSecret())
	if err := other.Verify(h, body); !errors.Is(err, ErrNoMatch) {
		t.Fatalf("want ErrNoMatch, got %v", err)
	}
}

func TestVerifyRejectsTamperingAndReplay(t *testing.T) {
	secret := NewSecret()
	v, _ := NewVerifier(secret)
	body := []byte(`{"amount":100}`)

	h := http.Header{}
	_ = SignHeaders(h, "msg_2", time.Now(), body, secret)
	if err := v.Verify(h, []byte(`{"amount":999}`)); !errors.Is(err, ErrNoMatch) {
		t.Fatalf("tampered body: want ErrNoMatch, got %v", err)
	}

	old := http.Header{}
	_ = SignHeaders(old, "msg_3", time.Now().Add(-10*time.Minute), body, secret)
	if err := v.Verify(old, body); !errors.Is(err, ErrTimestampTooOld) {
		t.Fatalf("old timestamp: want ErrTimestampTooOld, got %v", err)
	}

	if err := v.Verify(http.Header{}, body); !errors.Is(err, ErrMissingHeaders) {
		t.Fatalf("missing headers: want ErrMissingHeaders, got %v", err)
	}
}

func TestDecodeSecretRejectsGarbage(t *testing.T) {
	if _, err := DecodeSecret("whsec_!!!"); !errors.Is(err, ErrInvalidSecret) {
		t.Fatalf("want ErrInvalidSecret, got %v", err)
	}
}
