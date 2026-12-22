package timezones_test

import (
	"net/http"
	"testing"

	"backend/testutil"
	"backend/timezones"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tests"
)

func TestMain(m *testing.M) { testutil.Main(m) }

func newTrip(t *testing.T, destinations ...map[string]any) (*tests.TestApp, *core.Record) {
	t.Helper()
	app := testutil.NewApp(t)
	owner := testutil.CreateUser(t, app, "owner@example.com")
	if destinations == nil {
		destinations = []map[string]any{}
	}
	trip := testutil.CreateTrip(t, app, owner, map[string]any{"destinations": destinations})
	return app, trip
}

func paris() map[string]any {
	return map[string]any{"id": "p", "name": "Paris", "countryName": "France", "timezone": "Europe/Paris"}
}

func lyon() map[string]any {
	return map[string]any{"id": "l", "name": "Lyon", "countryName": "France", "timezone": "Europe/Paris"}
}

func tokyo() map[string]any {
	return map[string]any{"id": "t", "name": "Tokyo", "countryName": "Japan", "timezone": "Asia/Tokyo"}
}

func reload(t *testing.T, app core.App, record *core.Record) *core.Record {
	t.Helper()
	fresh, err := app.FindRecordById(record.Collection().Name, record.Id)
	if err != nil {
		t.Fatal(err)
	}
	return fresh
}

func expectZone(t *testing.T, record *core.Record, field, zone string, source timezones.Source) {
	t.Helper()
	if got := record.GetString(field); got != zone {
		t.Errorf("%s = %q, want %q", field, got, zone)
	}
	if got := timezones.Sources(record)[field]; got != source {
		t.Errorf("source of %s = %q, want %q", field, got, source)
	}
}

func TestAFlightTakesTheZonesSavedWithItsAirports(t *testing.T) {
	app, trip := newTrip(t)
	flight := testutil.CreateRecord(t, app, "transportations", map[string]any{
		"trip": trip.Id, "type": "flight", "origin": "JFK", "destination": "CDG",
		"departureTime": "2027-04-10 18:00:00.000Z", "arrivalTime": "2027-04-11 07:30:00.000Z",
		"metadata": map[string]any{
			"origin":      map[string]any{"iataCode": "JFK", "timezone": "America/New_York"},
			"destination": map[string]any{"iataCode": "CDG", "timezone": "Europe/Paris"},
		},
	})

	flight = reload(t, app, flight)
	expectZone(t, flight, "departureTimezone", "America/New_York", timezones.Place)
	expectZone(t, flight, "arrivalTimezone", "Europe/Paris", timezones.Place)
	// The times are as entered.
	if got := flight.GetDateTime("departureTime").String(); got != "2027-04-10 18:00:00.000Z" {
		t.Errorf("departureTime = %s", got)
	}
}

func TestAnOldFlightFindsItsZonesInTheAirportList(t *testing.T) {
	app, trip := newTrip(t)
	testutil.CreateRecord(t, app, "airports", map[string]any{"name": "Narita", "iataCode": "NRT", "timezone": "Asia/Tokyo"})
	testutil.CreateRecord(t, app, "airports", map[string]any{"name": "Heathrow", "iataCode": "LHR", "timezone": "Europe/London"})

	// Flights saved before February 2025 have only the airport codes.
	flight := testutil.CreateRecord(t, app, "transportations", map[string]any{
		"trip": trip.Id, "type": "flight", "origin": "lhr", "destination": "NRT",
		"departureTime": "2027-04-10 18:00:00.000Z", "arrivalTime": "2027-04-11 14:00:00.000Z",
	})

	flight = reload(t, app, flight)
	expectZone(t, flight, "departureTimezone", "Europe/London", timezones.Airport)
	expectZone(t, flight, "arrivalTimezone", "Asia/Tokyo", timezones.Airport)
}

func TestAPlaceWithOnlyCoordinatesGetsTheZoneThere(t *testing.T) {
	app, trip := newTrip(t)
	activity := testutil.CreateRecord(t, app, "activities", map[string]any{
		"trip": trip.Id, "name": "Sagrada Família", "address": "Barcelona", "startDate": "2027-04-12 10:00:00.000Z",
		"metadata": map[string]any{"place": map[string]any{"name": "Barcelona", "latitude": "41.4036", "longitude": "2.1744"}},
	})

	expectZone(t, reload(t, app, activity), "timezone", "Europe/Madrid", timezones.Coordinates)
}

func TestABookingNamedAfterADestinationTakesItsZone(t *testing.T) {
	app, trip := newTrip(t, paris(), tokyo())
	// A stay saved before places carried zones has only the name.
	lodging := testutil.CreateRecord(t, app, "lodgings", map[string]any{
		"trip": trip.Id, "type": "hotel", "name": "Hôtel du Temps", "address": "11 Rue de Montholon",
		"startDate": "2027-04-11 15:00:00.000Z", "endDate": "2027-04-14 11:00:00.000Z",
		"metadata": map[string]any{"place": map[string]any{"name": "TOKYO "}},
	})

	expectZone(t, reload(t, app, lodging), "timezone", "Asia/Tokyo", timezones.Destination)
}

func TestABookingOnATripInOneZoneTakesThatZone(t *testing.T) {
	app, trip := newTrip(t, paris(), lyon())
	activity := testutil.CreateRecord(t, app, "activities", map[string]any{
		"trip": trip.Id, "name": "Cooking class", "address": "Somewhere", "startDate": "2027-04-12 10:00:00.000Z",
	})

	expectZone(t, reload(t, app, activity), "timezone", "Europe/Paris", timezones.Destination)
}

func TestNothingIsAssumed(t *testing.T) {
	app, trip := newTrip(t, paris(), tokyo())

	// Destinations in two zones say nothing about an activity with no place.
	activity := testutil.CreateRecord(t, app, "activities", map[string]any{
		"trip": trip.Id, "name": "Cooking class", "address": "Somewhere", "startDate": "2027-04-12 10:00:00.000Z",
	})
	expectZone(t, reload(t, app, activity), "timezone", "", timezones.Unknown)

	// A journey may start or end at home, so a trip's only zone is not used
	// for it, and neither is the owner's profile zone.
	owner := testutil.CreateUser(t, app, "other@example.com")
	oneZoneTrip := testutil.CreateTrip(t, app, owner, map[string]any{"destinations": []map[string]any{paris()}})
	train := testutil.CreateRecord(t, app, "transportations", map[string]any{
		"trip": oneZoneTrip.Id, "type": "train", "origin": "Home", "destination": "Gare du Nord",
		"departureTime": "2027-04-10 08:00:00.000Z", "arrivalTime": "2027-04-10 11:00:00.000Z",
	})
	train = reload(t, app, train)
	expectZone(t, train, "departureTimezone", "", timezones.Unknown)
	expectZone(t, train, "arrivalTimezone", "", timezones.Unknown)
}

func TestACarRentalHasAZoneAtEachEnd(t *testing.T) {
	app, trip := newTrip(t, paris(), tokyo())
	rental := testutil.CreateRecord(t, app, "transportations", map[string]any{
		"trip": trip.Id, "type": "rental_car", "origin": "CDG Terminal 2", "destination": "Lyon Part-Dieu",
		"departureTime": "2027-04-10 09:00:00.000Z", "arrivalTime": "2027-04-13 17:00:00.000Z",
		"metadata": map[string]any{"rentalCompany": "Hertz", "place": paris()},
	})
	rental = reload(t, app, rental)
	expectZone(t, rental, "departureTimezone", "Europe/Paris", timezones.Place)
	expectZone(t, rental, "arrivalTimezone", "Europe/Paris", timezones.Place)

	// Returned in another zone: someone picks the drop-off zone, and it
	// stays when the booking's place changes.
	rental.Set("arrivalTimezone", "Europe/Zurich")
	if err := app.Save(rental); err != nil {
		t.Fatal(err)
	}
	rental = reload(t, app, rental)
	expectZone(t, rental, "arrivalTimezone", "Europe/Zurich", timezones.Picked)

	rental.Set("metadata", map[string]any{"rentalCompany": "Hertz", "place": tokyo()})
	if err := app.Save(rental); err != nil {
		t.Fatal(err)
	}
	rental = reload(t, app, rental)
	expectZone(t, rental, "departureTimezone", "Asia/Tokyo", timezones.Place)
	expectZone(t, rental, "arrivalTimezone", "Europe/Zurich", timezones.Picked)
}

func TestAZoneFollowsItsPlaceWhenTheBookingChanges(t *testing.T) {
	app, trip := newTrip(t)
	flight := testutil.CreateRecord(t, app, "transportations", map[string]any{
		"trip": trip.Id, "type": "flight", "origin": "JFK", "destination": "CDG",
		"departureTime": "2027-04-10 18:00:00.000Z", "arrivalTime": "2027-04-11 07:30:00.000Z",
		"metadata": map[string]any{
			"origin":      map[string]any{"iataCode": "JFK", "timezone": "America/New_York"},
			"destination": map[string]any{"iataCode": "CDG", "timezone": "Europe/Paris"},
		},
	})

	// An older app saves a new destination without knowing about zones.
	flight = reload(t, app, flight)
	flight.Set("destination", "NRT")
	flight.Set("metadata", map[string]any{
		"origin":      map[string]any{"iataCode": "JFK", "timezone": "America/New_York"},
		"destination": map[string]any{"iataCode": "NRT", "timezone": "Asia/Tokyo"},
	})
	if err := app.Save(flight); err != nil {
		t.Fatal(err)
	}
	expectZone(t, reload(t, app, flight), "arrivalTimezone", "Asia/Tokyo", timezones.Place)

	// Saving something else leaves the zones alone.
	flight = reload(t, app, flight)
	flight.Set("link", "https://example.com")
	if err := app.Save(flight); err != nil {
		t.Fatal(err)
	}
	expectZone(t, reload(t, app, flight), "arrivalTimezone", "Asia/Tokyo", timezones.Place)
}

func TestAZoneGivenWithoutASourceCountsAsPicked(t *testing.T) {
	app, trip := newTrip(t)
	activity := testutil.CreateRecord(t, app, "activities", map[string]any{
		"trip": trip.Id, "name": "Concert", "address": "Wigmore Hall", "startDate": "2027-04-12 19:30:00.000Z",
		"timezone": "Europe/London",
	})
	expectZone(t, reload(t, app, activity), "timezone", "Europe/London", timezones.Picked)
}

func TestTheZonesOfATripsBookingsFollowItsDestinations(t *testing.T) {
	app, trip := newTrip(t, paris())
	activity := testutil.CreateRecord(t, app, "activities", map[string]any{
		"trip": trip.Id, "name": "Cooking class", "address": "Somewhere", "startDate": "2027-04-12 10:00:00.000Z",
	})
	before := reload(t, app, activity)
	expectZone(t, before, "timezone", "Europe/Paris", timezones.Destination)

	trip = reload(t, app, trip)
	trip.Set("destinations", []map[string]any{tokyo()})
	if err := app.Save(trip); err != nil {
		t.Fatal(err)
	}

	after := reload(t, app, activity)
	expectZone(t, after, "timezone", "Asia/Tokyo", timezones.Destination)
	if after.GetString("updated") != before.GetString("updated") {
		t.Error("working out a zone should not count as a change to the booking")
	}
}

// legacy turns a booking back into one saved before Surmai kept zones.
func legacy(t *testing.T, app core.App, record *core.Record) {
	t.Helper()
	params := dbx.Params{"timezoneSource": nil}
	for _, field := range timezones.Fields(record.Collection().Name) {
		params[field] = ""
	}
	if _, err := app.DB().Update(record.Collection().Name, params, dbx.HashExp{"id": record.Id}).Execute(); err != nil {
		t.Fatal(err)
	}
}

func TestBackfill(t *testing.T) {
	app, trip := newTrip(t, paris(), tokyo())
	testutil.CreateRecord(t, app, "airports", map[string]any{"name": "Narita", "iataCode": "NRT", "timezone": "Asia/Tokyo"})

	flight := testutil.CreateRecord(t, app, "transportations", map[string]any{
		"trip": trip.Id, "type": "flight", "origin": "CDG", "destination": "NRT",
		"departureTime": "2027-04-14 13:00:00.000Z", "arrivalTime": "2027-04-15 09:00:00.000Z",
		"metadata": map[string]any{"origin": map[string]any{"iataCode": "CDG", "timezone": "Europe/Paris"}},
	})
	stay := testutil.CreateRecord(t, app, "lodgings", map[string]any{
		"trip": trip.Id, "type": "hotel", "name": "Park Hyatt", "address": "Shinjuku",
		"startDate": "2027-04-15 15:00:00.000Z", "endDate": "2027-04-18 11:00:00.000Z",
	})
	picked := testutil.CreateRecord(t, app, "activities", map[string]any{
		"trip": trip.Id, "name": "Concert", "address": "Suntory Hall", "startDate": "2027-04-16 19:00:00.000Z",
		"timezone": "Asia/Tokyo",
	})
	for _, record := range []*core.Record{flight, stay} {
		legacy(t, app, record)
	}
	before := map[string]*core.Record{}
	for _, record := range []*core.Record{flight, stay, picked} {
		before[record.Id] = reload(t, app, record)
	}

	report, err := timezones.Backfill(app, testutil.TimezoneFinder(), true)
	if err != nil {
		t.Fatal(err)
	}
	if report.Checked["transportations"] != 1 || report.Checked["lodgings"] != 1 || report.Checked["activities"] != 0 {
		t.Errorf("checked = %v", report.Checked)
	}
	if report.Found["transportations.departureTimezone"][timezones.Place] != 1 ||
		report.Found["transportations.arrivalTimezone"][timezones.Airport] != 1 {
		t.Errorf("found = %v", report.Found)
	}
	// Paris and Tokyo are in different zones and the stay names neither.
	if len(report.Unknown["lodgings"]) != 1 {
		t.Errorf("unknown = %v", report.Unknown)
	}
	if reload(t, app, flight).GetString("departureTimezone") != "" {
		t.Fatal("a dry run changed a booking")
	}

	if _, err := timezones.Backfill(app, testutil.TimezoneFinder(), false); err != nil {
		t.Fatal(err)
	}
	after := reload(t, app, flight)
	expectZone(t, after, "departureTimezone", "Europe/Paris", timezones.Place)
	expectZone(t, after, "arrivalTimezone", "Asia/Tokyo", timezones.Airport)
	expectZone(t, reload(t, app, stay), "timezone", "", timezones.Unknown)
	expectZone(t, reload(t, app, picked), "timezone", "Asia/Tokyo", timezones.Picked)

	// Nothing but the zone fields changed.
	for id, old := range before {
		now := reload(t, app, old)
		for _, field := range []string{"departureTime", "arrivalTime", "startDate", "endDate", "updated", "metadata", "name"} {
			if now.Collection().Fields.GetByName(field) == nil {
				continue
			}
			if now.GetString(field) != old.GetString(field) {
				t.Errorf("backfill changed %s of %s from %q to %q", field, id, old.GetString(field), now.GetString(field))
			}
		}
	}

	// A second run finds nothing to do.
	again, err := timezones.Backfill(app, testutil.TimezoneFinder(), false)
	if err != nil {
		t.Fatal(err)
	}
	if len(again.Checked) != 0 {
		t.Errorf("a second run checked %v", again.Checked)
	}
}

func TestTheServerBackfillsBeforeServing(t *testing.T) {
	app, trip := newTrip(t, paris())
	activity := testutil.CreateRecord(t, app, "activities", map[string]any{
		"trip": trip.Id, "name": "Cooking class", "address": "Somewhere", "startDate": "2027-04-12 10:00:00.000Z",
	})
	legacy(t, app, activity)

	// Building a client serves the app.
	testutil.NewClient(t, app)

	expectZone(t, reload(t, app, activity), "timezone", "Europe/Paris", timezones.Destination)
}

// Zones that came with an archive are not lost on an instance without the
// airport list when the trip's destinations change: they do not depend on
// the destinations, and nothing better is known.
func TestAnImportedZoneSurvivesANewDestination(t *testing.T) {
	app, trip := newTrip(t)
	flight := testutil.CreateRecord(t, app, "transportations", map[string]any{
		"trip": trip.Id, "type": "flight", "origin": "JFK", "destination": "CDG",
		"departureTime": "2027-01-12 09:00:00.000Z", "arrivalTime": "2027-01-12 21:15:00.000Z",
		"departureTimezone": "America/New_York", "arrivalTimezone": "Europe/Paris",
		"timezoneSource": map[string]any{"departureTimezone": "airport", "arrivalTimezone": "airport"},
	})

	trip = reload(t, app, trip)
	trip.Set("destinations", []map[string]any{lyon()})
	if err := app.Save(trip); err != nil {
		t.Fatal(err)
	}
	flight = reload(t, app, flight)
	expectZone(t, flight, "departureTimezone", "America/New_York", timezones.Airport)
	expectZone(t, flight, "arrivalTimezone", "Europe/Paris", timezones.Airport)

	// Changing one end works that end out again and leaves the other alone
	flight.Set("destination", "XXX")
	if err := app.Save(flight); err != nil {
		t.Fatal(err)
	}
	flight = reload(t, app, flight)
	expectZone(t, flight, "departureTimezone", "America/New_York", timezones.Airport)
	expectZone(t, flight, "arrivalTimezone", "", timezones.Unknown)
}

// Clearing a zone, or sending something that is not one, is not a choice.
func TestOnlyAValidZoneCountsAsPicked(t *testing.T) {
	app, trip := newTrip(t, paris())
	activity := testutil.CreateRecord(t, app, "activities", map[string]any{
		"trip": trip.Id, "name": "Cooking class", "address": "Somewhere", "startDate": "2027-04-12 10:00:00.000Z",
		"timezone": "Not/AZone",
	})
	expectZone(t, reload(t, app, activity), "timezone", "Europe/Paris", timezones.Destination)

	for _, step := range []struct {
		set, zone string
		source    timezones.Source
	}{
		{"Europe/London", "Europe/London", timezones.Picked},
		{"", "Europe/Paris", timezones.Destination},
		{"nonsense", "Europe/Paris", timezones.Destination},
	} {
		activity = reload(t, app, activity)
		activity.Set("timezone", step.set)
		if err := app.Save(activity); err != nil {
			t.Fatal(err)
		}
		expectZone(t, reload(t, app, activity), "timezone", step.zone, step.source)
	}

	// Nor is a source Surmai does not know
	activity = reload(t, app, activity)
	activity.Set("timezoneSource", map[string]any{"timezone": "zzz"})
	if err := app.Save(activity); err != nil {
		t.Fatal(err)
	}
	if got := timezones.Sources(reload(t, app, activity))["timezone"]; got == "zzz" {
		t.Errorf("source = %s", got)
	}
}

// One booking that cannot be saved does not keep the rest from their zones.
func TestBackfillCarriesOnAfterAFailure(t *testing.T) {
	app, trip := newTrip(t, paris())
	var bookings []*core.Record
	for _, name := range []string{"First", "Broken", "Last"} {
		booking := testutil.CreateRecord(t, app, "activities", map[string]any{
			"trip": trip.Id, "name": name, "address": "Somewhere", "startDate": "2027-04-12 10:00:00.000Z",
		})
		legacy(t, app, booking)
		bookings = append(bookings, booking)
	}
	if _, err := app.DB().NewQuery(`CREATE TRIGGER broken BEFORE UPDATE ON activities WHEN OLD.name = 'Broken'
		BEGIN SELECT RAISE(FAIL, 'broken'); END`).Execute(); err != nil {
		t.Fatal(err)
	}

	report, err := timezones.Backfill(app, testutil.TimezoneFinder(), false)
	if err != nil {
		t.Fatal(err)
	}
	if report.Failed != 1 {
		t.Errorf("failed = %d, want 1", report.Failed)
	}
	expectZone(t, reload(t, app, bookings[0]), "timezone", "Europe/Paris", timezones.Destination)
	expectZone(t, reload(t, app, bookings[2]), "timezone", "Europe/Paris", timezones.Destination)
}

// Sending the zone Surmai worked out says that it is right, so it is kept from
// then on. Sending it back along with its source, or saving something else,
// does not.
func TestSendingAZoneConfirmsIt(t *testing.T) {
	app, trip := newTrip(t, paris())
	owner, err := app.FindRecordById("users", trip.GetString("ownerId"))
	if err != nil {
		t.Fatal(err)
	}
	client := testutil.NewClient(t, app)

	for _, tc := range []struct {
		body   string
		source timezones.Source
	}{
		{`{"timezone":"Europe/Paris"}`, timezones.Picked},
		{`{"timezone":"Europe/Paris","timezoneSource":{"timezone":"destination"}}`, timezones.Destination},
		{`{"description":"Bring an apron"}`, timezones.Destination},
		{`{"timezone":""}`, timezones.Destination},
	} {
		activity := testutil.CreateRecord(t, app, "activities", map[string]any{
			"trip": trip.Id, "name": "Cooking class", "address": "Somewhere", "startDate": "2027-04-12 10:00:00.000Z",
		})
		expectZone(t, reload(t, app, activity), "timezone", "Europe/Paris", timezones.Destination)

		recorder := client.Request(http.MethodPatch, "/api/collections/activities/records/"+activity.Id, tc.body, owner)
		if recorder.Code != http.StatusOK {
			t.Fatalf("%s returned %d: %s", tc.body, recorder.Code, testutil.Body(t, recorder))
		}
		expectZone(t, reload(t, app, activity), "timezone", "Europe/Paris", tc.source)
	}

	// The save route the forms use
	activity := testutil.CreateRecord(t, app, "activities", map[string]any{
		"trip": trip.Id, "name": "Wine tasting", "address": "Somewhere", "startDate": "2027-04-12 10:00:00.000Z",
	})
	recorder := client.RequestMultipart(http.MethodPost, "/api/surmai/trip/"+trip.Id+"/save-activity", testutil.Multipart{
		Values: map[string]string{"payload": `{"entityId":"` + activity.Id + `","entityData":{"timezone":"Europe/Paris"}}`},
	}, owner)
	if recorder.Code != http.StatusOK {
		t.Fatalf("save-activity returned %d: %s", recorder.Code, testutil.Body(t, recorder))
	}
	expectZone(t, reload(t, app, activity), "timezone", "Europe/Paris", timezones.Picked)
}
