package routes_test

import (
	"backend/testutil"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tests"
)

type airTrailFixture struct {
	t                *testing.T
	app              *tests.TestApp
	client           *testutil.Client
	fake             *testutil.FakeAirTrail
	owner, stranger  *core.Record
	traveller        *core.Record // on the trip, and may only read it
	trip, flight     *core.Record
	berlin, luxembrg *core.Record
}

func newAirTrailFixture(t *testing.T) *airTrailFixture {
	app := testutil.NewApp(t)
	f := &airTrailFixture{t: t, app: app, client: testutil.NewClient(t, app), fake: testutil.NewFakeAirTrail(t)}
	f.owner = testutil.CreateUser(t, app, "ana@example.com")
	f.stranger = testutil.CreateUser(t, app, "stranger@example.com")
	profile := testutil.CreateRecord(t, app, "traveller_profiles", map[string]any{
		"email": "ben@example.com", "legalName": "Ben Traveller", "ownerId": f.owner.Id,
	})
	f.traveller = testutil.CreateUser(t, app, "ben@example.com")
	f.trip = testutil.CreateTrip(t, app, f.owner, map[string]any{"travellers": []string{profile.Id}})
	f.berlin = testutil.CreateRecord(t, app, "airports", map[string]any{"name": "Berlin Brandenburg", "iataCode": "BER"})
	f.luxembrg = testutil.CreateRecord(t, app, "airports", map[string]any{"name": "Luxembourg", "iataCode": "LUX"})
	f.flight = testutil.CreateRecord(t, app, "transportations", map[string]any{
		"trip": f.trip.Id, "type": "flight", "origin": "BER", "destination": "LUX",
		// The clock at each airport, kept as if it were UTC
		"departureTime": "2026-08-06 21:05:00.000Z", "arrivalTime": "2026-08-06 22:35:00.000Z",
		"metadata": map[string]any{
			"flightNumber": "lg 9474", "seats": "17f",
			"origin":   map[string]any{"iataCode": "BER", "name": "Berlin Brandenburg"},
			"provider": map[string]any{"code": "LG", "name": "Luxair"},
		},
	})
	writeSetting(t, app, "airtrail", map[string]any{"url": f.fake.URL})
	return f
}

func (f *airTrailFixture) send(method, path string, body any, as *core.Record) map[string]any {
	f.t.Helper()
	content := ""
	if body != nil {
		encoded, _ := json.Marshal(body)
		content = string(encoded)
	}
	recorder := f.client.Request(method, path, content, as)
	if recorder.Code != http.StatusOK {
		f.t.Fatalf("%s %s: %d %s", method, path, recorder.Code, recorder.Body)
	}
	answer := map[string]any{}
	if err := json.Unmarshal(recorder.Body.Bytes(), &answer); err != nil {
		f.t.Fatal(err)
	}
	return answer
}

func (f *airTrailFixture) connect(key string) map[string]any {
	return f.connectAs(key, f.owner)
}

func (f *airTrailFixture) connectAs(key string, as *core.Record) map[string]any {
	return f.send(http.MethodPost, "/api/surmai/airtrail/account", map[string]string{"apiKey": key}, as)
}

func (f *airTrailFixture) links(as *core.Record) map[string]any {
	links, _ := f.send(http.MethodGet, "/api/surmai/trip/"+f.trip.Id+"/airtrail/links", nil, as)["links"].(map[string]any)
	return links
}

func TestConnectingAnAirTrailAccount(t *testing.T) {
	f := newAirTrailFixture(t)
	if status := f.send(http.MethodGet, "/api/surmai/airtrail", nil, f.owner); status["enabled"] != true || status["connected"] != false {
		t.Fatalf("before: %v", status)
	}
	if answer := f.connect("wrong-key"); answer["state"] != "key" {
		t.Errorf("a wrong key: %v", answer)
	}
	answer := f.connect(" " + testutil.AirTrailKey + " ")
	if answer["state"] != "ok" || answer["connected"] != true || answer["name"] != "Nikolaus" {
		t.Fatalf("connect: %v", answer)
	}
	recorder := f.client.Request(http.MethodGet, "/api/surmai/airtrail", "", f.owner)
	if strings.Contains(recorder.Body.String(), testutil.AirTrailKey) {
		t.Error("the key was sent back")
	}
	if status := f.send(http.MethodGet, "/api/surmai/airtrail", nil, f.stranger); status["connected"] != false {
		t.Errorf("someone else is connected too: %v", status)
	}
	// The collection is not open to anyone
	if recorder := f.client.Request(http.MethodGet, "/api/collections/airtrail_accounts/records", "", f.owner); strings.Contains(recorder.Body.String(), testutil.AirTrailKey) {
		t.Error("the key can be read through the collection")
	}

	// A key for another server does not count
	writeSetting(t, f.app, "airtrail", map[string]any{"url": "https://other.example.com"})
	if status := f.send(http.MethodGet, "/api/surmai/airtrail", nil, f.owner); status["connected"] != false {
		t.Errorf("connected on another server: %v", status)
	}
	writeSetting(t, f.app, "airtrail", map[string]any{"url": f.fake.URL})

	if status := f.send(http.MethodDelete, "/api/surmai/airtrail/account", nil, f.owner); status["connected"] != false {
		t.Errorf("after disconnecting: %v", status)
	}
}

func TestAirTrailIsOffUntilAServerIsSet(t *testing.T) {
	f := newAirTrailFixture(t)
	writeSetting(t, f.app, "airtrail", map[string]any{"url": ""})
	if status := f.send(http.MethodGet, "/api/surmai/airtrail", nil, f.owner); status["enabled"] != false {
		t.Errorf("status: %v", status)
	}
	if answer := f.connect(testutil.AirTrailKey); answer["state"] != "off" {
		t.Errorf("connect: %v", answer)
	}
}

func TestSuggestingAirTrailFlights(t *testing.T) {
	f := newAirTrailFixture(t)
	path := "/api/surmai/trip/" + f.trip.Id + "/airtrail/flights?date=2026-08-06"
	if answer := f.send(http.MethodGet, path, nil, f.owner); answer["state"] != "not_connected" {
		t.Errorf("not connected: %v", answer)
	}
	f.connect(testutil.AirTrailKey)
	f.fake.Flights = []map[string]any{testutil.AirTrailFlight(74, "2026-08-08"), testutil.AirTrailFlight(73, "2026-08-06")}
	// As someone may have typed it in AirTrail
	f.fake.Flights[1]["flightNumber"] = " lg 9474"
	// It left and landed late; the form takes the times it was booked for
	f.fake.Flights[1]["departureScheduled"], f.fake.Flights[1]["arrivalScheduled"] = f.fake.Flights[1]["departure"], f.fake.Flights[1]["arrival"]
	f.fake.Flights[1]["departure"], f.fake.Flights[1]["arrival"] = "2026-08-06T19:50:00.000+00:00", "2026-08-06T21:20:00.000+00:00"

	answer := f.send(http.MethodGet, path, nil, f.owner)
	flights, _ := answer["flights"].([]any)
	if answer["state"] != "ok" || len(flights) != 1 {
		t.Fatalf("suggestions: %v", answer)
	}
	flight := flights[0].(map[string]any)
	want := map[string]any{
		"airtrailId": float64(73), "flightNumber": "LG9474", "originCode": "BER", "destinationCode": "LUX",
		// 19:05 UTC in Berlin and 20:35 UTC in Luxembourg, in summer
		"departureTime": "2026-08-06 21:05:00", "arrivalTime": "2026-08-06 22:35:00",
		"seat": "F17", "airlineName": "Luxair",
	}
	for key, value := range want {
		if flight[key] != value {
			t.Errorf("%s = %v, want %v", key, flight[key], value)
		}
	}
	if origin, _ := flight["origin"].(map[string]any); origin["id"] != f.berlin.Id {
		t.Errorf("origin = %v", flight["origin"])
	}

	if recorder := f.client.Request(http.MethodGet, path, "", f.stranger); recorder.Code != http.StatusForbidden && recorder.Code != http.StatusNotFound {
		t.Errorf("someone without the trip: %d", recorder.Code)
	}
}

func TestASuggestionHasTheAirlineThatHadTheCodeThatDay(t *testing.T) {
	f := newAirTrailFixture(t)
	f.connect(testutil.AirTrailKey)
	testutil.CreateRecord(t, f.app, "airlines", map[string]any{"name": "Alitalia", "code": "AZ", "until": "2021-10-15"})
	testutil.CreateRecord(t, f.app, "airlines", map[string]any{"name": "ITA Airways", "code": "AZ"})
	for day, want := range map[string]string{"2026-08-06": "ITA Airways", "2019-08-06": "Alitalia"} {
		flight := testutil.AirTrailFlight(73, day)
		flight["airline"] = map[string]any{"id": 1, "name": "As AirTrail names it", "iata": "AZ"}
		f.fake.Flights = []map[string]any{flight}
		flights := f.send(http.MethodGet, "/api/surmai/trip/"+f.trip.Id+"/airtrail/flights?date="+day, nil, f.owner)["flights"].([]any)
		provider, _ := flights[0].(map[string]any)["provider"].(map[string]any)
		if provider["name"] != want || provider["code"] != "AZ" {
			t.Errorf("on %s: %v, want %s", day, provider, want)
		}
	}
}

func TestAddingAFlightToAirTrail(t *testing.T) {
	f := newAirTrailFixture(t)
	path := "/api/surmai/trip/" + f.trip.Id + "/airtrail/flights"
	body := map[string]string{"transportationId": f.flight.Id}
	if answer := f.send(http.MethodPost, path, body, f.owner); answer["state"] != "not_connected" {
		t.Errorf("not connected: %v", answer)
	}
	f.connect(testutil.AirTrailKey)

	answer := f.send(http.MethodPost, path, body, f.owner)
	if answer["state"] != "ok" || answer["airtrailId"] != float64(101) {
		t.Fatalf("add: %v", answer)
	}
	sent := f.fake.Added[0]
	want := map[string]any{
		"date": "2026-08-06", "fromId": float64(23335), "toId": float64(24479),
		"departure": "2026-08-06T21:05:00+02:00", "arrival": "2026-08-06T22:35:00+02:00",
		"flightNumber": "LG9474", "airlineId": float64(642),
	}
	for key, value := range want {
		if sent[key] != value {
			t.Errorf("sent %s = %v, want %v", key, sent[key], value)
		}
	}
	passenger := sent["passengers"].([]any)[0].(map[string]any)
	if passenger["userId"] != "kyvb8k3lnub5y5f" || passenger["seatNumber"] != "17F" {
		t.Errorf("passenger = %v", passenger)
	}

	// It is linked for the person, and added once
	if links := f.links(f.owner); links[f.flight.Id] != float64(101) {
		t.Errorf("links = %v", links)
	}
	if record, _ := f.app.FindRecordById("transportations", f.flight.Id); strings.Contains(record.GetString("metadata"), "airtrail") {
		t.Error("the link is kept on the shared flight")
	}
	if answer := f.send(http.MethodPost, path, body, f.owner); answer["state"] != "already" || len(f.fake.Added) != 1 {
		t.Errorf("again: %v, %d added", answer, len(f.fake.Added))
	}
	f.fake.Flights = []map[string]any{testutil.AirTrailFlight(101, "2026-08-06")}
	suggested := f.send(http.MethodGet, path+"?date=2026-08-06", nil, f.owner)["flights"].([]any)
	if suggested[0].(map[string]any)["linked"] != f.flight.Id {
		t.Errorf("the suggestion is not linked: %v", suggested)
	}

	other := testutil.CreateTrip(t, f.app, f.stranger, nil)
	if recorder := f.client.Request(http.MethodPost, "/api/surmai/trip/"+other.Id+"/airtrail/flights", `{"transportationId":"`+f.flight.Id+`"}`, f.stranger); recorder.Code != http.StatusNotFound {
		t.Errorf("a flight of another trip: %d %s", recorder.Code, recorder.Body)
	}
}

func TestAddingAFlightWithoutTheScope(t *testing.T) {
	f := newAirTrailFixture(t)
	f.connect(testutil.AirTrailKey)
	f.fake.Forbid = true
	answer := f.send(http.MethodPost, "/api/surmai/trip/"+f.trip.Id+"/airtrail/flights", map[string]string{"transportationId": f.flight.Id}, f.owner)
	if answer["state"] != "scope" {
		t.Errorf("answer: %v", answer)
	}
	if links := f.links(f.owner); len(links) != 0 {
		t.Errorf("a flight that was not added is linked: %v", links)
	}
}

func TestEachPersonLinksTheirOwnFlight(t *testing.T) {
	f := newAirTrailFixture(t)
	path := "/api/surmai/trip/" + f.trip.Id + "/airtrail/flights"
	body := map[string]string{"transportationId": f.flight.Id}
	f.connect(testutil.AirTrailKey)
	f.connectAs(testutil.AirTrailKey, f.traveller)

	if answer := f.send(http.MethodPost, path, body, f.owner); answer["state"] != "ok" {
		t.Fatalf("the owner: %v", answer)
	}
	if links := f.links(f.traveller); len(links) != 0 {
		t.Errorf("the traveller sees the owner's link: %v", links)
	}
	// Someone who may only read the trip still logs the flight they took
	if answer := f.send(http.MethodPost, path, body, f.traveller); answer["state"] != "ok" || answer["airtrailId"] != float64(102) {
		t.Fatalf("the traveller: %v", answer)
	}
	if links := f.links(f.traveller); links[f.flight.Id] != float64(102) {
		t.Errorf("the traveller's links = %v", links)
	}
	if links := f.links(f.owner); links[f.flight.Id] != float64(101) {
		t.Errorf("the owner's links = %v", links)
	}
	if recorder := f.client.Request(http.MethodPost, path, `{"transportationId":"`+f.flight.Id+`"}`, f.stranger); recorder.Code != http.StatusForbidden && recorder.Code != http.StatusNotFound {
		t.Errorf("someone without the trip: %d", recorder.Code)
	}
}

func TestAFlightIsAddedOnceWhenAskedTwiceAtOnce(t *testing.T) {
	f := newAirTrailFixture(t)
	f.connect(testutil.AirTrailKey)
	path := "/api/surmai/trip/" + f.trip.Id + "/airtrail/flights"
	body := `{"transportationId":"` + f.flight.Id + `"}`
	var wait sync.WaitGroup
	for range 2 {
		wait.Go(func() {
			if recorder := f.client.Request(http.MethodPost, path, body, f.owner); recorder.Code != http.StatusOK {
				t.Errorf("add: %d %s", recorder.Code, recorder.Body)
			}
		})
	}
	wait.Wait()
	if len(f.fake.Added) != 1 {
		t.Errorf("added %d times", len(f.fake.Added))
	}
}

func TestLinkingAFlightFilledInFromAirTrail(t *testing.T) {
	f := newAirTrailFixture(t)
	f.connect(testutil.AirTrailKey)
	path := "/api/surmai/trip/" + f.trip.Id + "/airtrail/links"
	if answer := f.send(http.MethodPost, path, map[string]any{"transportationId": f.flight.Id, "airtrailId": 73}, f.owner); answer["state"] != "ok" {
		t.Fatalf("link: %v", answer)
	}
	if links := f.links(f.owner); links[f.flight.Id] != float64(73) {
		t.Errorf("links = %v", links)
	}
	f.fake.Flights = []map[string]any{testutil.AirTrailFlight(73, "2026-08-06")}
	suggested := f.send(http.MethodGet, "/api/surmai/trip/"+f.trip.Id+"/airtrail/flights?date=2026-08-06", nil, f.owner)["flights"].([]any)
	if suggested[0].(map[string]any)["linked"] != f.flight.Id {
		t.Errorf("the suggestion is not linked: %v", suggested)
	}
	// The flight is not added again
	if answer := f.send(http.MethodPost, "/api/surmai/trip/"+f.trip.Id+"/airtrail/flights", map[string]string{"transportationId": f.flight.Id}, f.owner); answer["state"] != "already" || len(f.fake.Added) != 0 {
		t.Errorf("add after linking: %v", answer)
	}
	if recorder := f.client.Request(http.MethodPost, path, `{"transportationId":"`+f.flight.Id+`","airtrailId":0}`, f.owner); recorder.Code != http.StatusBadRequest {
		t.Errorf("no id: %d", recorder.Code)
	}
}

func TestCheckingTheAirTrailServer(t *testing.T) {
	f := newAirTrailFixture(t)
	path := "/api/surmai/settings/airtrail/check"
	admin := testutil.Superuser(t, f.app)
	answer := f.send(http.MethodPost, path, map[string]string{"url": f.fake.URL}, admin)
	if answer["reachable"] != true || answer["version"] != "3.9.0" {
		t.Errorf("check: %v", answer)
	}
	if answer := f.send(http.MethodPost, path, map[string]string{"url": "https://flights.example.com", "internalUrl": "http://127.0.0.1:1"}, admin); answer["reachable"] != false {
		t.Errorf("no AirTrail there: %v", answer)
	}
	if recorder := f.client.Request(http.MethodPost, path, `{"url":"`+f.fake.URL+`"}`, f.owner); recorder.Code == http.StatusOK {
		t.Errorf("someone who is not an administrator: %d", recorder.Code)
	}
}

func TestLinksGoWithTheAccountTheyWereMadeWith(t *testing.T) {
	f := newAirTrailFixture(t)
	path := "/api/surmai/trip/" + f.trip.Id + "/airtrail/flights"
	body := map[string]string{"transportationId": f.flight.Id}
	f.connect(testutil.AirTrailKey)
	f.send(http.MethodPost, path, body, f.owner)

	// A new key for the same account, after the old one was revoked
	f.send(http.MethodDelete, "/api/surmai/airtrail/account", nil, f.owner)
	if links := f.links(f.owner); len(links) != 0 {
		t.Errorf("links while not connected: %v", links)
	}
	f.connect(testutil.AirTrailKey)
	if links := f.links(f.owner); links[f.flight.Id] != float64(101) {
		t.Errorf("links after connecting again: %v", links)
	}
	if answer := f.send(http.MethodPost, path, body, f.owner); answer["state"] != "already" || len(f.fake.Added) != 1 {
		t.Errorf("add after connecting again: %v, %d added", answer, len(f.fake.Added))
	}

	// AirTrail at a new address: the same account, so the same log
	moved := testutil.NewFakeAirTrail(t)
	writeSetting(t, f.app, "airtrail", map[string]any{"url": moved.URL})
	f.connect(testutil.AirTrailKey)
	if links := f.links(f.owner); links[f.flight.Id] != float64(101) {
		t.Errorf("links after AirTrail moved: %v", links)
	}
	if answer := f.send(http.MethodPost, path, body, f.owner); answer["state"] != "already" || len(moved.Added) != 0 {
		t.Errorf("add after AirTrail moved: %v, %d added", answer, len(moved.Added))
	}

	// Another account is another log
	link, err := f.app.FindFirstRecordByFilter("airtrail_flights", "user = {:user}", dbx.Params{"user": f.owner.Id})
	if err != nil {
		t.Fatal(err)
	}
	link.Set("airtrailUser", "someone-else")
	if err := f.app.Save(link); err != nil {
		t.Fatal(err)
	}
	if links := f.links(f.owner); len(links) != 0 {
		t.Errorf("links of another account: %v", links)
	}
	if answer := f.send(http.MethodPost, path, body, f.owner); answer["state"] != "ok" || len(moved.Added) != 1 {
		t.Errorf("add for another account: %v", answer)
	}
}

func TestUnlinkingAFlight(t *testing.T) {
	f := newAirTrailFixture(t)
	f.connect(testutil.AirTrailKey)
	f.connectAs(testutil.AirTrailKey, f.traveller)
	link := map[string]any{"transportationId": f.flight.Id, "airtrailId": 73}
	f.send(http.MethodPost, "/api/surmai/trip/"+f.trip.Id+"/airtrail/links", link, f.owner)
	f.send(http.MethodPost, "/api/surmai/trip/"+f.trip.Id+"/airtrail/links", link, f.traveller)
	path := "/api/surmai/trip/" + f.trip.Id + "/airtrail/links/" + f.flight.Id

	if recorder := f.client.Request(http.MethodDelete, path, "", f.stranger); recorder.Code != http.StatusForbidden && recorder.Code != http.StatusNotFound {
		t.Errorf("someone without the trip: %d", recorder.Code)
	}
	other := testutil.CreateTrip(t, f.app, f.stranger, nil)
	if recorder := f.client.Request(http.MethodDelete, "/api/surmai/trip/"+other.Id+"/airtrail/links/"+f.flight.Id, "", f.stranger); recorder.Code != http.StatusNotFound {
		t.Errorf("a flight of another trip: %d", recorder.Code)
	}
	if answer := f.send(http.MethodDelete, path, nil, f.traveller); answer["state"] != "ok" {
		t.Fatalf("unlink: %v", answer)
	}
	if links := f.links(f.traveller); len(links) != 0 {
		t.Errorf("still linked: %v", links)
	}
	if links := f.links(f.owner); links[f.flight.Id] != float64(73) {
		t.Errorf("the owner's link went too: %v", links)
	}
	// It can be added once more
	if answer := f.send(http.MethodPost, "/api/surmai/trip/"+f.trip.Id+"/airtrail/flights", map[string]string{"transportationId": f.flight.Id}, f.traveller); answer["state"] != "ok" {
		t.Errorf("add after unlinking: %v", answer)
	}
}

func TestAFlightIsLinkedWhenThePageIsClosedWhileAdding(t *testing.T) {
	f := newAirTrailFixture(t)
	f.connect(testutil.AirTrailKey)
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	request := httptest.NewRequestWithContext(ctx, http.MethodPost, "/api/surmai/trip/"+f.trip.Id+"/airtrail/flights",
		strings.NewReader(`{"transportationId":"`+f.flight.Id+`"}`))
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Authorization", testutil.AuthToken(t, f.owner))
	f.client.Serve(request)
	if len(f.fake.Added) != 1 {
		t.Fatalf("added %d times", len(f.fake.Added))
	}
	if links := f.links(f.owner); links[f.flight.Id] != float64(101) {
		t.Errorf("links = %v", links)
	}
}

func (f *airTrailFixture) add(flight *core.Record) map[string]any {
	f.t.Helper()
	answer := f.send(http.MethodPost, "/api/surmai/trip/"+f.trip.Id+"/airtrail/flights", map[string]string{"transportationId": flight.Id}, f.owner)
	if answer["state"] != "ok" {
		f.t.Fatalf("add: %v", answer)
	}
	return f.fake.Added[len(f.fake.Added)-1]
}

func TestAnAirlineTypedInIsFoundByTheFlightNumber(t *testing.T) {
	f := newAirTrailFixture(t)
	f.connect(testutil.AirTrailKey)
	flight := testutil.CreateRecord(t, f.app, "transportations", map[string]any{
		"trip": f.trip.Id, "type": "flight", "origin": "BER", "destination": "LUX",
		"departureTime": "2026-08-06 07:00:00.000Z", "arrivalTime": "2026-08-06 09:00:00.000Z",
		// As the flight lookup used to keep it: a name and no code
		"metadata": map[string]any{"flightNumber": "IB 788", "provider": map[string]any{"code": "", "id": "", "name": "IBE"}},
	})
	if sent := f.add(flight); sent["airlineId"] != float64(531) {
		t.Errorf("sent airlineId = %v, want Iberia", sent["airlineId"])
	}
}
