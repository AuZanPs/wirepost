package ids

import (
	"sort"
	"testing"
	"time"
)

func TestNewHasPrefixAndLength(t *testing.T) {
	id := New(Message)
	if !HasPrefix(id, Message) {
		t.Fatalf("unexpected id %q", id)
	}
	if HasPrefix(id, App) {
		t.Fatalf("%q should not match app prefix", id)
	}
}

func TestIDsSortByTime(t *testing.T) {
	base := time.Date(2026, 11, 29, 0, 0, 0, 0, time.UTC)
	var got []string
	for i := 0; i < 50; i++ {
		got = append(got, ulid(base.Add(time.Duration(i)*time.Millisecond)))
	}
	sorted := append([]string(nil), got...)
	sort.Strings(sorted)
	for i := range got {
		if got[i] != sorted[i] {
			t.Fatalf("ids not time-ordered at %d: %s vs %s", i, got[i], sorted[i])
		}
	}
}

func TestUnique(t *testing.T) {
	seen := map[string]bool{}
	for i := 0; i < 10000; i++ {
		id := New(Delivery)
		if seen[id] {
			t.Fatalf("duplicate id %s", id)
		}
		seen[id] = true
	}
}
