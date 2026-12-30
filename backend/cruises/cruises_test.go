package cruises

import (
	"encoding/json"
	"testing"
	"time"
)

func TestPortCallsInTheOrderOfArrival(t *testing.T) {
	var metadata map[string]any
	err := json.Unmarshal([]byte(`{"ship": "Aurora", "portCalls": [
		{"place": {"name": "Belize City"}, "arrival": "2027-03-10T09:00:00Z", "tender": true},
		{"place": {"name": " Cozumel "}, "arrival": "2027-03-08T08:00:00Z", "allAboard": "2027-03-08T16:30:00Z"},
		{"place": {"name": ""}, "arrival": "2027-03-09T08:00:00Z"},
		{"arrival": "2027-03-09T08:00:00Z"},
		"not a port"
	]}`), &metadata)
	if err != nil {
		t.Fatal(err)
	}

	calls := PortCalls(metadata)
	if len(calls) != 2 || calls[0].Port != "Cozumel" || calls[1].Port != "Belize City" {
		t.Fatalf("got %+v", calls)
	}
	if want := time.Date(2027, 3, 8, 16, 30, 0, 0, time.UTC); !calls[0].AllAboard.Equal(want) {
		t.Errorf("all aboard at %v, want the ship time %v", calls[0].AllAboard, want)
	}
	if !calls[1].Tender || !calls[1].AllAboard.IsZero() {
		t.Errorf("Belize City is %+v", calls[1])
	}
}

func TestPortCallsOfABookingWithoutThem(t *testing.T) {
	for _, metadata := range []map[string]any{nil, {}, {"portCalls": "none"}} {
		if calls := PortCalls(metadata); len(calls) != 0 {
			t.Errorf("%v gives %v", metadata, calls)
		}
	}
}
