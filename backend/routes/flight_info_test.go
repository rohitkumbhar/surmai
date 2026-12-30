package routes_test

import (
	"backend/testutil"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"

	"ganigeorgiev.com/pocketbase/pocketbase/tests"
)

// setFlightProvider points the stored flight provider config at a test server.
func setFlightProvider(t testing.TB, app *tests.TestApp, provider, baseURL string) {
	t.Helper()

	record, err := app.FindRecordById("surmai_settings", "flight_info_provider")
	if err != nil {
		t.Fatal(err)
	}
	value, err := json.Marshal(map[string]any{
		"enabled":  true,
		"provider": provider,
		"apiKey":   "test-key",
		"baseUrl":  baseURL,
	})
	if err != nil {
		t.Fatal(err)
	}
	record.Set("value", string(value))
	if err := app.Save(record); err != nil {
		t.Fatal(err)
	}
}

const adsbdbRoute = `{"response":{"flightroute":{
  "airline":{"name":"American Airlines"},
  "origin":{"iata_code":"JFK","name":"JFK","country_iso_name":"US","latitude":40.6398,"longitude":-73.7789},
  "destination":{"iata_code":"LHR","name":"LHR","country_iso_name":"GB","latitude":51.4706,"longitude":-0.4619}
}}}`

func TestFlightRouteLookup(t *testing.T) {
	app := testutil.NewApp(t)
	user := testutil.CreateUser(t, app, "user@example.com")

	var calls atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		_, _ = w.Write([]byte(adsbdbRoute))
	}))
	defer server.Close()
	setFlightProvider(t, app, "adsbdb", server.URL)

	client := testutil.NewClient(t, app)
	recorder := client.Request(http.MethodGet, "/api/surmai/flight-route/AA100", "", user)

	if recorder.Code != http.StatusOK {
		t.Fatalf("status = %d, body %s", recorder.Code, testutil.Body(t, recorder))
	}
	body := testutil.Body(t, recorder)
	for _, want := range []string{`"iataCode":"JFK"`, `"iataCode":"LHR"`, "American Airlines"} {
		if !strings.Contains(body, want) {
			t.Errorf("response is missing %q: %s", want, body)
		}
	}

	// a second lookup for the same flight is served from the cache
	client.Request(http.MethodGet, "/api/surmai/flight-route/AA100", "", user)
	if got := calls.Load(); got != 1 {
		t.Errorf("the provider was called %d times, want 1 (the second lookup should be cached)", got)
	}
}

func TestFlightRouteLookupWhenTheFlightIsUnknown(t *testing.T) {
	app := testutil.NewApp(t)
	user := testutil.CreateUser(t, app, "user@example.com")

	var calls atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		w.WriteHeader(http.StatusNotFound)
	}))
	defer server.Close()
	setFlightProvider(t, app, "adsbdb", server.URL)

	client := testutil.NewClient(t, app)
	recorder := client.Request(http.MethodGet, "/api/surmai/flight-route/ZZ999", "", user)
	if recorder.Code != http.StatusNotFound {
		t.Errorf("status = %d, want 404", recorder.Code)
	}

	// a failed lookup is cached too, so the provider is not asked again
	recorder = client.Request(http.MethodGet, "/api/surmai/flight-route/ZZ999", "", user)
	if recorder.Code != http.StatusNotFound {
		t.Errorf("status = %d on the cached lookup, want 404", recorder.Code)
	}
	if got := calls.Load(); got != 1 {
		t.Errorf("the provider was called %d times, want 1", got)
	}
}

func TestFlightRouteLookupWithAnUnknownProvider(t *testing.T) {
	app := testutil.NewApp(t)
	user := testutil.CreateUser(t, app, "user@example.com")
	setFlightProvider(t, app, "not-a-provider", "")

	client := testutil.NewClient(t, app)
	recorder := client.Request(http.MethodGet, "/api/surmai/flight-route/AA100", "", user)
	if recorder.Code == http.StatusOK {
		t.Errorf("status = %d, want an error for an unconfigured provider", recorder.Code)
	}
}

func TestFlightRouteLookupRequiresSigningIn(t *testing.T) {
	scenario := tests.ApiScenario{
		Name:            "anonymous flight lookup",
		Method:          http.MethodGet,
		URL:             "/api/surmai/flight-route/AA100",
		TestAppFactory:  testutil.AppFactory(nil),
		ExpectedStatus:  http.StatusUnauthorized,
		ExpectedContent: []string{"requires valid record authorization token"},
	}
	scenario.Test(t)
}

func TestFlightRouteLookupFindsTheAirline(t *testing.T) {
	// A flight flown by a regional partner, as FlightAware gives it
	flightAware := func(ident, operator string) string {
		return `{"num_pages": 1, "flights": [{"ident": "` + ident + `", "operator": "QXE", "operator_iata": "` + operator + `",
		  "origin": {"code_iata": "SEA", "name": "Seattle-Tacoma Intl", "timezone": "America/Los_Angeles"},
		  "destination": {"code_iata": "PDX", "name": "Portland Intl", "timezone": "America/Los_Angeles"}}]}`
	}
	cases := []struct {
		name, provider, flightNumber, answer, want string
	}{
		{"by the code the provider gives", "adsbdb", "AAL100", strings.Replace(adsbdbRoute, `{"name":"American Airlines"}`, `{"name": "American Airlines", "iata": "AA"}`, 1), `"name":"American Airlines","code":"AA"`},
		{"by the flight number", "adsbdb", "IB788", strings.Replace(adsbdbRoute, `{"name":"American Airlines"}`, `{"name": "IBE"}`, 1), `"name":"Iberia Airlines","code":"IB"`},
		{"by the flight number before the operator", "flightaware", "AS2101", flightAware("ASA2101", "QX"), `"name":"Alaska Airlines","code":"AS"`},
		{"by the operator without an IATA flight number", "flightaware", "ASA2101", flightAware("ASA2101", "QX"), `"name":"Horizon Air","code":"QX"`},
		{"that has the code today", "adsbdb", "AZ610", strings.Replace(adsbdbRoute, `{"name":"American Airlines"}`, `{"name": "ITY"}`, 1), `"name":"ITA Airways","code":"AZ"}`},
		{"not at all", "adsbdb", "ZZ1", strings.Replace(adsbdbRoute, `{"name":"American Airlines"}`, `{"name": "Unknown Air"}`, 1), `"name":"Unknown Air","code":""`},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			app := testutil.NewApp(t)
			user := testutil.CreateUser(t, app, "user@example.com")
			names := map[string]string{"AA": "American Airlines", "IB": "Iberia Airlines", "AS": "Alaska Airlines", "QX": "Horizon Air"}
			for code, name := range names {
				testutil.CreateRecord(t, app, "airlines", map[string]any{"name": name, "code": code})
			}
			testutil.CreateRecord(t, app, "airlines", map[string]any{"name": "Alitalia", "code": "AZ", "until": "2021-10-15"})
			testutil.CreateRecord(t, app, "airlines", map[string]any{"name": "ITA Airways", "code": "AZ"})
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				_, _ = w.Write([]byte(c.answer))
			}))
			defer server.Close()
			setFlightProvider(t, app, c.provider, server.URL)

			body := testutil.Body(t, testutil.NewClient(t, app).Request(http.MethodGet, "/api/surmai/flight-route/"+c.flightNumber, "", user))
			if !strings.Contains(body, c.want) {
				t.Errorf("response is missing %s: %s", c.want, body)
			}
		})
	}
}
