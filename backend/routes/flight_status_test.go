package routes_test

import (
	"backend/testutil"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tests"
)

// A FlightAware stand-in that has the flight leaving today at 10:00 UTC.
func flightAwareToday(t testing.TB, calls *atomic.Int32) *httptest.Server {
	t.Helper()
	today := time.Now().UTC().Format("2006-01-02")
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		_, _ = fmt.Fprintf(w, `{"flights": [{
		  "ident": "%s", "scheduled_out": "%sT10:00:00Z", "gate_origin": "B12", "terminal_origin": "2",
		  "departure_delay": 1500, "origin": {"timezone": "UTC"}, "destination": {"timezone": "UTC"}
		}]}`, strings.TrimPrefix(r.URL.Path, "/flights/"), today)
	}))
	t.Cleanup(server.Close)
	return server
}

// createFlight puts a flight with the given number on a new trip of owner's,
// leaving daysFromToday days from today.
func createFlight(t testing.TB, app *tests.TestApp, owner *core.Record, flightNumber string, daysFromToday int) *core.Record {
	t.Helper()
	trip := testutil.CreateTrip(t, app, owner, nil)
	day := time.Now().UTC().AddDate(0, 0, daysFromToday).Format("2006-01-02")
	metadata, _ := json.Marshal(map[string]any{
		"flightNumber": flightNumber,
		"origin":       map[string]any{"iataCode": "AAA", "timezone": "UTC"},
		"destination":  map[string]any{"iataCode": "BBB", "timezone": "UTC"},
	})
	return testutil.CreateRecord(t, app, "transportations", map[string]any{
		"trip":          trip.Id,
		"type":          "flight",
		"origin":        "AAA",
		"destination":   "BBB",
		"departureTime": day + " 10:00:00.000Z",
		"arrivalTime":   day + " 14:00:00.000Z",
		"metadata":      string(metadata),
	})
}

func statusURL(flight *core.Record) string {
	return "/api/surmai/transportations/" + flight.Id + "/flight-status"
}

func TestFlightStatusOnTheDayOfTheFlight(t *testing.T) {
	app := testutil.NewApp(t)
	user := testutil.CreateUser(t, app, "flyer@example.com")
	var calls atomic.Int32
	setFlightProvider(t, app, "flightaware", flightAwareToday(t, &calls).URL)
	flight := createFlight(t, app, user, "ST101", 0)

	client := testutil.NewClient(t, app)
	recorder := client.Request(http.MethodGet, statusURL(flight), "", user)
	if recorder.Code != http.StatusOK {
		t.Fatalf("status = %d, body %s", recorder.Code, testutil.Body(t, recorder))
	}
	body := testutil.Body(t, recorder)
	for _, want := range []string{`"status":"delayed"`, `"departureGate":"B12"`, `"departureTerminal":"2"`, `"departureDelayMinutes":25`} {
		if !strings.Contains(body, want) {
			t.Errorf("response is missing %s: %s", want, body)
		}
	}

	// looking again within a few minutes does not ask FlightAware again
	client.Request(http.MethodGet, statusURL(flight), "", user)
	if got := calls.Load(); got != 1 {
		t.Errorf("FlightAware was asked %d times, want 1", got)
	}
}

func TestFlightStatusOnlyOnTheDayOfTheFlight(t *testing.T) {
	app := testutil.NewApp(t)
	user := testutil.CreateUser(t, app, "flyer@example.com")
	var calls atomic.Int32
	setFlightProvider(t, app, "flightaware", flightAwareToday(t, &calls).URL)

	client := testutil.NewClient(t, app)
	for _, days := range []int{3, -2} {
		recorder := client.Request(http.MethodGet, statusURL(createFlight(t, app, user, fmt.Sprintf("ST2%d", days+5), days)), "", user)
		if recorder.Code != http.StatusNoContent {
			t.Errorf("%d days from today: status = %d, want 204", days, recorder.Code)
		}
	}
	if got := calls.Load(); got != 0 {
		t.Errorf("FlightAware was asked %d times for flights on other days, want 0", got)
	}
}

func TestFlightStatusNeedsAProviderWithLiveData(t *testing.T) {
	app := testutil.NewApp(t)
	user := testutil.CreateUser(t, app, "flyer@example.com")
	var calls atomic.Int32
	server := flightAwareToday(t, &calls)
	client := testutil.NewClient(t, app)

	// adsbdb has routes but no live status
	setFlightProvider(t, app, "adsbdb", server.URL)
	if recorder := client.Request(http.MethodGet, statusURL(createFlight(t, app, user, "ST301", 0)), "", user); recorder.Code != http.StatusNoContent {
		t.Errorf("with adsbdb: status = %d, want 204", recorder.Code)
	}

	// FlightAware switched off
	record, _ := app.FindRecordById("surmai_settings", "flight_info_provider")
	record.Set("value", fmt.Sprintf(`{"enabled":false,"provider":"flightaware","apiKey":"k","baseUrl":%q}`, server.URL))
	if err := app.Save(record); err != nil {
		t.Fatal(err)
	}
	if recorder := client.Request(http.MethodGet, statusURL(createFlight(t, app, user, "ST302", 0)), "", user); recorder.Code != http.StatusNoContent {
		t.Errorf("switched off: status = %d, want 204", recorder.Code)
	}
	if got := calls.Load(); got != 0 {
		t.Errorf("a provider was asked %d times, want 0", got)
	}
}

func TestFlightStatusOfSomebodyElsesTrip(t *testing.T) {
	app := testutil.NewApp(t)
	owner := testutil.CreateUser(t, app, "owner@example.com")
	stranger := testutil.CreateUser(t, app, "stranger@example.com")
	var calls atomic.Int32
	setFlightProvider(t, app, "flightaware", flightAwareToday(t, &calls).URL)
	flight := createFlight(t, app, owner, "ST401", 0)

	recorder := testutil.NewClient(t, app).Request(http.MethodGet, statusURL(flight), "", stranger)
	if recorder.Code != http.StatusNotFound {
		t.Errorf("status = %d, want 404", recorder.Code)
	}
	if got := calls.Load(); got != 0 {
		t.Errorf("FlightAware was asked %d times, want 0", got)
	}
}

func TestFlightStatusRequiresSigningIn(t *testing.T) {
	scenario := tests.ApiScenario{
		Name:            "anonymous flight status",
		Method:          http.MethodGet,
		URL:             "/api/surmai/transportations/abc/flight-status",
		TestAppFactory:  testutil.AppFactory(nil),
		ExpectedStatus:  http.StatusUnauthorized,
		ExpectedContent: []string{"requires valid record authorization token"},
	}
	scenario.Test(t)
}

// Two bookings of one number on one day, for the two legs it flies, each get
// their own leg's status rather than the first one kept.
func TestFlightStatusOfTwoLegsOfOneNumber(t *testing.T) {
	app := testutil.NewApp(t)
	user := testutil.CreateUser(t, app, "flyer@example.com")
	today := time.Now().UTC().Format("2006-01-02")
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = fmt.Fprintf(w, `{"flights": [
		  {"scheduled_out": "%[1]sT15:00:00Z", "gate_origin": "B5",
		   "origin": {"code_iata": "BBB", "timezone": "UTC"}, "destination": {"code_iata": "CCC", "timezone": "UTC"}},
		  {"scheduled_out": "%[1]sT10:00:00Z", "gate_origin": "10",
		   "origin": {"code_iata": "AAA", "timezone": "UTC"}, "destination": {"code_iata": "BBB", "timezone": "UTC"}}]}`, today)
	}))
	t.Cleanup(server.Close)
	setFlightProvider(t, app, "flightaware", server.URL)

	first := createFlight(t, app, user, "LG1", 0)
	second := createFlight(t, app, user, "LG1", 0)
	second.Set("departureTime", today+" 15:00:00.000Z")
	second.Set("arrivalTime", today+" 20:00:00.000Z")
	second.Set("metadata", `{"flightNumber": "LG1", "origin": {"iataCode": "BBB", "timezone": "UTC"}, "destination": {"iataCode": "CCC", "timezone": "UTC"}}`)
	if err := app.Save(second); err != nil {
		t.Fatal(err)
	}

	client := testutil.NewClient(t, app)
	for flight, gate := range map[*core.Record]string{first: `"departureGate":"10"`, second: `"departureGate":"B5"`} {
		body := testutil.Body(t, client.Request(http.MethodGet, statusURL(flight), "", user))
		if !strings.Contains(body, gate) {
			t.Errorf("status = %s, want %s", body, gate)
		}
	}
}
