package mcpserver_test

import (
	"backend/mcpserver"
	"backend/pois"
	"backend/testutil"
	"fmt"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

// text is what an assistant reads of a result.
func text(result *mcp.CallToolResult) string {
	return result.Content[0].(*mcp.TextContent).Text
}

// ---- times

func TestTimesAsPeopleWriteThem(t *testing.T) {
	s := newWritingServer(t)
	for given, want := range map[string]string{
		"6:30 pm": "18:30", "6pm": "18:00", "6 P.M.": "18:00", "18:30": "18:30", "1830": "18:30", "630pm": "18:30", "6.30 pm": "18:30",
		"12 am": "00:00", "12:15 pm": "12:15", "9:05": "09:05", "18:30:00": "18:30",
		"6": "", "25:00": "", "18:75": "", "13 pm": "", "18:30Z": "", "i dont know": "",
	} {
		result := s.call(tokens["owner"], "add_activity", map[string]any{"tripId": tripId, "name": given, "start": "2096-06-03 " + given})
		record, _ := s.app.FindFirstRecordByData("activities", "name", given)
		switch {
		case want == "" && (!result.isError || !strings.Contains(result.text, "could not read the time")):
			t.Errorf("%q should not be a time, got %s", given, result.raw)
		case want != "" && (record == nil || record.GetString("startDate") != "2096-06-03 "+want+":00.000Z"):
			t.Errorf("%q should be %s, got %s %s", given, want, result.raw, result.text)
		}
	}
}

func TestFormsShowTimesAsTheUserReadsThem(t *testing.T) {
	s := newWritingServer(t)
	owner, _ := s.app.FindRecordById("users", ownerId)
	owner.Set("timeFormat", "12")
	if err := s.app.Save(owner); err != nil {
		t.Fatal(err)
	}
	_, forms := s.callWithForms("add_lodging", map[string]any{"tripId": tripId, "name": "Ritz", "checkIn": "2096-06-02", "checkOut": "2096-06-03"}, &mcp.ElicitResult{Action: "decline"})
	if form := forms[0]; form.Schema.Properties["checkInTime"].Default != "3:00 pm" || !strings.Contains(form.Message, "Those filled in already are only suggestions") ||
		!strings.HasPrefix(form.Message, "Adding your stay at Ritz to the trip \"Paris in June\"\n- What time do you check in on June 2, 2096?\n- What time do you check out on June 3, 2096?\nThe times are local to Paris.") {
		t.Fatalf("unexpected form %s", pretty(form))
	}
}

// A time the user does not know is not made up.
func TestATimeThatIsNotKnown(t *testing.T) {
	s := newBookingServer(t)
	flight := map[string]any{"tripId": tripId, "from": "SEA", "to": "CDG", "departure": "2096-06-01"}
	result, _ := s.callWithForms("add_flight", flight, accept(map[string]any{
		"from": "SEA", "to": "CDG", "departureDay": "2096-06-01", "departureTime": "14:00", "arrivalDay": "2096-06-02", "arrivalTime": "",
	}))
	if !result.IsError || !strings.Contains(text(result), "no flight was added: the user does not know when it lands") || !strings.Contains(text(result), "add_trip_note") {
		t.Fatalf("unexpected result %s", pretty(result))
	}
	s.expectToolError(tokens["owner"], "add_flight", flight, "do not make one up")
	if flights, _ := s.app.FindAllRecords("transportations"); len(flights) != 1 {
		t.Fatalf("no flight should have been added, found %d", len(flights))
	}
}

// ---- flight numbers

// withRoutes has the flight provider know that DL3244 flies from Paris Orly to
// Nice, and AF337 from Seattle to Paris. asked counts the lookups by address.
func withRoutes(t *testing.T, s *testServer) (asked map[string]int) {
	t.Helper()
	asked = map[string]int{}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		asked[r.URL.Path]++
		ends := map[string][2]string{"/v0/callsign/DL3244": {"ORY", "NCE"}, "/v0/callsign/AF337": {"SEA", "CDG"}}[r.URL.Path]
		if ends[0] == "" {
			http.NotFound(w, r)
			return
		}
		_, _ = fmt.Fprintf(w, `{"response":{"flightroute":{"airline":{"name":"Air France"},"origin":{"iata_code":%q,"name":"One"},"destination":{"iata_code":%q,"name":"Two"}}}}`, ends[0], ends[1])
	}))
	t.Cleanup(server.Close)
	testutil.SetSetting(t, s.app, "flight_info_provider", map[string]any{"enabled": true, "provider": "adsbdb", "baseUrl": server.URL})
	return asked
}

func TestAddFlightByItsNumber(t *testing.T) {
	s := newBookingServer(t)
	asked := withRoutes(t, s)

	// the airports come with the number, and so does which one of Paris it is
	for _, args := range []map[string]any{{}, {"from": "Seattle", "to": "Paris"}} {
		args["tripId"], args["flightNumber"], args["confirmed"] = tripId, "AF 337", true
		args["departure"], args["arrival"] = fmt.Sprintf("2096-06-01T1%d:00", len(args)), "2096-06-02T09:00"
		var out mcpserver.FlightOutput
		s.ok(tokens["owner"], "add_flight", args, &out)
		if out.Flight.Origin != "SEA" || out.Flight.Destination != "CDG" || len(out.Warnings) != 0 {
			t.Fatalf("unexpected flight %s", pretty(out))
		}
	}

	wrong := map[string]any{"tripId": tripId, "from": "SEA", "to": "CDG", "flightNumber": "DL3244", "departure": "2096-06-03T14:00", "arrival": "2096-06-04T09:00"}
	s.expectToolError(tokens["owner"], "add_flight", wrong, "DL3244 is listed as a flight from One (ORY) to Two (NCE), not from SEA to CDG. Is the number right?")
	answer := map[string]any{"flightNumber": "DL3244", "from": "SEA", "to": "CDG", "departureDay": "2096-06-03", "departureTime": "14:00", "arrivalDay": "2096-06-04", "arrivalTime": "09:00"}
	kept := map[string]any{"flightNumberCheck": "Yes, keep DL3244"}
	for k, v := range answer {
		kept[k] = v
	}
	// it is asked until there is an answer
	result, forms := s.callWithForms("add_flight", wrong, accept(answer), accept(kept))
	if result.IsError || !strings.Contains(pretty(result.StructuredContent), "DL3244") || len(forms[0].Schema.Properties["flightNumberCheck"].Enum) != 2 {
		t.Fatalf("unexpected result %s after %s", pretty(result), pretty(forms))
	}

	// what is not a flight number is not sent, and one nobody knows is kept
	for i, number := range []string{"../../x", "ZZ9"} {
		var out mcpserver.FlightOutput
		s.ok(tokens["owner"], "add_flight", map[string]any{
			"tripId": tripId, "from": "NCE", "to": "ORY", "flightNumber": number, "departure": fmt.Sprintf("2096-06-0%dT14:00", i+1), "arrival": fmt.Sprintf("2096-06-0%dT15:30", i+1),
		}, &out)
	}
	if len(asked) != 3 || asked["/v0/callsign/ZZ9"] != 1 || asked["/v0/callsign/AF337"] != 1 {
		t.Fatalf("unexpected lookups %v", asked)
	}
}

// Nothing is looked up unless an administrator turned that on.
func TestFlightNumbersStayHereUnlessLookupsAreOn(t *testing.T) {
	s := newBookingServer(t)
	asked := withRoutes(t, s)
	setting, _ := s.app.FindRecordById("surmai_settings", "flight_info_provider")
	var value map[string]any
	_ = setting.UnmarshalJSONField("value", &value)
	value["enabled"] = false
	testutil.SetSetting(t, s.app, "flight_info_provider", value)

	var out mcpserver.FlightOutput
	s.ok(tokens["owner"], "add_flight", map[string]any{"tripId": tripId, "from": "SEA", "to": "CDG", "flightNumber": "DL3244", "departure": "2096-06-01T14:00", "arrival": "2096-06-02T09:00"}, &out)
	if len(asked) != 0 {
		t.Fatalf("unexpected lookups %v", asked)
	}
	// without a number the assistant is told to ask for it
	s.ok(tokens["owner"], "add_flight", map[string]any{"tripId": tripId, "from": "CDG", "to": "SEA", "departure": "2096-06-05T10:30", "arrival": "2096-06-05T11:55"}, &out)
	if len(out.Warnings) != 1 || !strings.Contains(out.Warnings[0], "no flight number") {
		t.Fatalf("unexpected flight %s", pretty(out))
	}
}

// ---- bookings the trip has already

func TestAddFlightAsksWhetherItIsTheSameOne(t *testing.T) {
	s := newBookingServer(t)
	var first mcpserver.FlightOutput
	s.ok(tokens["owner"], "add_flight", map[string]any{"tripId": tripId, "from": "SEA", "to": "CDG", "departure": "2096-06-01T14:00", "arrival": "2096-06-02T09:00", "seats": "12A"}, &first)

	again := map[string]any{"tripId": tripId, "from": "SEA", "to": "CDG", "departure": "2096-06-01", "flightNumber": "AF 337"}
	for _, part := range []string{
		"already has a flight between these airports on June 1, 2096: the one that leaves at 14:00. Is it the same one?",
		"use update_flight with flightId " + first.Flight.Id, "add_flight again with confirmed set to true",
	} {
		s.expectToolError(tokens["owner"], "add_flight", again, part)
	}

	// it is, and its times are kept where the form is left empty
	same := map[string]any{"sameBooking": "Change the one that leaves at 14:00", "flightNumber": "AF337", "from": "SEA", "to": "CDG",
		"departureDay": "2096-06-01", "departureTime": "", "arrivalDay": "2096-06-02", "arrivalTime": "10 am"}
	result, forms := s.callWithForms("add_flight", again, accept(same))
	if result.IsError || !reflect.DeepEqual(forms[0].Schema.Properties["sameBooking"].Enum, []string{"Change the one that leaves at 14:00", "It is another one, so add it"}) {
		t.Fatalf("unexpected result %s after %s", pretty(result), pretty(forms))
	}
	record, _ := s.app.FindRecordById("transportations", first.Flight.Id)
	metadata := metadataOf(t, s, "transportations", first.Flight.Id)
	if record.GetString("departureTime") != "2096-06-01 14:00:00.000Z" || record.GetString("arrivalTime") != "2096-06-02 10:00:00.000Z" ||
		metadata["flightNumber"] != "AF337" || metadata["seats"] != "12A" || metadata["provider"] == nil {
		t.Fatalf("unexpected flight %v %s", record, pretty(metadata))
	}

	// it is another
	other := map[string]any{"sameBooking": "It is another one, so add it", "from": "SEA", "to": "CDG", "departureDay": "2096-06-01", "departureTime": "18:00", "arrivalDay": "2096-06-02", "arrivalTime": "13:00"}
	if result, _ := s.callWithForms("add_flight", again, accept(other)); result.IsError {
		t.Fatalf("add_flight failed: %s", pretty(result))
	}
	if flights, _ := s.app.FindRecordsByFilter("transportations", "origin = 'SEA'", "", 0, 0); len(flights) != 2 {
		t.Fatalf("expected two flights, found %d", len(flights))
	}
}

func TestOtherBookingsAskWhetherTheyAreTheSameOne(t *testing.T) {
	s := newBookingServer(t)
	train := map[string]any{"tripId": tripId, "from": "Paris", "to": "Seattle", "departure": "2096-06-02T10:00", "arrival": "2096-06-02T12:00", "provider": "TGV 1"}
	rental := map[string]any{"tripId": tripId, "company": "Hertz", "pickupLocation": "Gare de Lyon", "pickup": "2096-06-02T09:00", "dropOff": "2096-06-04T18:00"}
	s.ok(tokens["owner"], "add_train", train, nil)
	s.ok(tokens["owner"], "add_car_rental", rental, nil)
	train["departure"], rental["pickup"], rental["company"] = "2096-06-02T11:00", "2096-06-02T10:00", "Sixt"

	for tool, c := range map[string]struct {
		args      map[string]any
		contains  string
		instead   string
		collected string
	}{
		"add_train":      {train, "the one that leaves at 10:00 (TGV 1)", "update_train with trainId", "transportations"},
		"add_car_rental": {rental, "the Hertz car picked up at 09:00", "update_car_rental with rentalId", "transportations"},
		"add_lodging": {map[string]any{"tripId": tripId, "name": "Ritz", "checkIn": "2096-06-01T16:00", "checkOut": "2096-06-03T11:00"},
			"the stay at Hotel Paris from 15:00", "update_lodging with lodgingId " + lodgingId, "lodgings"},
	} {
		s.expectToolError(tokens["owner"], tool, c.args, c.contains)
		s.expectToolError(tokens["owner"], tool, c.args, c.instead)
		before, _ := s.app.CountRecords(c.collected)
		c.args["confirmed"] = true
		s.ok(tokens["owner"], tool, c.args, nil)
		if after, _ := s.app.CountRecords(c.collected); after != before+1 {
			t.Errorf("%s: went from %d to %d", tool, before, after)
		}
	}
}

// ---- changing a booking

func TestUpdateFlight(t *testing.T) {
	s := newBookingServer(t)
	update := func(args map[string]any) (out mcpserver.FlightOutput) {
		t.Helper()
		args["tripId"], args["flightId"] = tripId, transportId
		s.ok(tokens["collaborator"], "update_flight", args, &out)
		return out
	}

	// only what is given changes, on a flight that has no more than the codes of its airports
	out := update(map[string]any{"flightNumber": "af 9", "arrival": "16:45", "amount": 350, "currency": "EUR"})
	want := []mcpserver.Change{
		{Field: "arrival", From: "2096-06-01T15:30", To: "2096-06-01T16:45"}, {Field: "cost", From: "300 EUR", To: "350 EUR"},
		{Field: "flightNumber", From: "AT 123", To: "AF9"}, {Field: "provider", From: "Air Test"},
	}
	if !reflect.DeepEqual(out.Changes, want) || out.Flight.Id != transportId || out.Flight.Origin != "JFK" || out.Flight.Departure != "2096-06-01T08:00" {
		t.Fatalf("unexpected changes %s", pretty(out))
	}
	metadata := metadataOf(t, s, "transportations", transportId)
	if provider, _ := metadata["provider"].(map[string]any); provider["name"] != "Air France" || metadata["trip"] != "internal" {
		t.Fatalf("unexpected metadata %s", pretty(metadata))
	}
	if expense, _ := s.app.FindRecordById("trip_expenses", expenseId); !strings.Contains(expense.GetString("cost"), "350") || expense.GetString("name") != "Flight tickets" {
		t.Fatalf("the expense it has should have changed, got %v", expense)
	}
	if again := update(map[string]any{"flightNumber": "AF9"}); len(again.Changes) != 0 || !strings.Contains(again.Warnings[0], "Nothing was different") {
		t.Fatalf("unexpected changes %s", pretty(again))
	}

	// another airport comes with its place and time zone
	out = update(map[string]any{"from": "Seattle", "arrival": "2096-06-02T03:30"})
	if out.Flight.OriginTimezone != "America/Los_Angeles" || placeName(metadataOf(t, s, "transportations", transportId), "origin") != "Seattle–Tacoma International Airport" {
		t.Fatalf("unexpected flight %s", pretty(out))
	}

	for contains, args := range map[string]map[string]any{
		"lands before it leaves":              {"arrival": "2096-06-01T16:00"},
		"June 9, 2096 is not within the trip": {"departure": "2096-06-09T08:00"},
		"the flight was not changed yet":      {"to": "Paris"},
	} {
		args["tripId"], args["flightId"] = tripId, transportId
		s.expectToolError(tokens["owner"], "update_flight", args, contains)
	}

	// a form has what the flight has
	result, forms := s.callWithForms("update_flight", map[string]any{"tripId": tripId, "flightId": transportId, "departure": "2096-06-01T8"}, accept(map[string]any{
		"from": "SEA", "to": "CDG", "flightNumber": "AF9", "departureDay": "2096-06-01", "departureTime": "8 am", "arrivalDay": "2096-06-02", "arrivalTime": "03:30", "confirmationCode": "XK42",
	}))
	if result.IsError || !strings.HasPrefix(forms[0].Message, "Changing your flight AF9 from SEA to CDG on the trip") || forms[0].Schema.Properties["arrivalTime"].Default != "03:30" {
		t.Fatalf("unexpected result %s after %s", pretty(result), pretty(forms))
	}
	if metadata := metadataOf(t, s, "transportations", transportId); metadata["reservation"] != "XK42" {
		t.Fatalf("unexpected metadata %s", pretty(metadata))
	}
}

func placeName(metadata map[string]any, key string) string {
	place, _ := metadata[key].(map[string]any)
	name, _ := place["name"].(string)
	return name
}

// An id only finds a booking of its kind on its trip.
func TestUpdatesDoNotReachOtherBookings(t *testing.T) {
	s := newBookingServer(t)
	theirs := testutil.CreateRecord(t, s.app, "transportations", map[string]any{
		"trip": strangerTripId, "type": "flight", "origin": strangerSecret, "destination": "CDG", "departureTime": "2096-07-01 08:00:00.000Z", "arrivalTime": "2096-07-01 15:30:00.000Z",
	})
	for _, c := range []struct{ tool, field, id, contains string }{
		{"update_flight", "flightId", theirs.Id, "no such flight on this trip"},
		{"update_flight", "flightId", lodgingId, "no such flight on this trip"},
		{"update_train", "trainId", transportId, "no such train on this trip"},
		{"update_car_rental", "rentalId", transportId, "no such car rental on this trip"},
		{"update_lodging", "lodgingId", "doesnotexist123", "no such stay on this trip"},
	} {
		result := s.call(tokens["owner"], c.tool, map[string]any{"tripId": tripId, c.field: c.id, "notes": "Changed"})
		if !result.isError || !strings.Contains(result.text, c.contains) {
			t.Errorf("%s on %s: unexpected answer %s %s", c.tool, c.id, result.text, result.raw)
		}
		mustNotContain(t, c.tool, result.text+result.raw, strangerSecret)
	}
	for _, id := range []string{theirs.Id, transportId} {
		if record, _ := s.app.FindRecordById("transportations", id); strings.Contains(record.GetString("metadata"), "Changed") {
			t.Errorf("%s was changed", id)
		}
	}
}

func TestUpdateTrain(t *testing.T) {
	s := newBookingServer(t)
	withHotels(t, s)
	s.ok(tokens["owner"], "add_lodging", map[string]any{"tripId": tripId, "name": "Fetch", "checkIn": "2096-06-02T15:00", "checkOut": "2096-06-03T11:00"}, nil)
	if err := pois.Run(s.app, time.Now); err != nil {
		t.Fatal(err)
	}
	var out mcpserver.TrainOutput
	s.ok(tokens["owner"], "add_train", map[string]any{"tripId": tripId, "from": "Paris", "to": "London, United Kingdom", "fromStation": "Gare du Nord", "departure": "2096-06-05T10:00", "arrival": "2096-06-05T10:30", "notes": "Coach 4"}, &out)
	id := out.Train.Id

	out = mcpserver.TrainOutput{}
	s.ok(tokens["owner"], "update_train", map[string]any{"tripId": tripId, "trainId": id, "to": "Seattle", "provider": "TGV", "arrival": "2096-06-05T09:00"}, &out)
	metadata := metadataOf(t, s, "transportations", id)
	location, _ := metadata["originLocation"].(map[string]any)
	if out.Train.Destination != "Seattle" || out.Train.DestinationTimezone != "America/Los_Angeles" || placeName(metadata, "destination") != "Seattle" ||
		location["id"] != "node/11" || metadata["provider"] != "TGV" || metadata["notes"] != "Coach 4" {
		t.Fatalf("unexpected train %s with %s", pretty(out), pretty(metadata))
	}

	// a station does not stay behind when its city changes
	s.ok(tokens["owner"], "update_train", map[string]any{"tripId": tripId, "trainId": id, "from": "Orly", "to": "Paris", "toStation": "Gare du Nord, Paris", "departure": "2096-06-04T10:00"}, &out)
	metadata = metadataOf(t, s, "transportations", id)
	if location, _ := metadata["destinationLocation"].(map[string]any); metadata["originAddress"] != nil || metadata["originLocation"] != nil || location["id"] != "node/11" {
		t.Fatalf("unexpected metadata %s", pretty(metadata))
	}
}

func TestUpdateCarRental(t *testing.T) {
	s := newBookingServer(t)
	var out mcpserver.CarRentalOutput
	s.ok(tokens["owner"], "add_car_rental", map[string]any{"tripId": tripId, "company": "Hertz", "pickupLocation": "Gare de Lyon", "pickup": "2096-06-02T09:00", "dropOff": "2096-06-04T18:00"}, &out)
	id := out.Rental.Id
	s.ok(tokens["owner"], "update_car_rental", map[string]any{"tripId": tripId, "rentalId": id, "pickupLocation": "Orly", "dropOff": "8pm", "amount": 90, "currency": "EUR"}, &out)
	want := []mcpserver.Change{
		{Field: "arrival", From: "2096-06-04T18:00", To: "2096-06-04T20:00"}, {Field: "cost", To: "90 EUR"},
		{Field: "destination", From: "Gare de Lyon", To: "Orly"}, {Field: "origin", From: "Gare de Lyon", To: "Orly"},
	}
	if !reflect.DeepEqual(out.Changes, want) || out.Rental.Details["rentalCompany"] != "Hertz" || out.Rental.OriginTimezone != "Europe/Paris" {
		t.Fatalf("unexpected rental %s", pretty(out))
	}
	s.expectToolError(tokens["owner"], "update_car_rental", map[string]any{"tripId": tripId, "rentalId": id, "dropOff": "2096-06-02T08:00"}, "return the car before you pick it up")
}

func TestUpdateLodging(t *testing.T) {
	s := newBookingServer(t)
	withHotels(t, s)
	var out mcpserver.LodgingOutput
	s.ok(tokens["owner"], "add_lodging", map[string]any{"tripId": tripId, "name": "Regina Louvre", "checkIn": "2096-06-04T15:00", "checkOut": "2096-06-05T11:00"}, &out)
	id := out.Lodging.Id
	if len(out.Warnings) != 1 || !strings.Contains(out.Warnings[0], "still getting its map of Paris") {
		t.Fatalf("unexpected stay %s", pretty(out))
	}
	if err := pois.Run(s.app, time.Now); err != nil {
		t.Fatal(err)
	}
	update := func(args map[string]any) mcpserver.LodgingOutput {
		t.Helper()
		args["tripId"], args["lodgingId"] = tripId, id
		var out mcpserver.LodgingOutput
		s.ok(tokens["owner"], "update_lodging", args, &out)
		return out
	}
	location := func() string {
		at, _ := metadataOf(t, s, "lodgings", id)["location"].(map[string]any)
		found, _ := at["id"].(string)
		return found
	}

	// the map is there now, and the same name finds it
	out = update(map[string]any{"name": "Regina Louvre"})
	if out.Lodging.Address != "2 Place des Pyramides, Paris" || location() != "way/9" || out.PlaceOnMap != "Hôtel Regina Louvre, 2 Place des Pyramides, Paris" {
		t.Fatalf("unexpected stay %s", pretty(out))
	}
	out = update(map[string]any{"checkOut": "10:00"})
	if len(out.Changes) != 1 || out.Changes[0].To != "2096-06-05T10:00" || location() != "way/9" {
		t.Fatalf("unexpected changes %s", pretty(out))
	}
	// another hotel is somewhere else, unless the user gave the address
	if out = update(map[string]any{"name": "Hôtel du Louvre"}); out.Lodging.Address != "1 Place André Malraux, Paris" || location() != "way/10" {
		t.Fatalf("unexpected stay %s", pretty(out))
	}
	if out = update(map[string]any{"address": "12 Rue X"}); out.Lodging.Address != "12 Rue X" {
		t.Fatalf("unexpected stay %s", pretty(out))
	}
	s.ok(tokens["owner"], "update_lodging", map[string]any{"tripId": tripId, "lodgingId": lodgingId, "name": "Hôtel du Louvre"}, &out)
	if out.Lodging.Address != "1 Rue de Rivoli" || out.Lodging.ConfirmationCode != "HP-42" {
		t.Fatalf("the address the user gave should have stayed, got %s", pretty(out))
	}
}

func TestAddLodgingAsksWhichHotel(t *testing.T) {
	s := newBookingServer(t)
	withHotels(t, s)
	s.ok(tokens["owner"], "add_lodging", map[string]any{"tripId": tripId, "name": "Fetch", "checkIn": "2096-06-03T15:00", "checkOut": "2096-06-04T11:00"}, nil)
	if err := pois.Run(s.app, time.Now); err != nil {
		t.Fatal(err)
	}
	args := map[string]any{"tripId": tripId, "name": "Louvre", "checkIn": "2096-06-04T15:00", "checkOut": "2096-06-05T11:00"}
	s.expectToolError(tokens["owner"], "add_lodging", args, `Surmai knows several places called "Louvre" in Paris: Hôtel`)

	const regina = "Hôtel Regina Louvre, 2 Place des Pyramides, Paris"
	answer := map[string]any{"name": "Louvre", "placeOnMap": regina, "checkInDay": "2096-06-04", "checkInTime": "15:00", "checkOutDay": "2096-06-05", "checkOutTime": "11:00"}
	result, forms := s.callWithForms("add_lodging", args, accept(answer))
	if result.IsError || len(forms[0].Schema.Properties["placeOnMap"].Enum) != 3 || !strings.Contains(pretty(result.StructuredContent), `"placeOnMap": "`+regina) {
		t.Fatalf("unexpected result %s after %s", pretty(result), pretty(forms))
	}
	args["placeOnMap"], args["confirmed"], args["checkIn"] = "None of these", true, "2096-06-04T16:00"
	var out mcpserver.LodgingOutput
	s.ok(tokens["owner"], "add_lodging", args, &out)
	if out.Lodging.Address != "Paris" || out.PlaceOnMap != "" || len(out.Warnings) != 1 {
		t.Fatalf("unexpected stay %s", pretty(out))
	}
}
