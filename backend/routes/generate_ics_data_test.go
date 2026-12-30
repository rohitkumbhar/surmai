package routes_test

import (
	"backend/testutil"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"strings"
	"testing"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tests"
)

type calendarResponse struct {
	Data                  string `json:"data"`
	AllTimezonesAvailable bool   `json:"allTimezonesAvailable"`
}

// calendarFor requests the trip's calendar and returns the decoded iCalendar text.
func calendarFor(t testing.TB, app *tests.TestApp, trip, user *core.Record) (string, calendarResponse) {
	t.Helper()

	client := testutil.NewClient(t, app)
	recorder := client.Request(http.MethodPost, "/api/surmai/trip/"+trip.Id+"/calendar", "", user)
	if recorder.Code != http.StatusOK {
		t.Fatalf("calendar request returned %d: %s", recorder.Code, testutil.Body(t, recorder))
	}

	var payload calendarResponse
	if err := json.Unmarshal([]byte(testutil.Body(t, recorder)), &payload); err != nil {
		t.Fatal(err)
	}

	ics, err := base64.StdEncoding.DecodeString(payload.Data)
	if err != nil {
		t.Fatalf("response data is not base64: %v", err)
	}
	return string(ics), payload
}

// place returns the metadata shape the UI stores for a location.
func place(timezone string) map[string]any {
	return map[string]any{"place": map[string]any{"timezone": timezone}}
}

func TestCalendarIncludesTheTripAsAnAllDayEvent(t *testing.T) {
	app := testutil.NewApp(t)
	owner := testutil.CreateUser(t, app, "owner@example.com")
	trip := testutil.CreateTrip(t, app, owner, map[string]any{
		"name":        "Paris in June",
		"description": "A week away",
		// what the web app saved for 1 to 9 June in a browser on UTC
		"startDate": "2026-06-01 00:00:00.000Z",
		"endDate":   "2026-06-09 23:59:59.000Z",
	})

	ics, _ := calendarFor(t, app, trip, owner)

	for _, want := range []string{
		"BEGIN:VCALENDAR",
		"METHOD:PUBLISH",
		"UID:trip-" + trip.Id + "@surmai.app",
		"SUMMARY:Paris in June",
		"DESCRIPTION:A week away",
		"DTSTART;VALUE=DATE:20260601",
		"DTEND;VALUE=DATE:20260610",
		"TRANSP:TRANSPARENT", // an all-day trip must not show as busy
		"END:VCALENDAR",
	} {
		if !strings.Contains(ics, want) {
			t.Errorf("calendar is missing %q\n%s", want, ics)
		}
	}
}

// The UI stores trip dates as local midnight and end of day in the zone the
// trip was created in. The exported days must not depend on that zone or on
// the zone of whoever exports it.
func TestCalendarTripDaysDoNotDependOnTheZone(t *testing.T) {
	created := []string{"Pacific/Honolulu", "America/Los_Angeles", "America/New_York", "UTC",
		"Europe/Paris", "Asia/Kolkata", "Asia/Tokyo", "Pacific/Auckland", "Pacific/Tongatapu"}
	exported := []string{"America/Los_Angeles", "Europe/Paris", "Asia/Tokyo"}

	local := time.Local
	t.Cleanup(func() { time.Local = local })

	for _, from := range created {
		loc, err := time.LoadLocation(from)
		if err != nil {
			t.Fatal(err)
		}
		const layout = "2006-01-02 15:04:05.000Z"
		start := time.Date(2026, 6, 1, 0, 0, 0, 0, loc).UTC().Format(layout)
		end := time.Date(2026, 6, 10, 23, 59, 59, 0, loc).UTC().Format(layout)

		for _, to := range exported {
			t.Run(from+" exported from "+to, func(t *testing.T) {
				exportLoc, err := time.LoadLocation(to)
				if err != nil {
					t.Fatal(err)
				}
				time.Local = exportLoc

				app := testutil.NewApp(t)
				owner := testutil.CreateUser(t, app, "owner@example.com")
				trip := testutil.CreateTrip(t, app, owner, map[string]any{
					"name":      "June 1 to 10",
					"startDate": start,
					"endDate":   end,
				})

				ics, _ := calendarFor(t, app, trip, owner)
				for _, want := range []string{"DTSTART;VALUE=DATE:20260601", "DTEND;VALUE=DATE:20260611"} {
					if !strings.Contains(ics, want) {
						t.Errorf("calendar is missing %q\n%s", want, ics)
					}
				}
			})
		}
	}
}

func TestCalendarIncludesEachEntry(t *testing.T) {
	app := testutil.NewApp(t)
	owner := testutil.CreateUser(t, app, "owner@example.com")
	trip := testutil.CreateTrip(t, app, owner, nil)

	transportation := testutil.CreateRecord(t, app, "transportations", map[string]any{
		"type": "flight", "origin": "JFK", "destination": "CDG",
		"departureTime": "2026-06-01 10:00:00.000Z",
		"arrivalTime":   "2026-06-01 22:00:00.000Z",
		"trip":          trip.Id,
		"metadata": map[string]any{
			"origin":      map[string]any{"timezone": "America/New_York"},
			"destination": map[string]any{"timezone": "Europe/Paris"},
		},
	})
	lodging := testutil.CreateRecord(t, app, "lodgings", map[string]any{
		"type": "hotel", "name": "Hotel Paris", "address": "1 Rue de Rivoli",
		"startDate": "2026-06-01 15:00:00.000Z",
		"endDate":   "2026-06-05 11:00:00.000Z",
		"trip":      trip.Id,
		"metadata":  place("Europe/Paris"),
	})
	activity := testutil.CreateRecord(t, app, "activities", map[string]any{
		"name": "Louvre", "address": "Rue de Rivoli",
		"startDate": "2026-06-02 09:00:00.000Z",
		"endDate":   "2026-06-02 12:00:00.000Z",
		"trip":      trip.Id,
		"metadata":  place("Europe/Paris"),
	})

	ics, _ := calendarFor(t, app, trip, owner)

	for _, want := range []string{
		"UID:transport-" + transportation.Id + "@surmai.app",
		"UID:lodging-checkin-" + lodging.Id + "@surmai.app",
		"UID:lodging-checkout-" + lodging.Id + "@surmai.app",
		"UID:activity-" + activity.Id + "@surmai.app",
		"SUMMARY:Louvre",
		"LOCATION:Rue de Rivoli",
	} {
		if !strings.Contains(ics, want) {
			t.Errorf("calendar is missing %q\n%s", want, ics)
		}
	}
}

func TestCalendarGivesAnActivityWithoutAnEndDateAnHour(t *testing.T) {
	app := testutil.NewApp(t)
	owner := testutil.CreateUser(t, app, "owner@example.com")
	trip := testutil.CreateTrip(t, app, owner, nil)
	testutil.CreateRecord(t, app, "activities", map[string]any{
		"name": "Coffee", "address": "Somewhere",
		"startDate": "2026-06-02 09:00:00.000Z",
		"trip":      trip.Id,
	})

	ics, _ := calendarFor(t, app, trip, owner)

	if !strings.Contains(ics, "DTSTART:20260602T090000\n") {
		t.Errorf("calendar is missing the activity start\n%s", ics)
	}
	if !strings.Contains(ics, "DTEND:20260602T100000\n") {
		t.Errorf("an activity without an end date should last an hour\n%s", ics)
	}
}

func TestCalendarListsTravellersInTheDescription(t *testing.T) {
	app := testutil.NewApp(t)
	owner := testutil.CreateUser(t, app, "owner@example.com")
	profile := testutil.CreateRecord(t, app, "traveller_profiles", map[string]any{
		"email": "flyer@example.com", "legalName": "Frequent Flyer", "ownerId": owner.Id,
	})
	trip := testutil.CreateTrip(t, app, owner, map[string]any{"travellers": []string{profile.Id}})
	testutil.CreateRecord(t, app, "activities", map[string]any{
		"name": "Louvre", "address": "Rue de Rivoli",
		"startDate":  "2026-06-02 09:00:00.000Z",
		"trip":       trip.Id,
		"travellers": []string{profile.Id},
	})

	ics, _ := calendarFor(t, app, trip, owner)

	// the serializer folds long lines, so compare without the wrapping
	unfolded := strings.ReplaceAll(ics, "\r\n ", "")
	if !strings.Contains(unfolded, "Travellers: Frequent Flyer") {
		t.Errorf("calendar does not name the travellers\n%s", ics)
	}
}

func TestCalendarLeavesOutTravellersTheUserCannotSee(t *testing.T) {
	app := testutil.NewApp(t)
	owner := testutil.CreateUser(t, app, "owner@example.com")
	collaborator := testutil.CreateUser(t, app, "collaborator@example.com")
	hidden := testutil.CreateRecord(t, app, "traveller_profiles", map[string]any{
		"email": "flyer@example.com", "legalName": "Frequent Flyer", "ownerId": owner.Id,
	})
	seen := testutil.CreateRecord(t, app, "traveller_profiles", map[string]any{
		"email": "seen@example.com", "legalName": "Seen Traveler", "ownerId": owner.Id, "managers": []string{collaborator.Id},
	})
	travellers := []string{hidden.Id, seen.Id}
	trip := testutil.CreateTrip(t, app, owner, map[string]any{"travellers": travellers, "collaborators": []string{collaborator.Id}})
	for collection, booking := range map[string]map[string]any{
		"activities": {"name": "Louvre", "address": "Rue de Rivoli", "startDate": "2026-06-02 09:00:00.000Z"},
		"lodgings": {"type": "hotel", "name": "Hotel", "address": "Rue de Rivoli",
			"startDate": "2026-06-01 15:00:00.000Z", "endDate": "2026-06-05 11:00:00.000Z"},
		"transportations": {"type": "train", "origin": "Lille", "destination": "Paris",
			"departureTime": "2026-06-01 10:00:00.000Z", "arrivalTime": "2026-06-01 12:00:00.000Z"},
	} {
		booking["trip"], booking["travellers"] = trip.Id, travellers
		testutil.CreateRecord(t, app, collection, booking)
	}

	ics, _ := calendarFor(t, app, trip, collaborator)

	unfolded := strings.ReplaceAll(strings.ReplaceAll(ics, "\r\n ", ""), "\n ", "")
	if strings.Contains(unfolded, "Frequent Flyer") {
		t.Errorf("calendar names a traveler the user cannot see\n%s", ics)
	}
	if !strings.Contains(unfolded, "Travellers: Seen Traveler") {
		t.Errorf("calendar leaves out a traveler the user can see\n%s", ics)
	}
}

// allTimezonesAvailable tells the UI whether to warn that times may be wrong,
// so it must be false only when an entry is actually missing its timezone.
func TestCalendarReportsMissingTimezones(t *testing.T) {
	cases := []struct {
		name       string
		collection string
		fields     map[string]any
		want       bool
	}{
		{
			name: "activity with a timezone", collection: "activities", want: true,
			fields: map[string]any{"name": "Louvre", "address": "a", "startDate": "2026-06-02 09:00:00.000Z", "metadata": place("Europe/Paris")},
		},
		{
			name: "activity without a timezone", collection: "activities", want: false,
			fields: map[string]any{"name": "Louvre", "address": "a", "startDate": "2026-06-02 09:00:00.000Z"},
		},
		{
			name: "lodging with a timezone", collection: "lodgings", want: true,
			fields: map[string]any{"type": "hotel", "name": "H", "address": "a", "startDate": "2026-06-01 15:00:00.000Z", "endDate": "2026-06-05 11:00:00.000Z", "metadata": place("Europe/Paris")},
		},
		{
			name: "lodging without a timezone", collection: "lodgings", want: false,
			fields: map[string]any{"type": "hotel", "name": "H", "address": "a", "startDate": "2026-06-01 15:00:00.000Z", "endDate": "2026-06-05 11:00:00.000Z"},
		},
		{
			name: "transportation with both timezones", collection: "transportations", want: true,
			fields: map[string]any{"type": "flight", "origin": "JFK", "destination": "CDG",
				"departureTime": "2026-06-01 10:00:00.000Z", "arrivalTime": "2026-06-01 22:00:00.000Z",
				"metadata": map[string]any{
					"origin":      map[string]any{"timezone": "America/New_York"},
					"destination": map[string]any{"timezone": "Europe/Paris"},
				}},
		},
		{
			name: "transportation missing the arrival timezone", collection: "transportations", want: false,
			fields: map[string]any{"type": "flight", "origin": "JFK", "destination": "CDG",
				"departureTime": "2026-06-01 10:00:00.000Z", "arrivalTime": "2026-06-01 22:00:00.000Z",
				"metadata": map[string]any{"origin": map[string]any{"timezone": "America/New_York"}}},
		},
	}

	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			app := testutil.NewApp(t)
			owner := testutil.CreateUser(t, app, "owner@example.com")
			trip := testutil.CreateTrip(t, app, owner, nil)

			fields := map[string]any{"trip": trip.Id}
			for k, v := range c.fields {
				fields[k] = v
			}
			testutil.CreateRecord(t, app, c.collection, fields)

			_, payload := calendarFor(t, app, trip, owner)
			if payload.AllTimezonesAvailable != c.want {
				t.Errorf("allTimezonesAvailable = %v, want %v", payload.AllTimezonesAvailable, c.want)
			}
		})
	}
}

func TestCalendarAppliesTheEntryTimezone(t *testing.T) {
	app := testutil.NewApp(t)
	owner := testutil.CreateUser(t, app, "owner@example.com")
	trip := testutil.CreateTrip(t, app, owner, nil)

	// 09:00 stored for a Paris activity is 09:00 local, which is 07:00 UTC
	testutil.CreateRecord(t, app, "activities", map[string]any{
		"name": "Louvre", "address": "Rue de Rivoli",
		"startDate": "2026-06-02 09:00:00.000Z",
		"trip":      trip.Id,
		"metadata":  place("Europe/Paris"),
	})

	ics, _ := calendarFor(t, app, trip, owner)

	if !strings.Contains(ics, "DTSTART:20260602T070000Z") {
		t.Errorf("the Paris timezone was not applied to the activity start\n%s", ics)
	}
}

// The calendar used to read the zone's offset at the instant the stored local
// time would be in UTC. For a few hours after New York springs forward that
// is still before the change, so the event came out an hour late.
func TestCalendarConvertsTimesNearADaylightSavingChange(t *testing.T) {
	app := testutil.NewApp(t)
	owner := testutil.CreateUser(t, app, "owner@example.com")
	trip := testutil.CreateTrip(t, app, owner, nil)

	// 05:30 on 14 March 2027 in New York is EDT, 09:30 UTC.
	testutil.CreateRecord(t, app, "activities", map[string]any{
		"name": "Early run", "address": "Central Park",
		"startDate": "2027-03-14 05:30:00.000Z",
		"trip":      trip.Id,
		"metadata":  place("America/New_York"),
	})

	ics, _ := calendarFor(t, app, trip, owner)

	if !strings.Contains(ics, "DTSTART:20270314T093000Z") {
		t.Errorf("the start was not converted with the offset in force at that local time\n%s", ics)
	}
}

// A car rental is at the place it is booked for, which the export used to
// ignore because it only looked for an origin and a destination.
func TestCalendarUsesTheZoneOfACarRentalsPlace(t *testing.T) {
	app := testutil.NewApp(t)
	owner := testutil.CreateUser(t, app, "owner@example.com")
	trip := testutil.CreateTrip(t, app, owner, nil)

	testutil.CreateRecord(t, app, "transportations", map[string]any{
		"type": "rental_car", "origin": "CDG", "destination": "CDG",
		"departureTime": "2027-04-10 09:00:00.000Z", "arrivalTime": "2027-04-13 17:00:00.000Z",
		"trip":     trip.Id,
		"metadata": map[string]any{"rentalCompany": "Hertz", "place": map[string]any{"name": "Paris", "timezone": "Europe/Paris"}},
	})

	ics, payload := calendarFor(t, app, trip, owner)

	if !strings.Contains(ics, "DTSTART:20270410T070000Z") || !strings.Contains(ics, "DTEND:20270413T150000Z") {
		t.Errorf("the rental's times were not converted from Paris time\n%s", ics)
	}
	if !payload.AllTimezonesAvailable {
		t.Error("the rental has a zone at each end")
	}
}

// A journey with a zone at only one end keeps its length: both times stay
// floating, rather than pairing an instant with a local time.
func TestCalendarKeepsTheLengthOfAJourneyWithOneKnownZone(t *testing.T) {
	app := testutil.NewApp(t)
	owner := testutil.CreateUser(t, app, "owner@example.com")
	trip := testutil.CreateTrip(t, app, owner, map[string]any{
		"destinations": []map[string]any{{"id": "t", "name": "Tokyo", "timezone": "Asia/Tokyo"}},
	})
	testutil.CreateRecord(t, app, "transportations", map[string]any{
		"type": "train", "origin": "Kyoto Station", "destination": "Tokyo", "trip": trip.Id,
		"departureTime": "2027-01-12 09:00:00.000Z", "arrivalTime": "2027-01-12 11:15:00.000Z",
	})

	ics, payload := calendarFor(t, app, trip, owner)
	if !strings.Contains(ics, "DTSTART:20270112T090000\n") || !strings.Contains(ics, "DTEND:20270112T111500\n") {
		t.Errorf("the journey is not 09:00 to 11:15\n%s", ics)
	}
	if payload.AllTimezonesAvailable {
		t.Error("the departure has no zone")
	}
}

// Without zones, a flight that crosses the date line can arrive before it
// leaves on the clock. An event may not end before it starts.
func TestCalendarNeverEndsAnEventBeforeItStarts(t *testing.T) {
	app := testutil.NewApp(t)
	owner := testutil.CreateUser(t, app, "owner@example.com")
	trip := testutil.CreateTrip(t, app, owner, nil)
	testutil.CreateRecord(t, app, "transportations", map[string]any{
		"type": "flight", "origin": "NRT", "destination": "HNL", "trip": trip.Id,
		"departureTime": "2027-01-12 21:00:00.000Z", "arrivalTime": "2027-01-12 09:00:00.000Z",
	})

	ics, _ := calendarFor(t, app, trip, owner)
	if !strings.Contains(ics, "DTSTART:20270112T210000\n") || strings.Contains(ics, "DTEND:20270112T09") {
		t.Errorf("unexpected flight times\n%s", ics)
	}
}

func TestCalendarGivesACruiseItsShipAndPorts(t *testing.T) {
	app := testutil.NewApp(t)
	owner := testutil.CreateUser(t, app, "owner@example.com")
	trip := testutil.CreateTrip(t, app, owner, nil)
	testutil.CreateRecord(t, app, "transportations", map[string]any{
		"type": "cruise", "origin": "Tampa", "destination": "Tampa",
		"departureTime": "2026-06-01 16:00:00.000Z",
		"arrivalTime":   "2026-06-06 07:00:00.000Z",
		"trip":          trip.Id,
		"metadata": map[string]any{
			"provider": "Example Cruises", "ship": "Aurora", "cabin": "8234",
			"origin":      map[string]any{"timezone": "America/New_York"},
			"destination": map[string]any{"timezone": "America/New_York"},
			"portCalls": []map[string]any{
				{"place": map[string]any{"name": "Roatan"}, "arrival": "2026-06-04T09:00:00Z", "allAboard": "2026-06-05T15:30:00Z", "tender": true},
				{"place": map[string]any{"name": "Cozumel"}, "arrival": "2026-06-03T08:00:00Z", "allAboard": "2026-06-03T16:30:00Z"},
			},
		},
	})

	ics, _ := calendarFor(t, app, trip, owner)
	// Long lines are folded, and new lines in a description are written as \n
	unfolded := strings.NewReplacer(`\n`, "\n", `\,`, ",").Replace(strings.NewReplacer("\r\n ", "", "\n ", "").Replace(ics))

	for _, want := range []string{
		"SUMMARY:Cruise on Aurora from Tampa to Tampa",
		"Provider: Example Cruises",
		"Cabin: 8234",
		"Ports of call (ship time):\n- Wed Jun 3 08:00–16:30 Cozumel\n- Thu Jun 4 09:00 – Fri Jun 5 15:30 Roatan (tender)",
	} {
		if !strings.Contains(unfolded, want) {
			t.Errorf("calendar is missing %q\n%s", want, unfolded)
		}
	}
	// The ports are only in the description: their times are ship time, with no zone
	if count := strings.Count(ics, "BEGIN:VEVENT"); count != 2 {
		t.Errorf("expected the trip and the cruise as events, got %d", count)
	}
}

// A cruise's ports are in the calendar only for those who may have it
func TestCalendarOfACruiseOnlyForThoseWithAccess(t *testing.T) {
	app := testutil.NewApp(t)
	owner := testutil.CreateUser(t, app, "owner@example.com")
	stranger := testutil.CreateUser(t, app, "stranger@example.com")
	former := testutil.CreateUser(t, app, "former@example.com")
	traveller := testutil.CreateUser(t, app, "traveller@example.com")
	profile := testutil.CreateRecord(t, app, "traveller_profiles", map[string]any{
		"email": "traveller@example.com", "legalName": "Tia Traveller", "ownerId": owner.Id,
	})
	trip := testutil.CreateTrip(t, app, owner, map[string]any{"collaborators": []string{former.Id}, "travellers": []string{profile.Id}})
	testutil.CreateRecord(t, app, "transportations", map[string]any{
		"type": "cruise", "origin": "Tampa", "destination": "Tampa", "trip": trip.Id,
		"departureTime": "2026-06-01 16:00:00.000Z", "arrivalTime": "2026-06-06 07:00:00.000Z",
		"metadata": map[string]any{"ship": "Aurora", "portCalls": []map[string]any{
			{"place": map[string]any{"name": "Cozumel"}, "arrival": "2026-06-03T08:00:00Z"},
		}},
	})
	// The collaborator lost access
	trip.Set("collaborators", []string{})
	if err := app.Save(trip); err != nil {
		t.Fatal(err)
	}

	client := testutil.NewClient(t, app)
	for name, test := range map[string]struct {
		user *core.Record
		want int
	}{
		"the owner":                        {owner, http.StatusOK},
		"signed out":                       {nil, http.StatusUnauthorized},
		"a stranger":                       {stranger, http.StatusForbidden},
		"someone who lost access":          {former, http.StatusForbidden},
		"a traveller, who may only read it": {traveller, http.StatusForbidden},
	} {
		t.Run(name, func(t *testing.T) {
			recorder := client.Request(http.MethodPost, "/api/surmai/trip/"+trip.Id+"/calendar", "", test.user)
			if recorder.Code != test.want {
				t.Errorf("status %d, want %d", recorder.Code, test.want)
			}
			if leaked := strings.Contains(testutil.Body(t, recorder), "Cozumel"); leaked {
				t.Error("the answer names a port")
			}
		})
	}
}
