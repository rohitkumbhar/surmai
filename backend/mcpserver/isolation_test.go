package mcpserver_test

import (
	"backend/mcpserver"
	"sort"
	"strings"
	"testing"
)

// tripTools are the tools that take a trip id, with the arguments to call them with.
var tripTools = map[string]map[string]any{
	"get_trip":      {},
	"get_itinerary": {},
	"list_expenses": {},
	"add_expense":   {"name": "Sneaky", "amount": 1, "currency": "EUR"},
	"add_trip_note": {"text": "Sneaky"},
}

func withTrip(args map[string]any, id string) map[string]any {
	out := map[string]any{"tripId": id}
	for k, v := range args {
		out[k] = v
	}
	return out
}

// No tool lets a user read or change a trip they neither own, collaborate on
// nor travel on, and the answer does not tell a hidden trip from a missing one.
func TestToolsDoNotReachOtherUsersTrips(t *testing.T) {
	s := newServer(t)
	setSettings(t, s.app, mcpserver.Settings{Enabled: true, WriteToolsEnabled: true})

	cases := []struct {
		who    string
		tripId string
	}{
		{"stranger", tripId},
		{"stranger", pastTripId},
		{"owner", strangerTripId},
		{"collaborator", strangerTripId},
		{"traveller", strangerTripId},
		{"collaborator", pastTripId}, // shared trips do not open the owner's other trips
		{"owner", "doesnotexist123"},
	}

	for tool, args := range tripTools {
		for _, c := range cases {
			t.Run(tool+" as "+c.who+" on "+c.tripId, func(t *testing.T) {
				result := s.call(tokens[c.who], tool, withTrip(args, c.tripId))
				if !result.isError || !strings.Contains(result.text, "trip not found") {
					t.Fatalf("expected trip not found, got error=%v %s %s", result.isError, result.text, result.raw)
				}
				mustNotContain(t, tool, result.text+result.raw, strangerSecret, "Paris in June", "Rome long ago", "Hotel Paris")
			})
		}
	}

	// nothing was written to the trips
	for _, id := range []string{tripId, strangerTripId, pastTripId} {
		trip, _ := s.app.FindRecordById("trips", id)
		if strings.Contains(trip.GetString("notes"), "Sneaky") {
			t.Fatalf("trip %s notes were changed", id)
		}
	}
	if sneaky, _ := s.app.FindAllRecords("trip_expenses"); len(sneaky) != 3 {
		t.Fatalf("no expense should have been added, found %d", len(sneaky))
	}
}

func TestListTripsShowsOnlyAccessibleTrips(t *testing.T) {
	s := newServer(t)

	expected := map[string][]string{
		"owner":        {tripId, pastTripId},
		"collaborator": {tripId},
		"traveller":    {tripId},
		"stranger":     {strangerTripId},
	}
	for who, ids := range expected {
		t.Run(who, func(t *testing.T) {
			var out struct {
				Trips []struct{ Id string } `json:"trips"`
				Total int                   `json:"total"`
			}
			result := s.ok(tokens[who], "list_trips", map[string]any{}, &out)

			got := []string{}
			for _, trip := range out.Trips {
				got = append(got, trip.Id)
			}
			if strings.Join(got, ",") != strings.Join(ids, ",") || out.Total != len(ids) {
				t.Fatalf("expected %v, got %v", ids, got)
			}
			if who != "stranger" {
				mustNotContain(t, "list_trips", result.raw, strangerSecret)
			}
		})
	}
}

func TestReadersSeeTheTripWithTheirRole(t *testing.T) {
	s := newServer(t)

	for who, want := range map[string]struct {
		role    string
		canEdit bool
	}{
		"owner":        {"owner", true},
		"collaborator": {"collaborator", true},
		"traveller":    {"traveller", false},
	} {
		t.Run(who, func(t *testing.T) {
			var out struct {
				Role    string `json:"role"`
				CanEdit bool   `json:"canEdit"`
			}
			s.ok(tokens[who], "get_trip", map[string]any{"tripId": tripId}, &out)
			if out.Role != want.role || out.CanEdit != want.canEdit {
				t.Fatalf("expected %+v, got %+v", want, out)
			}
		})
	}
}

func TestTravellerCannotUseWriteTools(t *testing.T) {
	s := newServer(t)
	setSettings(t, s.app, mcpserver.Settings{Enabled: true, WriteToolsEnabled: true})

	s.expectToolError(tokens["traveller"], "add_expense",
		map[string]any{"tripId": tripId, "name": "Taxi", "amount": 20, "currency": "EUR"}, "can view this trip but not change it")
	s.expectToolError(tokens["traveller"], "add_trip_note",
		map[string]any{"tripId": tripId, "text": "Hello"}, "can view this trip but not change it")
}

func TestTravellerProfilesShareOnlyNames(t *testing.T) {
	s := newServer(t)

	result := s.ok(tokens["collaborator"], "get_trip", map[string]any{"tripId": tripId}, nil)
	mustNotContain(t, "get_trip", result.raw, "P-0000-SECRET", "traveller@example.com")
}

func TestWriteToolsAreOffUnlessTurnedOn(t *testing.T) {
	s := newServer(t)

	names := func() string {
		response := s.rpc(tokens["owner"], "tools/list", map[string]any{})
		var out []string
		for _, tool := range response.Result.Tools {
			out = append(out, tool.Name)
		}
		sort.Strings(out)
		return strings.Join(out, ",")
	}

	if got := names(); got != "get_itinerary,get_trip,list_expenses,list_trips" {
		t.Fatalf("expected only the read tools, got %s", got)
	}
	recorder := s.post("Bearer "+tokens["owner"], "tools/call", map[string]any{
		"name": "add_expense", "arguments": map[string]any{"tripId": tripId, "name": "Taxi", "amount": 20, "currency": "EUR"},
	})
	if body := recorder.Body.String(); !strings.Contains(body, `"error"`) || !strings.Contains(body, "add_expense") {
		t.Fatalf("add_expense should be an unknown tool, got %d %s", recorder.Code, body)
	}
	if expenses, _ := s.app.FindRecordsByFilter("trip_expenses", "name = 'Taxi'", "", 0, 0); len(expenses) != 0 {
		t.Fatal("no expense should have been added")
	}

	setSettings(t, s.app, mcpserver.Settings{Enabled: true, WriteToolsEnabled: true})
	if got := names(); got != "add_expense,add_trip_note,get_itinerary,get_trip,list_expenses,list_trips" {
		t.Fatalf("expected the read and write tools, got %s", got)
	}
}
