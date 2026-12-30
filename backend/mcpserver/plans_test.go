package mcpserver_test

import (
	"backend/mcpserver"
	"backend/testutil"
	"reflect"
	"strings"
	"testing"
	"time"
)

const (
	todoId    = "todo00000000001"
	packingId = "packing00000001" // the traveller's own
	ideaId    = "idea00000000001"
)

func addLists(t *testing.T, s *testServer) {
	t.Helper()
	for _, item := range []map[string]any{
		{"id": todoId, "kind": "todo", "name": "Buy insurance", "due": "2096-05-20 00:00:00.000Z"},
		{"id": packingId, "kind": "packing", "name": "Rain jacket", "traveller": profileId},
		{"id": ideaId, "kind": "idea", "name": "Tuileries garden", "notes": "Best in the evening", "link": "https://example.com/garden"},
	} {
		item["trip"] = tripId
		testutil.CreateRecord(t, s.app, "trip_list_items", item)
	}
}

// search_trips finds a cruise by its ship and its ports, accents aside, and
// only on the trips the user may see
func TestSearchTripsFindsACruise(t *testing.T) {
	s := newServer(t)
	cruise := func(trip string) string {
		return testutil.CreateRecord(t, s.app, "transportations", map[string]any{
			"trip": trip, "type": "cruise", "origin": "Tampa", "destination": "Galveston",
			"departureTime": "2096-06-02 16:00:00.000Z", "arrivalTime": "2096-06-07 07:00:00.000Z",
			"metadata": map[string]any{"ship": "Aurora", "portCalls": []map[string]any{
				{"place": map[string]any{"name": "Roatán"}, "arrival": "2096-06-04T09:00:00Z"},
				{"place": map[string]any{"name": "Cozumel"}, "arrival": "2096-06-05T08:00:00Z"},
			}},
		}).Id
	}
	ours, theirs := cruise(tripId), cruise(strangerTripId)

	search := func(who, query string) string {
		var out mcpserver.SearchTripsOutput
		s.ok(tokens[who], "search_trips", map[string]any{"query": query}, &out)
		got := []string{}
		for _, result := range out.Results {
			got = append(got, result.Id)
		}
		return strings.Join(got, ",")
	}
	for _, c := range []struct{ who, query, want string }{
		{"owner", "aurora", ours},
		{"owner", "roatan", ours},
		{"owner", "Roatán", ours},
		{"owner", "cozumel aurora", ours},
		{"owner", "galveston", ours},
		{"owner", "nassau", ""},
		{"traveller", "roatan", ours},
		{"collaborator", "aurora", ours},
		{"stranger", "roatan", theirs},
	} {
		if got := search(c.who, c.query); got != c.want {
			t.Errorf("%s searching %q: expected %q, got %q", c.who, c.query, c.want, got)
		}
	}

	// someone who has lost access no longer finds it
	trip, _ := s.app.FindRecordById("trips", tripId)
	trip.Set("collaborators", []string{})
	if err := s.app.Save(trip); err != nil {
		t.Fatal(err)
	}
	if got := search("collaborator", "aurora"); got != "" {
		t.Errorf("a former collaborator found %q", got)
	}
}

func newWritingServer(t *testing.T) *testServer {
	s := newServer(t)
	setSettings(t, s.app, mcpserver.Settings{Enabled: true, WriteToolsEnabled: true})
	addLists(t, s)
	return s
}

// ---- search_trips

func TestSearchTrips(t *testing.T) {
	s := newServer(t)
	addLists(t, s)

	for query, want := range map[string][]string{
		"hotel paris":  {lodgingId},
		"HP-42":        {lodgingId},
		"at123":        {transportId},
		"at 123":       {transportId},
		"FRANCE":       {tripId}, // the trip, not everything on it
		"hôtel france": {lodgingId},
		"louvre":       {activityId, tripId},
		"insurance":    {todoId},
		"evening":      {ideaId},
		"museum":       {expense2Id},
		"rome":         {pastTripId},
		"louvre rome":  {},
		"tokyo":        {},
	} {
		var out mcpserver.SearchTripsOutput
		s.ok(tokens["owner"], "search_trips", map[string]any{"query": query}, &out)
		got := []string{}
		for _, result := range out.Results {
			got = append(got, result.Id)
		}
		if strings.Join(got, ",") != strings.Join(want, ",") || out.Total != len(want) {
			t.Errorf("%q: expected %v, got %s", query, want, pretty(out))
		}
	}

	var out mcpserver.SearchTripsOutput
	s.ok(tokens["owner"], "search_trips", map[string]any{"query": "hotel"}, &out)
	want := mcpserver.SearchResult{
		TripId: tripId, TripName: "Paris in June", Kind: "lodging", Id: lodgingId, Title: "Hotel Paris",
		Date: "2096-06-01", Detail: "1 Rue de Rivoli; confirmation HP-42",
	}
	if len(out.Results) != 1 || !reflect.DeepEqual(out.Results[0], want) {
		t.Fatalf("unexpected result %s", pretty(out))
	}

	out = mcpserver.SearchTripsOutput{}
	s.ok(tokens["owner"], "search_trips", map[string]any{"query": "louvre", "limit": 1}, &out)
	if len(out.Results) != 1 || out.Total != 2 {
		t.Fatalf("the limit should apply after counting, got %s", pretty(out))
	}

	s.expectToolError(tokens["owner"], "search_trips", map[string]any{"query": " a "}, "at least two characters")
	s.expectToolError(tokens["owner"], "search_trips", map[string]any{"query": strings.Repeat("a", 201)}, "at most 200")
}

func TestSearchShowsThePartOfTheNotesThatMatched(t *testing.T) {
	s := newServer(t)
	trip, _ := s.app.FindRecordById("trips", tripId)
	trip.Set("notes", "<p>"+strings.Repeat("before ", 40)+"the <b>Crème</b> brûlée place "+strings.Repeat("after ", 40)+"</p>")
	if err := s.app.Save(trip); err != nil {
		t.Fatal(err)
	}

	var out mcpserver.SearchTripsOutput
	s.ok(tokens["owner"], "search_trips", map[string]any{"query": "creme"}, &out)
	if len(out.Results) != 1 || !strings.Contains(out.Results[0].Match, "Crème") || len(out.Results[0].Match) > 200 ||
		!strings.HasPrefix(out.Results[0].Match, "… ") || !strings.HasSuffix(out.Results[0].Match, " …") {
		t.Fatalf("unexpected match %s", pretty(out))
	}
}

func TestSearchOnlyFindsWhatTheUserMaySee(t *testing.T) {
	s := newServer(t)
	addLists(t, s)

	for _, who := range []string{"owner", "collaborator", "traveller"} {
		if result := s.ok(tokens[who], "search_trips", map[string]any{"query": "stranger"}, nil); strings.Contains(result.raw, strangerSecret) {
			t.Fatalf("%s found the stranger's trip: %s", who, result.raw)
		}
	}
	for _, query := range []string{"paris", "louvre", "HP-42", "insurance", "museum", "at 123", "rome"} {
		var out mcpserver.SearchTripsOutput
		s.ok(tokens["stranger"], "search_trips", map[string]any{"query": query}, &out)
		if out.Total != 0 || len(out.Results) != 0 {
			t.Fatalf("the stranger found %q: %s", query, pretty(out))
		}
	}
	// a shared trip does not open the owner's others
	var out mcpserver.SearchTripsOutput
	s.ok(tokens["collaborator"], "search_trips", map[string]any{"query": "rome"}, &out)
	if out.Total != 0 {
		t.Fatalf("the collaborator found the owner's other trip: %s", pretty(out))
	}
	// nothing of a traveller profile can be searched
	for _, query := range []string{"P-0000", "SECRET", "traveller@example.com"} {
		out = mcpserver.SearchTripsOutput{}
		s.ok(tokens["owner"], "search_trips", map[string]any{"query": query}, &out)
		if out.Total != 0 {
			t.Fatalf("%q was found: %s", query, pretty(out))
		}
	}
}

// ---- check_trip

func (s *testServer) check(who, trip string) (mcpserver.CheckTripOutput, []string) {
	s.t.Helper()
	var out mcpserver.CheckTripOutput
	s.ok(tokens[who], "check_trip", map[string]any{"tripId": trip}, &out)
	kinds := []string{}
	for _, finding := range out.Findings {
		kinds = append(kinds, strings.TrimSpace(finding.Kind+" "+strings.Join(finding.EntryIds, "+")))
	}
	return out, kinds
}

func expectFindings(t *testing.T, what string, out mcpserver.CheckTripOutput, got, want []string) {
	t.Helper()
	if strings.Join(got, "\n") != strings.Join(want, "\n") {
		t.Fatalf("%s: expected %v, got %s", what, want, pretty(out.Findings))
	}
}

func TestCheckTrip(t *testing.T) {
	s := newServer(t)

	out, kinds := s.check("collaborator", tripId)
	expectFindings(t, "seeded trip", out, kinds, []string{"nights_without_lodging", "flight_without_confirmation " + transportId})
	// checked out on 4 June, and the trip ends on 5 June
	if gap := out.Findings[0]; gap.From != "2096-06-04" || gap.To != "2096-06-04" {
		t.Fatalf("unexpected gap %+v", gap)
	}
	if out.Status != "upcoming" || len(out.NotChecked) == 0 {
		t.Fatalf("unexpected answer %s", pretty(out))
	}

	// a night train covers the last night, and gives the trip a confirmation less
	testutil.CreateRecord(t, s.app, "transportations", map[string]any{
		"trip": tripId, "type": "train", "origin": "Paris", "destination": "Nice",
		"departureTime": "2096-06-04 22:00:00.000Z", "arrivalTime": "2096-06-05 07:00:00.000Z",
	})
	flight, _ := s.app.FindRecordById("transportations", transportId)
	flight.Set("metadata", map[string]any{"reservation": "ABC"})
	if err := s.app.Save(flight); err != nil {
		t.Fatal(err)
	}
	out, kinds = s.check("owner", tripId)
	expectFindings(t, "sorted out", out, kinds, nil)

	out, kinds = s.check("owner", pastTripId)
	if out.Status != "past" || len(kinds) != 0 {
		t.Fatalf("a past trip has nothing left to sort out, got %s", pretty(out))
	}
	out, kinds = s.check("stranger", strangerTripId)
	expectFindings(t, "without bookings", out, kinds, []string{"nights_without_lodging", "no_transportation"})
}

// A rented or parked car is no place to sleep
func TestARentedCarDoesNotCoverNights(t *testing.T) {
	s := newServer(t)
	testutil.CreateRecord(t, s.app, "transportations", map[string]any{
		"trip": tripId, "type": "rental_car", "origin": "Paris", "destination": "Paris",
		"departureTime": "2096-06-01 10:00:00.000Z", "arrivalTime": "2096-06-05 10:00:00.000Z",
	})
	out, kinds := s.check("owner", tripId)
	expectFindings(t, "rental", out, kinds, []string{"nights_without_lodging", "flight_without_confirmation " + transportId})
}

// Nights on board need no bed, as on the home page (tripTodos in src/lib/agenda.ts)
func TestNightsOnBoard(t *testing.T) {
	for _, test := range []struct {
		what, kind, departure, arrival string
		// the nights left without lodging, of 1 to 4 June
		gaps string
	}{
		{"a sleeper train", "train", "2096-06-02 22:00", "2096-06-03 07:00", "01-01 03-04"},
		{"a train over two nights", "train", "2096-06-02 22:00", "2096-06-04 07:00", "01-01 04-04"},
		{"a boat arriving just after midnight", "boat", "2096-06-02 22:00", "2096-06-04 01:00", "01-01 04-04"},
		{"a train leaving after midnight", "train", "2096-06-03 00:30", "2096-06-03 07:00", "01-01 03-04"},
		{"a short hop after midnight", "train", "2096-06-03 00:30", "2096-06-03 01:30", "01-04"},
		{"an early train", "train", "2096-06-03 05:30", "2096-06-03 09:00", "01-04"},
		{"a drive over several days", "car", "2096-06-02 22:00", "2096-06-04 07:00", "01-01 03-04"},
		{"a cruise", "cruise", "2096-06-01 16:00", "2096-06-05 07:00", ""},
	} {
		t.Run(test.what, func(t *testing.T) {
			s := newServer(t)
			for _, collection := range []string{"lodgings", "transportations"} {
				records, err := s.app.FindRecordsByFilter(collection, "trip = {:trip}", "", 0, 0, map[string]any{"trip": tripId})
				if err != nil {
					t.Fatal(err)
				}
				for _, record := range records {
					if err := s.app.Delete(record); err != nil {
						t.Fatal(err)
					}
				}
			}
			testutil.CreateRecord(t, s.app, "transportations", map[string]any{
				"trip": tripId, "type": test.kind, "origin": "Paris", "destination": "Nice",
				"departureTime": test.departure + ":00.000Z", "arrivalTime": test.arrival + ":00.000Z",
			})
			out, _ := s.check("owner", tripId)
			gaps := []string{}
			for _, finding := range out.Findings {
				if finding.Kind == "nights_without_lodging" {
					gaps = append(gaps, finding.From[8:]+"-"+finding.To[8:])
				}
			}
			if got := strings.Join(gaps, " "); got != test.gaps {
				t.Fatalf("expected gaps %q, got %q", test.gaps, got)
			}
		})
	}
}

func TestCheckTripFindsClashes(t *testing.T) {
	s := newServer(t)
	overlaps := func() []string {
		_, kinds := s.check("owner", tripId)
		found := []string{}
		for _, kind := range kinds {
			if strings.HasPrefix(kind, "overlap") || strings.HasPrefix(kind, "outside") {
				found = append(found, kind)
			}
		}
		return found
	}
	add := func(collection, id string, values map[string]any) {
		values["id"], values["trip"] = id, tripId
		testutil.CreateRecord(t, s.app, collection, values)
	}
	// the Louvre is on 2 June from 7:00 to 10:00
	add("activities", "after0000000001", map[string]any{"name": "Coffee", "startDate": "2096-06-02 10:00:00.000Z", "endDate": "2096-06-02 11:00:00.000Z"})
	add("activities", "citypass0000001", map[string]any{"name": "City pass", "startDate": "2096-06-01 00:00:00.000Z", "endDate": "2096-06-04 00:00:00.000Z"})
	add("activities", "explorer0000001", map[string]any{"name": "Draft", "startDate": "2096-06-02 08:00:00.000Z", "metadata": map[string]any{"isDraft": true}})
	add("lodgings", "nexthotel000001", map[string]any{"type": "hotel", "name": "Next hotel", "address": "Paris", "startDate": "2096-06-04 15:00:00.000Z", "endDate": "2096-06-05 09:00:00.000Z"})
	if got := overlaps(); len(got) != 0 {
		t.Fatalf("these do not clash, got %v", got)
	}

	add("activities", "breakfast000001", map[string]any{"name": "Breakfast", "startDate": "2096-06-02 09:00:00.000Z"})
	add("lodgings", "secondhotel0001", map[string]any{"type": "hotel", "name": "Second hotel", "address": "Paris", "startDate": "2096-06-03 15:00:00.000Z", "endDate": "2096-06-04 09:00:00.000Z"})
	add("activities", "late00000000001", map[string]any{"name": "Too late", "startDate": "2096-06-06 09:00:00.000Z"})
	want := []string{
		"overlap " + lodgingId + "+secondhotel0001",
		"overlap " + activityId + "+breakfast000001",
		"outside_trip_dates late00000000001",
	}
	if got := overlaps(); strings.Join(got, "\n") != strings.Join(want, "\n") {
		t.Fatalf("expected %v, got %v", want, got)
	}

	// two people who are at different places at the same time do not clash
	other := testutil.CreateRecord(t, s.app, "traveller_profiles", map[string]any{"legalName": "Omar Other", "email": "omar@example.com", "ownerId": ownerId})
	for id, traveller := range map[string]string{activityId: profileId, "breakfast000001": other.Id} {
		record, _ := s.app.FindRecordById("activities", id)
		record.Set("travellers", []string{traveller})
		if err := s.app.Save(record); err != nil {
			t.Fatal(err)
		}
	}
	if got := overlaps(); len(got) != 2 || strings.Contains(strings.Join(got, " "), "breakfast") {
		t.Fatalf("different travellers should not clash, got %v", got)
	}
}

// A flight's two ends have their own time zones: this one lands at 20:30 in
// Paris, which is 14:30 in New York.
func TestJourneysClashByTheirMoments(t *testing.T) {
	s := newServer(t)
	flight, _ := s.app.FindRecordById("transportations", transportId)
	flight.Set("departureTime", "2096-06-01 08:00:00.000Z")
	flight.Set("arrivalTime", "2096-06-01 20:30:00.000Z")
	flight.Set("departureTimezone", "America/New_York")
	flight.Set("arrivalTimezone", "Europe/Paris")
	if err := s.app.Save(flight); err != nil {
		t.Fatal(err)
	}
	for id, start := range map[string]string{"dinner000000001": "2096-06-01 20:45:00.000Z", "lunch0000000001": "2096-06-01 15:00:00.000Z", "morning00000001": "2096-06-01 09:00:00.000Z"} {
		testutil.CreateRecord(t, s.app, "activities", map[string]any{
			"id": id, "trip": tripId, "name": id, "startDate": start, "timezone": "Europe/Paris",
		})
	}
	_, kinds := s.check("owner", tripId)
	got := strings.Join(kinds, "\n")
	// 15:00 in Paris is 9:00 in New York, during the flight; 9:00 in Paris is before it
	if !strings.Contains(got, "overlap "+transportId+"+lunch0000000001") || strings.Contains(got, "dinner") || strings.Contains(got, "morning") {
		t.Fatalf("unexpected clashes %v", kinds)
	}
}

func TestCheckTripFindsTodosThatAreDue(t *testing.T) {
	s := newServer(t)
	paris, _ := time.LoadLocation("Europe/Paris")
	in := func(days int) string {
		return time.Now().In(paris).AddDate(0, 0, days).Format("2006-01-02") + " 00:00:00.000Z"
	}
	for id, values := range map[string]map[string]any{
		"overdue00000001": {"due": in(-1)},
		"soon00000000001": {"due": in(14)},
		"later0000000001": {"due": in(15)},
		"done00000000001": {"due": in(-1), "done": true},
		"undated00000001": {},
	} {
		values["id"], values["trip"], values["kind"], values["name"] = id, tripId, "todo", id
		testutil.CreateRecord(t, s.app, "trip_list_items", values)
	}
	_, kinds := s.check("owner", tripId)
	if got := strings.Join(kinds[2:], ","); got != "todo_overdue overdue00000001,todo_due_soon soon00000000001" {
		t.Fatalf("unexpected to-dos %s", got)
	}
}

// ---- add_list_items

func TestAddListItems(t *testing.T) {
	s := newWritingServer(t)

	var out mcpserver.AddListItemsOutput
	s.ok(tokens["owner"], "add_list_items", map[string]any{"tripId": tripId, "list": "Packing", "items": []map[string]any{
		{"name": "  Wool   socks ", "quantity": 5, "traveller": "tia traveller"},
		{"name": "Adapter"},
		{"name": "ADAPTER"},
		{"name": "Rain jacket"}, // for everyone, while the one on the list is for Tia
		{"name": "rain jacket", "traveller": "Tia Traveller"},
	}}, &out)
	if len(out.Added) != 3 || out.Added[0].Name != "Wool socks" || out.Added[0].Quantity != 5 || out.Added[0].Traveller != "Tia Traveller" ||
		out.Added[1].Name != "Adapter" || out.Added[2].Name != "Rain jacket" || !reflect.DeepEqual(out.Skipped, []string{"ADAPTER", "rain jacket"}) {
		t.Fatalf("unexpected answer %s", pretty(out))
	}

	// in the order they were given, after what was there
	var trip struct {
		Lists *mcpserver.Lists `json:"lists"`
	}
	s.ok(tokens["owner"], "get_trip", map[string]any{"tripId": tripId}, &trip)
	names := []string{}
	for _, item := range trip.Lists.Packing {
		names = append(names, item.Name)
	}
	if got := strings.Join(names, ","); got != "Rain jacket,Wool socks,Adapter,Rain jacket" {
		t.Fatalf("unexpected order %s", got)
	}

	out = mcpserver.AddListItemsOutput{}
	s.ok(tokens["collaborator"], "add_list_items", map[string]any{"tripId": tripId, "list": "todo", "items": []map[string]any{
		{"name": "Renew card", "due": "2096-05-01", "notes": "At the bank"},
	}}, &out)
	record, err := s.app.FindRecordById("trip_list_items", out.Added[0].Id)
	if err != nil || record.GetDateTime("due").String() != "2096-05-01 00:00:00.000Z" || record.GetString("notes") != "At the bank" {
		t.Fatalf("unexpected to-do %v %v", record, err)
	}
}

func TestAddListItemsRefusesWhatDoesNotFit(t *testing.T) {
	s := newWritingServer(t)
	before, _ := s.app.CountRecords("trip_list_items")

	many := make([]map[string]any, 101)
	for i := range many {
		many[i] = map[string]any{"name": strings.Repeat("x", i+1)}
	}
	for _, c := range []struct {
		who, list string
		items     []map[string]any
		contains  string
	}{
		{"owner", "wishes", []map[string]any{{"name": "x"}}, "list must be one of"},
		{"owner", "todo", []map[string]any{}, "between 1 and 100"},
		{"owner", "todo", many, "between 1 and 100"},
		{"owner", "todo", []map[string]any{{"name": "Good"}, {"name": " "}}, "item 2: name is required"},
		{"owner", "todo", []map[string]any{{"name": "x", "quantity": 2}}, "quantity is not used on the todo list"},
		{"owner", "packing", []map[string]any{{"name": "x", "quantity": -1}}, "quantity must be"},
		{"owner", "packing", []map[string]any{{"name": "x", "due": "2096-05-01"}}, "due is not used"},
		{"owner", "todo", []map[string]any{{"name": "x", "due": "1 May"}}, "YYYY-MM-DD"},
		{"owner", "idea", []map[string]any{{"name": "x", "link": "javascript:alert(1)"}}, "web address"},
		{"owner", "packing", []map[string]any{{"name": "x", "traveller": "Nobody"}}, "it has Tia Traveller"},
		// the collaborator may not see the owner's traveller profiles, and is not told their names
		{"collaborator", "packing", []map[string]any{{"name": "x", "traveller": "Tia Traveller"}}, "cannot see the names"},
		// the database refuses the second, so the first is not kept either
		{"owner", "todo", []map[string]any{{"name": "Good"}, {"name": strings.Repeat("x", 501)}}, "could not save item 2"},
	} {
		s.expectToolError(tokens[c.who], "add_list_items", map[string]any{"tripId": tripId, "list": c.list, "items": c.items}, c.contains)
	}
	if after, _ := s.app.CountRecords("trip_list_items"); after != before {
		t.Fatalf("nothing should have been added, went from %d to %d", before, after)
	}
}

// ---- check_list_item

func TestCheckListItem(t *testing.T) {
	s := newWritingServer(t)
	done := func(id string) bool {
		record, err := s.app.FindRecordById("trip_list_items", id)
		if err != nil {
			t.Fatal(err)
		}
		return record.GetBool("done")
	}
	args := func(id string, done bool) map[string]any {
		return map[string]any{"tripId": tripId, "itemId": id, "done": done}
	}

	var out mcpserver.CheckListItemOutput
	s.ok(tokens["collaborator"], "check_list_item", args(todoId, true), &out)
	if !out.Item.Done || out.Item.Name != "Buy insurance" || !done(todoId) {
		t.Fatalf("the to-do should be ticked, got %s", pretty(out))
	}
	s.ok(tokens["owner"], "check_list_item", args(todoId, true), nil)
	s.ok(tokens["owner"], "check_list_item", args(todoId, false), nil)
	if done(todoId) {
		t.Fatal("the to-do should be unticked")
	}

	// a traveller ticks their own entries, as in the app, and no others
	s.ok(tokens["traveller"], "check_list_item", args(packingId, true), nil)
	if !done(packingId) {
		t.Fatal("the traveller's own entry should be ticked")
	}
	s.expectToolError(tokens["traveller"], "check_list_item", args(todoId, true), "only tick what is yours")
	if done(todoId) {
		t.Fatal("the traveller should not tick someone else's entry")
	}

	s.expectToolError(tokens["owner"], "check_list_item", args(ideaId, true), "add_activity")
	s.expectToolError(tokens["owner"], "check_list_item", args("doesnotexist123", true), "no such entry")
}

// An entry of another trip is not reached through a trip the user may change,
// and the answer does not say that it exists.
func TestListEntriesOfOtherTripsAreNotReached(t *testing.T) {
	s := newWritingServer(t)
	for id, kind := range map[string]string{"theirtodo000001": "todo", "theiridea000001": "idea"} {
		testutil.CreateRecord(t, s.app, "trip_list_items", map[string]any{"id": id, "trip": strangerTripId, "kind": kind, "name": strangerSecret})
	}

	for _, attempt := range []struct {
		tool     string
		args     map[string]any
		contains string
	}{
		{"check_list_item", map[string]any{"itemId": "theirtodo000001", "done": true}, "there is no such entry on this trip's lists"},
		{"add_activity", map[string]any{"ideaId": "theiridea000001", "start": "2096-06-02T10:00"}, "there is no such entry on this trip's idea list"},
	} {
		result := s.call(tokens["owner"], attempt.tool, withTrip(attempt.args, tripId))
		if !result.isError || !strings.Contains(result.text, attempt.contains) {
			t.Fatalf("%s: expected %q, got %s %s", attempt.tool, attempt.contains, result.text, result.raw)
		}
		mustNotContain(t, attempt.tool, result.text+result.raw, strangerSecret)
	}
	todo, _ := s.app.FindRecordById("trip_list_items", "theirtodo000001")
	idea, _ := s.app.FindRecordById("trip_list_items", "theiridea000001")
	if todo.GetBool("done") || idea.GetString("activity") != "" {
		t.Fatal("the stranger's entries should not have changed")
	}
}

// ---- add_activity

func TestAddActivity(t *testing.T) {
	s := newWritingServer(t)

	var out mcpserver.AddActivityOutput
	s.ok(tokens["collaborator"], "add_activity", map[string]any{
		"tripId": tripId, "name": "Boat tour", "start": "2096-06-03T10:00", "end": "2096-06-03T11:30", "address": "Pont Neuf",
		"description": "Bring a jacket", "confirmationCode": "BT-1", "link": "https://example.com/boat", "amount": 45, "currency": "eur",
	}, &out)
	want := mcpserver.Activity{
		Id: out.Activity.Id, Name: "Boat tour", Description: "Bring a jacket", Address: "Pont Neuf", Start: "2096-06-03T10:00", End: "2096-06-03T11:30",
		Timezone: "Europe/Paris", ConfirmationCode: "BT-1", Link: "https://example.com/boat", Cost: &mcpserver.Money{Amount: 45, Currency: "EUR"},
	}
	if out.Activity.Id == "" || !reflect.DeepEqual(out.Activity, want) || len(out.Warnings) != 0 {
		t.Fatalf("unexpected activity %s", pretty(out))
	}

	// saved as the web app's form saves it, with an expense of its own
	record, err := s.app.FindRecordById("activities", out.Activity.Id)
	if err != nil || record.GetString("trip") != tripId || record.GetDateTime("startDate").String() != "2096-06-03 10:00:00.000Z" ||
		!strings.Contains(record.GetString("metadata"), `"Paris"`) {
		t.Fatalf("unexpected record %v %v", record, err)
	}
	expense, err := s.app.FindRecordById("trip_expenses", record.GetString("expenseId"))
	if err != nil || expense.GetString("trip") != tripId || expense.GetString("name") != "Activity: Boat tour" || expense.GetString("category") != "activities" {
		t.Fatalf("unexpected expense %v %v", expense, err)
	}
	var trip struct {
		Activities []mcpserver.Activity `json:"activities"`
	}
	s.ok(tokens["owner"], "get_trip", map[string]any{"tripId": tripId}, &trip)
	if len(trip.Activities) != 2 || !reflect.DeepEqual(trip.Activities[1], want) {
		t.Fatalf("get_trip gives %s", pretty(trip.Activities))
	}

	s.expectToolError(tokens["owner"], "add_activity", map[string]any{"tripId": tripId, "name": "boat TOUR", "start": "2096-06-03T10:00"}, "already has an activity")
}

func TestAddActivityFromAnIdea(t *testing.T) {
	s := newWritingServer(t)
	args := map[string]any{"tripId": tripId, "ideaId": ideaId, "start": "2096-06-03T19:00", "destination": "paris, france"}

	var out mcpserver.AddActivityOutput
	s.ok(tokens["owner"], "add_activity", args, &out)
	if out.Activity.Name != "Tuileries garden" || out.Activity.Description != "Best in the evening" || out.Activity.Link != "https://example.com/garden" ||
		out.Activity.End != "" || out.Activity.Cost != nil {
		t.Fatalf("unexpected activity %s", pretty(out))
	}
	idea, _ := s.app.FindRecordById("trip_list_items", ideaId)
	if idea.GetString("activity") != out.Activity.Id {
		t.Fatal("the idea should be planned")
	}
	s.expectToolError(tokens["owner"], "add_activity", args, "already planned")
	s.expectToolError(tokens["owner"], "add_activity", map[string]any{"tripId": tripId, "ideaId": todoId, "start": "2096-06-03T19:00"}, "idea list")
}

func TestAddActivityRefusesWhatDoesNotFit(t *testing.T) {
	s := newWritingServer(t)
	expensesBefore, _ := s.app.CountRecords("trip_expenses")

	for contains, args := range map[string]map[string]any{
		"What is the activity?":              {"start": "2096-06-03T10:00", "amount": 5, "currency": "EUR"},
		"What day and time does it start?":   {"name": "x"},
		"What time does it start on June 3":  {"name": "x", "start": "2096-06-03"},
		`could not read the day "Tuesday"`:   {"name": "x", "start": "Tuesday at 10"},
		`could not read the time "10:00+02:`: {"name": "x", "start": "2096-06-03T10:00+02:00"},
		`could not read the time "late"`:     {"name": "x", "start": "2096-06-03T10:00", "end": "2096-06-03 late"},
		"ends before it starts":              {"name": "x", "start": "2096-06-03T10:00", "end": "2096-06-03T09:00"},
		"June 3, 2095 is not within the trip, which is from June 1, 2096 to June 5, 2096": {"name": "x", "start": "2095-06-03T10:00"},
		"June 6, 2096 is not within the trip":                                             {"name": "x", "start": "2096-06-05T10:00", "end": "2096-06-06T10:00"},
		"not a destination":                                                               {"name": "x", "start": "2096-06-03T10:00", "destination": "Tokyo"},
		"web address":                                                                     {"name": "x", "start": "2096-06-03T10:00", "link": "javascript:alert(1)"},
		"amount must be":                                                                  {"name": "x", "start": "2096-06-03T10:00", "amount": -5, "currency": "EUR"},
		"currency must be":                                                                {"name": "x", "start": "2096-06-03T10:00", "amount": 5},
	} {
		s.expectToolError(tokens["owner"], "add_activity", withTrip(args, tripId), contains)
	}

	// the last day is part of the trip until midnight
	s.ok(tokens["owner"], "add_activity", map[string]any{"tripId": tripId, "name": "Last drink", "start": "2096-06-05T23:30"}, nil)

	if after, _ := s.app.CountRecords("trip_expenses"); after != expensesBefore {
		t.Fatalf("no expense should have been added, went from %d to %d", expensesBefore, after)
	}
}

func TestAddActivityAsksForTheTime(t *testing.T) {
	s := newWritingServer(t)
	args := map[string]any{"tripId": tripId, "name": "Eiffel Tower", "start": "2096-06-05"}
	result, forms := s.callWithForms("add_activity", args,
		accept(map[string]any{"name": "Eiffel Tower", "startDay": "2096-06-05", "startTime": "ten", "endTime": ""}),
		accept(map[string]any{"name": "Eiffel Tower", "startDay": "2096-06-05", "startTime": "10 am", "endTime": "11:30 a.m."}))
	if result.IsError || !strings.HasPrefix(forms[0].Message, "Adding Eiffel Tower to the trip \"Paris in June\"\n- What time does it start on June 5, 2096?") ||
		!strings.Contains(forms[1].Message, `could not read the time "ten"`) {
		t.Fatalf("unexpected result %s after %s", pretty(result), pretty(forms))
	}
	record, err := s.app.FindFirstRecordByData("activities", "name", "Eiffel Tower")
	if err != nil || record.GetString("startDate") != "2096-06-05 10:00:00.000Z" || record.GetString("endDate") != "2096-06-05 11:30:00.000Z" {
		t.Fatalf("unexpected activity %v %v", record, err)
	}
}
