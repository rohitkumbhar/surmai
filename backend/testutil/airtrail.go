package testutil

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"sync"
	"testing"
)

// AirTrailKey is the API key the fake AirTrail accepts.
const AirTrailKey = "at_live_0123456789abcdef"

// FakeAirTrail answers like AirTrail's API v1, for one person with the key
// AirTrailKey.
type FakeAirTrail struct {
	*httptest.Server
	mu sync.Mutex
	// Flights are listed newest first, PageSize at a time
	Flights  []map[string]any
	PageSize int
	// Added are the bodies of the flights added
	Added []map[string]any
	// Pages counts the pages of flights read
	Pages int
	// Forbid answers 403 to adding a flight
	Forbid bool
}

// AirTrailAirports are the airports the fake knows.
var AirTrailAirports = []map[string]any{
	{"id": 23335, "icao": "EDDB", "iata": "BER", "name": "Berlin Brandenburg Airport", "timezone": "Europe/Berlin"},
	{"id": 24479, "icao": "ELLX", "iata": "LUX", "name": "Luxembourg-Findel Intl.", "timezone": "Europe/Luxembourg"},
}

func NewFakeAirTrail(t testing.TB) *FakeAirTrail {
	f := &FakeAirTrail{PageSize: 100}
	f.Server = httptest.NewServer(http.HandlerFunc(f.serve))
	t.Cleanup(f.Close)
	return f
}

func (f *FakeAirTrail) serve(w http.ResponseWriter, r *http.Request) {
	f.mu.Lock()
	defer f.mu.Unlock()
	answer := func(status int, body any) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(status)
		_ = json.NewEncoder(w).Encode(body)
	}
	if r.URL.Path == "/api/v1" {
		answer(http.StatusOK, map[string]any{"api": map[string]any{"version": "v1"}, "instance": map[string]any{"version": "3.9.0"}})
		return
	}
	if r.Header.Get("Authorization") != "Bearer "+AirTrailKey {
		answer(http.StatusUnauthorized, map[string]any{"error": map[string]any{"code": "unauthorized", "message": "Invalid credential"}})
		return
	}
	switch {
	case r.URL.Path == "/api/v1/me":
		answer(http.StatusOK, map[string]any{"data": map[string]any{"id": "kyvb8k3lnub5y5f", "username": "platypus", "displayName": "Nikolaus"}})
	case r.URL.Path == "/api/v1/airports":
		query := strings.ToUpper(r.URL.Query().Get("query"))
		found := []map[string]any{}
		for _, airport := range AirTrailAirports {
			if airport["iata"] == query || airport["icao"] == query {
				found = append(found, airport)
			}
		}
		answer(http.StatusOK, map[string]any{"data": found, "page": map[string]any{"nextCursor": nil}})
	case r.URL.Path == "/api/v1/airlines":
		found := []map[string]any{}
		switch strings.ToUpper(r.URL.Query().Get("query")) {
		case "LG":
			found = append(found, map[string]any{"id": 642, "name": "Luxair", "icao": "LGL", "iata": "LG"})
		case "IB":
			found = append(found, map[string]any{"id": 531, "name": "Iberia", "icao": "IBE", "iata": "IB"})
		}
		answer(http.StatusOK, map[string]any{"data": found, "page": map[string]any{"nextCursor": nil}})
	case r.URL.Path == "/api/v1/flights" && r.Method == http.MethodGet:
		f.Pages++
		start, _ := strconv.Atoi(r.URL.Query().Get("cursor"))
		end := min(start+f.PageSize, len(f.Flights))
		var next any
		if end < len(f.Flights) {
			next = strconv.Itoa(end)
		}
		answer(http.StatusOK, map[string]any{"data": f.Flights[start:end], "page": map[string]any{"nextCursor": next}})
	case r.URL.Path == "/api/v1/flights" && r.Method == http.MethodPost:
		if f.Forbid {
			answer(http.StatusForbidden, map[string]any{"error": map[string]any{"code": "insufficient_scope", "message": "flight.create.own"}})
			return
		}
		var body map[string]any
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			answer(http.StatusUnprocessableEntity, map[string]any{"error": map[string]any{"code": "validation_failed"}})
			return
		}
		f.Added = append(f.Added, body)
		answer(http.StatusCreated, map[string]any{"data": map[string]any{"id": 100 + len(f.Added)}})
	default:
		answer(http.StatusNotFound, map[string]any{"error": map[string]any{"code": "not_found"}})
	}
}

// AirTrailFlight is a flight of the person, LG9474 from Berlin to Luxembourg
// unless changed.
func AirTrailFlight(id int, date string) map[string]any {
	return map[string]any{
		"id": id, "date": date, "datePrecision": "day",
		"departure": date + "T19:05:00.000+00:00", "arrival": date + "T20:35:00.000+00:00",
		"flightNumber": "LG9474",
		"from":         AirTrailAirports[0], "to": AirTrailAirports[1],
		"airline": map[string]any{"id": 642, "name": "Luxair", "icao": "LGL", "iata": "LG"},
		"passengers": []any{map[string]any{
			"user": map[string]any{"id": "kyvb8k3lnub5y5f"}, "seatNumber": "F17",
		}},
	}
}
