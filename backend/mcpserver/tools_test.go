package mcpserver_test

import (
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

// The seeded trip is in Paris and the users are on Paris time, which is UTC+2 in June.

func TestListTrips(t *testing.T) {
	s := newServer(t)

	type trips struct {
		Trips []mcpserver.TripSummary `json:"trips"`
		Total int                     `json:"total"`
		Tz    string                  `json:"timezone"`
	}

	var all trips
	s.ok(tokens["owner"], "list_trips", map[string]any{}, &all)
	want := mcpserver.TripSummary{
		Id: tripId, Name: "Paris in June", StartDate: "2096-06-01", EndDate: "2096-06-05", Status: "upcoming",
		Destinations: []string{"Paris, France"}, Role: "owner", CanEdit: true,
	}
	if all.Total != 2 || !reflect.DeepEqual(all.Trips[0], want) || all.Tz != "Europe/Paris" {
		t.Fatalf("unexpected trips %s", pretty(all))
	}
	if all.Trips[1].Id != pastTripId || all.Trips[1].Status != "past" || all.Trips[1].Destinations != nil {
		t.Fatalf("unexpected past trip %s", pretty(all.Trips[1]))
	}

	for args, ids := range map[string][]string{
		`{"when":"upcoming"}`:          {tripId},
		`{"when":"past"}`:              {pastTripId},
		`{"when":"ongoing"}`:           {},
		`{"when":"ALL","limit":1}`:     {tripId},
		`{"query":"FRANCE"}`:           {tripId},
		`{"query":"rome"}`:             {pastTripId},
		`{"query":"tokyo"}`:            {},
		`{"when":"past","query":"pa"}`: {},
	} {
		var input map[string]any
		_ = json.Unmarshal([]byte(args), &input)

		var out trips
		s.ok(tokens["owner"], "list_trips", input, &out)
		got := []string{}
		for _, trip := range out.Trips {
			got = append(got, trip.Id)
		}
		if strings.Join(got, ",") != strings.Join(ids, ",") {
			t.Errorf("%s: expected %v, got %v", args, ids, got)
		}
	}

	s.expectToolError(tokens["owner"], "list_trips", map[string]any{"when": "tomorrow"}, "when must be one of")
}

func TestGetTrip(t *testing.T) {
	s := newServer(t)
	testutil.CreateRecord(t, s.app, "currency_conversions", map[string]any{"currencyCode": "EUR", "conversionRate": 0.9})

	var out struct {
		mcpserver.TripSummary
		Description     string                     `json:"description"`
		Notes           string                     `json:"notes"`
		Budget          *mcpserver.Money           `json:"budget"`
		Travellers      []string                   `json:"travellers"`
		Transportations []mcpserver.Transportation `json:"transportations"`
		Lodgings        []mcpserver.Lodging        `json:"lodgings"`
		Activities      []mcpserver.Activity       `json:"activities"`
		Expenses        mcpserver.ExpenseTotals    `json:"expenses"`
		Timezone        string                     `json:"timezone"`
	}
	result := s.ok(tokens["collaborator"], "get_trip", map[string]any{"tripId": tripId}, &out)

	if out.Name != "Paris in June" || out.Description != "A week in Paris" || out.Role != "collaborator" {
		t.Fatalf("unexpected trip %s", result.raw)
	}
	if strings.Contains(out.Notes, "<") || !strings.Contains(out.Notes, "Louvre") {
		t.Fatalf("notes should be plain text, got %q", out.Notes)
	}
	if !reflect.DeepEqual(out.Budget, &mcpserver.Money{Amount: 1000, Currency: "EUR"}) {
		t.Fatalf("unexpected budget %+v", out.Budget)
	}
	// the collaborator may not read the owner's traveller profiles, as in the app
	if len(out.Travellers) != 0 {
		t.Fatalf("unexpected travellers %v", out.Travellers)
	}
	var asOwner struct {
		Travellers []string `json:"travellers"`
	}
	s.ok(tokens["owner"], "get_trip", map[string]any{"tripId": tripId}, &asOwner)
	if !reflect.DeepEqual(asOwner.Travellers, []string{"Tia Traveller"}) {
		t.Fatalf("unexpected travellers %v", asOwner.Travellers)
	}

	wantFlight := mcpserver.Transportation{
		Id: transportId, Type: "flight", Origin: "JFK", Destination: "CDG",
		Departure: "2096-06-01T10:00+02:00", Arrival: "2096-06-01T17:30+02:00",
		Cost:    &mcpserver.Money{Amount: 300, Currency: "EUR"},
		Details: map[string]any{"provider": "Air Test", "flightNumber": "AT 123"},
	}
	if len(out.Transportations) != 1 || !reflect.DeepEqual(out.Transportations[0], wantFlight) {
		t.Fatalf("unexpected transportations %s", pretty(out.Transportations))
	}

	wantHotel := mcpserver.Lodging{
		Id: lodgingId, Type: "hotel", Name: "Hotel Paris", Address: "1 Rue de Rivoli",
		CheckIn: "2096-06-01T17:00+02:00", CheckOut: "2096-06-04T11:00+02:00", ConfirmationCode: "HP-42",
	}
	if len(out.Lodgings) != 1 || !reflect.DeepEqual(out.Lodgings[0], wantHotel) {
		t.Fatalf("unexpected lodgings %s", pretty(out.Lodgings))
	}

	if len(out.Activities) != 1 || out.Activities[0].Name != "Louvre" || out.Activities[0].Start != "2096-06-02T09:00+02:00" ||
		out.Activities[0].End != "2096-06-02T12:00+02:00" {
		t.Fatalf("unexpected activities %s", pretty(out.Activities))
	}

	// 300 EUR plus 110 USD at 0.9 EUR to the dollar
	if out.Expenses.Count != 2 || !reflect.DeepEqual(out.Expenses.Converted, &mcpserver.Money{Amount: 399, Currency: "EUR"}) ||
		!reflect.DeepEqual(out.Expenses.Remaining, &mcpserver.Money{Amount: 601, Currency: "EUR"}) {
		t.Fatalf("unexpected expense totals %s", pretty(out.Expenses))
	}

	// the text content repeats the structured output, for clients that only read text
	var fromText map[string]any
	if err := json.Unmarshal([]byte(result.text), &fromText); err != nil || fromText["id"] != tripId {
		t.Fatalf("the text content should hold the same JSON, got %q", result.text)
	}

	s.expectToolError(tokens["owner"], "get_trip", map[string]any{}, "missing properties")
}

func TestGetItinerary(t *testing.T) {
	s := newServer(t)

	var out mcpserver.ItineraryOutput
	s.ok(tokens["owner"], "get_itinerary", map[string]any{"tripId": tripId}, &out)

	type line struct{ date, time, event, title string }
	got := []line{}
	dates := []string{}
	for _, day := range out.Days {
		dates = append(dates, day.Date+" "+day.Weekday)
		for _, e := range day.Entries {
			got = append(got, line{day.Date, e.Time, e.Event, e.Title})
		}
	}

	wantDates := []string{"2096-06-01 Friday", "2096-06-02 Saturday", "2096-06-03 Sunday", "2096-06-04 Monday", "2096-06-05 Tuesday"}
	if !reflect.DeepEqual(dates, wantDates) {
		t.Fatalf("expected every day of the trip, got %v", dates)
	}

	want := []line{
		{"2096-06-01", "10:00", "departure", "Flight from JFK to CDG, arriving 17:30"},
		{"2096-06-01", "17:00", "check-in", "Check in at Hotel Paris"},
		{"2096-06-02", "", "stay", "Staying at Hotel Paris"},
		{"2096-06-02", "09:00", "activity", "Louvre, until 12:00"},
		{"2096-06-03", "", "stay", "Staying at Hotel Paris"},
		{"2096-06-04", "11:00", "check-out", "Check out of Hotel Paris"},
	}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("unexpected itinerary\n got %v\nwant %v", got, want)
	}
	if detail := out.Days[0].Entries[0].Detail; detail != "provider: Air Test; flightNumber: AT 123" {
		t.Fatalf("unexpected flight detail %q", detail)
	}
	if detail := out.Days[0].Entries[1].Detail; detail != "1 Rue de Rivoli; confirmation HP-42" {
		t.Fatalf("unexpected lodging detail %q", detail)
	}

	// one day, in another time zone
	var day mcpserver.ItineraryOutput
	s.ok(tokens["owner"], "get_itinerary", map[string]any{"tripId": tripId, "date": "2096-06-02", "timezone": "UTC"}, &day)
	if day.Timezone != "UTC" || len(day.Days) != 1 || day.Days[0].Entries[1].Time != "07:00" {
		t.Fatalf("unexpected day %s", pretty(day))
	}

	// a day outside the trip is empty rather than missing
	s.ok(tokens["owner"], "get_itinerary", map[string]any{"tripId": tripId, "date": "2097-01-01"}, &day)
	if len(day.Days) != 1 || day.Days[0].Date != "2097-01-01" || len(day.Days[0].Entries) != 0 {
		t.Fatalf("unexpected day %s", pretty(day))
	}

	s.expectToolError(tokens["owner"], "get_itinerary", map[string]any{"tripId": tripId, "date": "June 2"}, "YYYY-MM-DD")
	s.expectToolError(tokens["owner"], "get_itinerary", map[string]any{"tripId": tripId, "timezone": "Mars/Olympus"}, "unknown time zone")
}

func TestItineraryOfMultiDayJourney(t *testing.T) {
	s := newServer(t)
	testutil.CreateRecord(t, s.app, "transportations", map[string]any{
		"trip": tripId, "type": "car", "origin": "Paris", "destination": "Nice",
		"departureTime": "2096-06-02 08:00:00.000Z", "arrivalTime": "2096-06-04 16:00:00.000Z",
		"metadata": map[string]any{"rentalCompany": "Cars Inc"},
	})

	var out mcpserver.ItineraryOutput
	s.ok(tokens["owner"], "get_itinerary", map[string]any{"tripId": tripId}, &out)

	events := []string{}
	for _, day := range out.Days {
		for _, e := range day.Entries {
			if e.Kind == "transportation" && strings.HasPrefix(e.Title, "Car") {
				events = append(events, day.Date+" "+e.Event+" "+e.Time)
			}
		}
	}
	want := []string{"2096-06-02 departure 10:00", "2096-06-03 in transit ", "2096-06-04 arrival 18:00"}
	if !reflect.DeepEqual(events, want) {
		t.Fatalf("expected %v, got %v", want, events)
	}
}

func TestListExpenses(t *testing.T) {
	s := newServer(t)

	var out mcpserver.ListExpensesOutput
	s.ok(tokens["traveller"], "list_expenses", map[string]any{"tripId": tripId}, &out)

	if out.TripName != "Paris in June" || len(out.Expenses) != 2 {
		t.Fatalf("unexpected expenses %s", pretty(out))
	}
	if !reflect.DeepEqual(out.Expenses[0], mcpserver.Expense{
		Id: expenseId, Name: "Flight tickets", Cost: &mcpserver.Money{Amount: 300, Currency: "EUR"},
		OccurredOn: "2096-05-01", Category: "transportation",
	}) {
		t.Fatalf("unexpected expense %s", pretty(out.Expenses[0]))
	}

	wantByCurrency := []mcpserver.CurrencyTotal{{Currency: "EUR", Amount: 300, Count: 1}, {Currency: "USD", Amount: 110, Count: 1}}
	if !reflect.DeepEqual(out.Totals.ByCurrency, wantByCurrency) {
		t.Fatalf("unexpected totals %s", pretty(out.Totals))
	}
	wantByCategory := []mcpserver.CategoryTotal{{Category: "activities", Currency: "USD", Amount: 110}, {Category: "transportation", Currency: "EUR", Amount: 300}}
	if !reflect.DeepEqual(out.Totals.ByCategory, wantByCategory) {
		t.Fatalf("unexpected category totals %s", pretty(out.Totals))
	}
	// without an exchange rate for EUR, nothing is converted
	if out.Totals.Converted != nil || out.Totals.Remaining != nil {
		t.Fatalf("totals should not be converted without rates, got %s", pretty(out.Totals))
	}

	var filtered mcpserver.ListExpensesOutput
	s.ok(tokens["owner"], "list_expenses", map[string]any{"tripId": tripId, "category": "Activities"}, &filtered)
	if len(filtered.Expenses) != 1 || filtered.Expenses[0].Id != expense2Id || filtered.Totals.Count != 1 {
		t.Fatalf("unexpected filtered expenses %s", pretty(filtered))
	}

	// a trip without a budget is totalled in the user's currency, then USD
	var none mcpserver.ListExpensesOutput
	s.ok(tokens["owner"], "list_expenses", map[string]any{"tripId": pastTripId}, &none)
	if len(none.Expenses) != 0 || none.Totals.Count != 0 || none.Totals.Converted != nil || len(none.Totals.ByCurrency) != 0 {
		t.Fatalf("unexpected empty totals %s", pretty(none))
	}
}

func TestAddExpense(t *testing.T) {
	s := newServer(t)
	setSettings(t, s.app, mcpserver.Settings{Enabled: true, WriteToolsEnabled: true})

	var out mcpserver.AddExpenseOutput
	s.ok(tokens["collaborator"], "add_expense", map[string]any{
		"tripId": tripId, "name": "Croissants", "amount": 12.5, "currency": "eur", "occurredOn": "2096-06-03",
		"category": "Food", "notes": "Breakfast",
	}, &out)

	if out.Expense.Name != "Croissants" || !reflect.DeepEqual(out.Expense.Cost, &mcpserver.Money{Amount: 12.5, Currency: "EUR"}) ||
		out.Expense.OccurredOn != "2096-06-03" || out.Expense.Category != "food" {
		t.Fatalf("unexpected expense %s", pretty(out))
	}
	record, err := s.app.FindRecordById("trip_expenses", out.Expense.Id)
	if err != nil || record.GetString("trip") != tripId {
		t.Fatalf("the expense should be saved on the trip: %v", err)
	}

	for _, c := range []struct {
		args     map[string]any
		contains string
	}{
		{map[string]any{"name": " ", "amount": 1, "currency": "EUR"}, "name is required"},
		{map[string]any{"name": "x", "amount": 0, "currency": "EUR"}, "positive"},
		{map[string]any{"name": "x", "amount": 1, "currency": "EURO"}, "currency"},
		{map[string]any{"name": "x", "amount": 1, "currency": "EUR", "category": "bribes"}, "category must be one of"},
		{map[string]any{"name": "x", "amount": 1, "currency": "EUR", "occurredOn": "3 June"}, "YYYY-MM-DD"},
	} {
		s.expectToolError(tokens["owner"], "add_expense", withTrip(c.args, tripId), c.contains)
	}
}

func TestAddTripNote(t *testing.T) {
	s := newServer(t)
	setSettings(t, s.app, mcpserver.Settings{Enabled: true, WriteToolsEnabled: true})

	var out mcpserver.AddTripNoteOutput
	s.ok(tokens["owner"], "add_trip_note", map[string]any{"tripId": tripId, "text": "Pack an adapter\n\n<script>alert(1)</script>"}, &out)

	if !strings.Contains(out.Notes, "Louvre") || !strings.Contains(out.Notes, "Pack an adapter") {
		t.Fatalf("the note should be added to the existing notes, got %q", out.Notes)
	}
	trip, _ := s.app.FindRecordById("trips", tripId)
	notes := trip.GetString("notes")
	if !strings.HasSuffix(notes, "<p>Pack an adapter</p><p>&lt;script&gt;alert(1)&lt;/script&gt;</p>") {
		t.Fatalf("the text should be escaped into paragraphs, got %q", notes)
	}

	s.expectToolError(tokens["owner"], "add_trip_note", map[string]any{"tripId": tripId, "text": "  "}, "text is required")
}

// A real MCP client can connect, list the tools and call one.
func TestOfficialClient(t *testing.T) {
	s := newServer(t)
	server := httptest.NewServer(s.client.Handler())
	t.Cleanup(server.Close)

	transport := &mcp.StreamableClientTransport{
		Endpoint:   server.URL + mcpserver.Path,
		HTTPClient: &http.Client{Transport: bearer{token: tokens["owner"]}},
	}
	client := mcp.NewClient(&mcp.Implementation{Name: "test-client", Version: "1.0"}, nil)
	session, err := client.Connect(context.Background(), transport, nil)
	if err != nil {
		t.Fatalf("could not connect: %v", err)
	}
	t.Cleanup(func() { _ = session.Close() })

	if info := session.InitializeResult(); info == nil || info.ServerInfo.Name != "surmai" || !strings.Contains(info.Instructions, "list_trips") {
		t.Fatalf("unexpected server info %+v", info)
	}

	tools, err := session.ListTools(context.Background(), nil)
	if err != nil {
		t.Fatal(err)
	}
	for _, tool := range tools.Tools {
		if tool.Description == "" || tool.InputSchema == nil || tool.OutputSchema == nil || !tool.Annotations.ReadOnlyHint {
			t.Errorf("tool %s should be described, typed and read-only: %+v", tool.Name, tool)
		}
	}

	result, err := session.CallTool(context.Background(), &mcp.CallToolParams{Name: "list_trips", Arguments: map[string]any{"when": "upcoming"}})
	if err != nil || result.IsError {
		t.Fatalf("list_trips failed: %v %+v", err, result)
	}
	if !strings.Contains(result.Content[0].(*mcp.TextContent).Text, "Paris in June") {
		t.Fatalf("unexpected result %+v", result.Content[0])
	}
}

type bearer struct{ token string }

func (b bearer) RoundTrip(r *http.Request) (*http.Response, error) {
	r = r.Clone(r.Context())
	r.Header.Set("Authorization", "Bearer "+b.token)
	return http.DefaultTransport.RoundTrip(r)
}
