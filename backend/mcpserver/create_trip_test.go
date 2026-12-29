package mcpserver_test

import (
	"backend/datasets"
	"backend/mcpserver"
	"backend/testutil"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

func newPlanningServer(t *testing.T) *testServer {
	s := newWritingServer(t)
	place := func(name, state, country string) datasets.Place {
		codes := map[string]string{"Illinois": "IL", "Ohio": "OH", "Texas": "TX", "United States": "US", "United Kingdom": "GB"}
		return datasets.Place{Name: name, StateName: state, CountryName: country, StateCode: codes[state], CountryCode: codes[country], Latitude: "35.0", Longitude: "135.7", TimeZone: "Asia/Tokyo"}
	}
	// the best known first, as in the bundled list
	testutil.LoadPlaces(t, s.app, []datasets.Place{
		place("Kyoto", "Kyoto", "Japan"), place("Paris", "Île-de-France", "France"), place("Paris", "Texas", "United States"),
		place("Springfield", "Illinois", "United States"), place("Springfield", "Ohio", "United States"), place("Kyotanabe", "Kyoto", "Japan"),
		place("London", "Westminster", "United Kingdom"), place("London", "Ohio", "United States"),
	})
	return s
}

func (s *testServer) tripCount() int64 {
	s.t.Helper()
	count, err := s.app.CountRecords("trips")
	if err != nil {
		s.t.Fatal(err)
	}
	return count
}

func TestCreateTrip(t *testing.T) {
	s := newPlanningServer(t)
	args := map[string]any{
		"name": " Temples and  noodles ", "startDate": "2097-04-10", "endDate": "2097-04-20", "destinations": []string{"kyoto", "Paris, france"},
		"description": "In spring", "budgetAmount": 3000, "budgetCurrency": "eur",
	}

	var out mcpserver.CreateTripOutput
	s.ok(tokens["owner"], "create_trip", args, &out)
	want := mcpserver.TripSummary{
		Id: out.Trip.Id, Name: "Temples and noodles", StartDate: "2097-04-10", EndDate: "2097-04-20", Status: "upcoming",
		Destinations: []string{"Kyoto, Japan", "Paris, France"}, Role: "owner", CanEdit: true,
	}
	if out.Trip.Id == "" || !reflect.DeepEqual(out.Trip, want) || len(out.Warnings) != 0 {
		t.Fatalf("unexpected trip %s", pretty(out))
	}

	// saved as the web app saves it, with the dates older apps read
	record, err := s.app.FindRecordById("trips", out.Trip.Id)
	if err != nil {
		t.Fatal(err)
	}
	for field, value := range map[string]string{
		"ownerId": ownerId, "description": "In spring", "daysSource": "picked",
		"startDay": "2097-04-10 00:00:00.000Z", "endDay": "2097-04-20 00:00:00.000Z",
		"startDate": "2097-04-09 22:00:00.000Z", "endDate": "2097-04-20 21:59:59.999Z", // whole days in Paris, their zone
	} {
		if got := record.GetString(field); got != value {
			t.Errorf("%s is %q, want %q", field, got, value)
		}
	}
	if places := record.GetString("destinations"); !strings.Contains(places, `"timezone":"Asia/Tokyo"`) || !strings.Contains(places, `"stateName":"Île-de-France"`) {
		t.Errorf("unexpected destinations %s", places)
	}
	if budget := record.GetString("budget"); budget != `{"currency":"EUR","value":3000}` {
		t.Errorf("unexpected budget %s", budget)
	}

	s.expectToolError(tokens["owner"], "create_trip", args, "already has a trip with this name and these dates, with the id "+out.Trip.Id)
	s.expectToolError(tokens["collaborator"], "get_trip", map[string]any{"tripId": out.Trip.Id}, "trip not found")
}

func TestCreateTripFindsPlacesByRegion(t *testing.T) {
	s := newPlanningServer(t)
	for text, state := range map[string]string{
		"London, UK": "Westminster", "london, united kingdom": "Westminster", "London, USA": "Ohio",
		"Springfield, IL": "Illinois", "Springfield, Ohio, US": "Ohio", "Paris, Ile-de-France": "Île-de-France",
	} {
		var out mcpserver.CreateTripOutput
		s.ok(tokens["owner"], "create_trip", map[string]any{"name": text, "startDate": "2097-04-10", "endDate": "2097-04-20", "destinations": []string{text}}, &out)
		record, err := s.app.FindRecordById("trips", out.Trip.Id)
		if err != nil || !strings.Contains(record.GetString("destinations"), `"stateName":"`+state+`"`) {
			t.Errorf("%q should be in %s, got %v %v", text, state, record.GetString("destinations"), err)
		}
	}
}

// A client that cannot show a form gets the questions for the assistant to ask.
func TestCreateTripWithoutForms(t *testing.T) {
	s := newPlanningServer(t)
	before := s.tripCount()
	trip := func(changes map[string]any) map[string]any {
		args := map[string]any{"name": "New", "startDate": "2097-04-10", "endDate": "2097-04-20", "destinations": []string{"Kyoto"}}
		for k, v := range changes {
			args[k] = v
		}
		return args
	}

	for _, c := range []struct {
		contains string
		args     map[string]any
	}{
		{"What do you want to call the trip?", trip(map[string]any{"name": " "})},
		{"at most 100 characters", trip(map[string]any{"name": strings.Repeat("é", 101)})},
		{"What is the last day of the trip?", trip(map[string]any{"endDate": ""})},
		{`could not read the date "next week"`, trip(map[string]any{"startDate": "next week"})},
		{"would end on April 9, 2097, before it starts on April 10, 2097", trip(map[string]any{"endDate": "2097-04-09"})},
		{"in the past", trip(map[string]any{"startDate": "2007-04-10", "endDate": "2007-04-20"})},
		{"Where does the trip go?", trip(map[string]any{"destinations": []string{" "}})},
		{"Paris, Île-de-France, France; Paris, Texas, United States?", trip(map[string]any{"destinations": []string{"Paris"}})},
		{"Paris, Île-de-France, France; Paris, Texas, United States?", trip(map[string]any{"destinations": []string{"Paris, Italy"}})},
		{"Illinois, United States; Springfield, Ohio", trip(map[string]any{"destinations": []string{"Springfield, United States"}, "confirmed": true})},
		{`does not know the place "Kyotto"`, trip(map[string]any{"destinations": []string{"Kyotto"}})},
		{"at most 20 destinations", trip(map[string]any{"destinations": make([]string, 21)})},
		{"budget: amount must be", trip(map[string]any{"budgetAmount": -1, "budgetCurrency": "EUR"})},
	} {
		s.expectToolError(tokens["owner"], "create_trip", c.args, c.contains)
	}
	// all questions at once
	result := s.call(tokens["owner"], "create_trip", map[string]any{})
	if !result.isError || strings.Count(result.text, "\n- ") != 4 || !strings.Contains(result.text, "Ask the user") {
		t.Fatalf("unexpected answer %s", result.text)
	}
	if after := s.tripCount(); after != before {
		t.Fatalf("no trip should have been created, went from %d to %d", before, after)
	}

	// what the user stands by is kept
	var out mcpserver.CreateTripOutput
	s.ok(tokens["owner"], "create_trip", map[string]any{
		"name": "Back then", "startDate": "2007-04-10", "endDate": "2007-04-10", "destinations": []string{"Grandma's farm"}, "confirmed": true,
	}, &out)
	if out.Trip.Status != "past" || !reflect.DeepEqual(out.Trip.Destinations, []string{"Grandma's farm"}) ||
		len(out.Warnings) != 1 || !strings.Contains(out.Warnings[0], `does not know where "Grandma's farm" is`) {
		t.Fatalf("unexpected trip %s", pretty(out))
	}

	// what is planned there has no time zone, which is said as well
	var planned mcpserver.AddActivityOutput
	s.ok(tokens["owner"], "add_activity", map[string]any{"tripId": out.Trip.Id, "name": "Feed the hens", "start": "2007-04-10T10:00"}, &planned)
	if len(planned.Warnings) != 1 || !strings.Contains(planned.Warnings[0], "no time zone") {
		t.Fatalf("unexpected activity %s", pretty(planned))
	}
}

// Without the list of places no destination would be on the map, so nothing is
// created, whatever the assistant or the user confirms.
func TestCreateTripNeedsThePlaces(t *testing.T) {
	s := newWritingServer(t)
	before := s.tripCount()
	args := map[string]any{"name": "Spring", "startDate": "2097-04-10", "endDate": "2097-04-20", "destinations": []string{"Kyoto"}, "confirmed": true}
	s.expectToolError(tokens["owner"], "create_trip", args, "administrator has to load the places")
	if result, _ := s.createWithForms(args); !result.IsError || !strings.Contains(pretty(result), "administrator has to load the places") {
		t.Fatalf("unexpected result %s", pretty(result))
	}
	if after := s.tripCount(); after != before {
		t.Fatalf("no trip should have been created, went from %d to %d", before, after)
	}
}

// connect opens a session with the official client. fill answers its forms.
func (s *testServer) connect(token string, options *mcp.ClientOptions) *mcp.ClientSession {
	s.t.Helper()
	server := httptest.NewServer(s.client.Handler())
	s.t.Cleanup(server.Close)
	session, err := mcp.NewClient(&mcp.Implementation{Name: "test-client", Version: "1.0"}, options).Connect(context.Background(),
		&mcp.StreamableClientTransport{Endpoint: server.URL + mcpserver.Path, HTTPClient: &http.Client{Transport: bearer{token: token}}}, nil)
	if err != nil {
		s.t.Fatalf("could not connect: %v", err)
	}
	s.t.Cleanup(func() { _ = session.Close() })
	return session
}

type shownForm struct {
	Message string
	Schema  struct {
		Properties map[string]struct {
			Default string
			Enum    []string
		}
		Required []string
	}
}

func (s *testServer) createWithForms(args map[string]any, answers ...*mcp.ElicitResult) (*mcp.CallToolResult, []shownForm) {
	s.t.Helper()
	return s.callWithForms("create_trip", args, answers...)
}

// callWithForms calls a tool as the owner, giving the answers to the forms in
// turn, and returns the result with the forms that were shown.
func (s *testServer) callWithForms(tool string, args map[string]any, answers ...*mcp.ElicitResult) (*mcp.CallToolResult, []shownForm) {
	s.t.Helper()
	forms := []shownForm{}
	session := s.connect(tokens["owner"], &mcp.ClientOptions{
		ElicitationHandler: func(_ context.Context, request *mcp.ElicitRequest) (*mcp.ElicitResult, error) {
			form := shownForm{Message: request.Params.Message}
			schema, _ := json.Marshal(request.Params.RequestedSchema)
			if err := json.Unmarshal(schema, &form.Schema); err != nil {
				s.t.Errorf("could not read the form %s: %v", schema, err)
			}
			forms = append(forms, form)
			if len(forms) > len(answers) {
				s.t.Errorf("an unexpected form: %s %s", request.Params.Message, schema)
				return &mcp.ElicitResult{Action: "cancel"}, nil
			}
			return answers[len(forms)-1], nil
		},
	})
	result, err := session.CallTool(context.Background(), &mcp.CallToolParams{Name: tool, Arguments: args})
	if err != nil {
		s.t.Fatalf("%s failed: %v", tool, err)
	}
	if len(forms) != len(answers) {
		s.t.Fatalf("expected %d forms, got %s", len(answers), pretty(forms))
	}
	return result, forms
}

func accept(content map[string]any) *mcp.ElicitResult {
	return &mcp.ElicitResult{Action: "accept", Content: content}
}

func TestCreateTripAsksTheUser(t *testing.T) {
	s := newPlanningServer(t)
	before := s.tripCount()

	result, forms := s.createWithForms(
		// the assistant cannot confirm for a user who can be asked
		map[string]any{"startDate": "2007-04-10", "endDate": "2007-04-20", "destinations": []string{"kyoto", "Paris"}, "budgetAmount": 500, "budgetCurrency": "EUR", "confirmed": true},
		// a mistake in the answer is asked about again
		accept(map[string]any{"name": "Spring", "startDate": "2097-04-10", "endDate": "2097-04-01", "destination1": "Kyoto, Kyoto, Japan", "destination2": "Paris, Texas, United States"}),
		accept(map[string]any{"name": "Spring", "startDate": "2097-04-10", "endDate": "2097-04-20", "destination1": "Kyoto, Kyoto, Japan", "destination2": "Paris, Texas, United States"}),
	)
	if result.IsError {
		t.Fatalf("create_trip failed: %s", pretty(result))
	}

	first := forms[0]
	for _, part := range []string{"Creating your trip\n- What do you want to call the trip?", "in the past", `Which "Paris"`} {
		if !strings.Contains(first.Message, part) {
			t.Errorf("%q should ask %q", first.Message, part)
		}
	}
	fields := first.Schema.Properties
	if fields["startDate"].Default != "2007-04-10" || fields["destination1"].Default != "Kyoto, Kyoto, Japan" ||
		!reflect.DeepEqual(fields["destination2"].Enum, []string{"Paris, Île-de-France, France", "Paris, Texas, United States"}) ||
		strings.Join(first.Schema.Required, ",") != "name,startDate,endDate,destination2" {
		t.Errorf("unexpected form %s", pretty(first))
	}
	second := forms[1]
	if !strings.Contains(second.Message, "before it starts") || strings.Contains(second.Message, "Paris") || !strings.HasPrefix(second.Message, `Creating your trip "Spring"`) ||
		second.Schema.Properties["name"].Default != "Spring" || second.Schema.Properties["destination2"].Default != "Paris, Texas, United States" {
		t.Errorf("the second form should keep the answers and ask about the dates only, got %s", pretty(second))
	}

	if after := s.tripCount(); after != before+1 {
		t.Fatalf("one trip should have been created, went from %d to %d", before, after)
	}
	record, err := s.app.FindFirstRecordByData("trips", "name", "Spring")
	if err != nil || record.GetString("ownerId") != ownerId || !strings.Contains(record.GetString("destinations"), "Texas") ||
		!strings.Contains(record.GetString("budget"), "500") || record.GetString("endDay") != "2097-04-20 00:00:00.000Z" {
		t.Fatalf("unexpected trip %v %v", record, err)
	}
}

func TestCreateTripKeepsWhatTheUserStandsBy(t *testing.T) {
	s := newPlanningServer(t)

	form := map[string]any{"name": "Back then", "startDate": "2007-04-10", "endDate": "2007-04-20", "destination1": "Grandma's farm", "destination2": ""}
	result, forms := s.createWithForms(map[string]any{
		"name": "Back then", "startDate": "2007-04-10", "endDate": "2007-04-20", "destinations": []string{"Grandma's farm", "Kyoto"},
	}, accept(form))
	if result.IsError || !strings.Contains(forms[0].Message, "does not know the place") {
		t.Fatalf("unexpected result %s after %s", pretty(result), pretty(forms))
	}
	record, err := s.app.FindFirstRecordByData("trips", "name", "Back then")
	if err != nil || !strings.Contains(record.GetString("destinations"), "Grandma's farm") || strings.Contains(record.GetString("destinations"), "Kyoto") {
		t.Fatalf("unexpected trip %v %v", record, err)
	}
}

func TestCreateTripStopsWhenTheUserDoes(t *testing.T) {
	s := newPlanningServer(t)
	before := s.tripCount()
	for _, action := range []string{"decline", "cancel"} {
		result, _ := s.createWithForms(map[string]any{"name": "Spring"}, &mcp.ElicitResult{Action: action})
		if !result.IsError || !strings.Contains(result.Content[0].(*mcp.TextContent).Text, "no trip was created") {
			t.Errorf("%s: unexpected result %s", action, pretty(result))
		}
	}
	if after := s.tripCount(); after != before {
		t.Fatalf("no trip should have been created, went from %d to %d", before, after)
	}
}

// Nothing is asked when everything is clear, nor of a client that cannot show a form.
func TestCreateTripOnlyAsksWhenItHelps(t *testing.T) {
	s := newPlanningServer(t)
	result, _ := s.createWithForms(map[string]any{"name": "Clear", "startDate": "2097-04-10", "endDate": "2097-04-20", "destinations": []string{"Kyoto, Japan"}})
	if result.IsError {
		t.Fatalf("create_trip failed: %s", pretty(result))
	}

	for name, options := range map[string]*mcp.ClientOptions{
		"no elicitation": nil,
		"web pages only": {Capabilities: &mcp.ClientCapabilities{Elicitation: &mcp.ElicitationCapabilities{URL: &mcp.URLElicitationCapabilities{}}}},
	} {
		result, err := s.connect(tokens["owner"], options).CallTool(context.Background(), &mcp.CallToolParams{Name: "create_trip", Arguments: map[string]any{"name": "Spring"}})
		if err != nil || !result.IsError || !strings.Contains(result.Content[0].(*mcp.TextContent).Text, "Ask the user") {
			t.Errorf("%s: unexpected result %s %v", name, pretty(result), err)
		}
	}
}
