// Package ids generates prefixed, time-sortable identifiers such as
// "msg_01JDQ3Z8W6M1V7Y0C8N4A2B5KT". The body is a ULID: 48 bits of
// millisecond time followed by 80 random bits, Crockford base32 encoded.
// Sorting IDs as strings sorts them by creation time, which keyset
// pagination relies on.
package ids

import (
	"crypto/rand"
	"encoding/binary"
	"strings"
	"time"
)

const alphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"

// Prefixes used across the API.
const (
	Org      = "org"
	APIKey   = "key"
	App      = "app"
	Endpoint = "ep"
	Message  = "msg"
	Delivery = "dlv"
	Attempt  = "att"
)

// New returns a new ID with the given prefix.
func New(prefix string) string {
	return prefix + "_" + ulid(time.Now())
}

// HasPrefix reports whether id looks like an ID of the given kind.
func HasPrefix(id, prefix string) bool {
	return strings.HasPrefix(id, prefix+"_") && len(id) == len(prefix)+1+26
}

func ulid(t time.Time) string {
	var b [16]byte
	ms := uint64(t.UnixMilli())
	binary.BigEndian.PutUint16(b[0:2], uint16(ms>>32))
	binary.BigEndian.PutUint32(b[2:6], uint32(ms))
	if _, err := rand.Read(b[6:]); err != nil {
		panic(err)
	}
	return encode(b)
}

// encode writes 128 bits as 26 base32 characters (the first carries 3 bits).
func encode(b [16]byte) string {
	hi := binary.BigEndian.Uint64(b[0:8])
	lo := binary.BigEndian.Uint64(b[8:16])
	out := make([]byte, 26)
	for i := 25; i >= 0; i-- {
		out[i] = alphabet[lo&0x1f]
		lo = (lo >> 5) | (hi << 59)
		hi >>= 5
	}
	return string(out)
}
