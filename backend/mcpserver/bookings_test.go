package mcpserver_test

import (
	"backend/datasets"
	"backend/mcpserver"
	"backend/pois"
	"backend/testutil"
	"encoding/json"
	"gazetteer/squares"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"
	"time"
)

// newBookingServer has a trip to Paris from 2096-06-01 to 2096-06-05, and a few
// airports, airlines and places.
func newBookingServer(t *testing.T) *testServer {
	s := newWritingServer(t)
	testutil.LoadPlaces(t, s.app, []datasets.Place{
		{Name: "Paris", StateName: "Île-de-France", CountryName: "France", Latitude: "48.85", Longitude: "2.35", TimeZone: "Europe/Paris"},
		{Name: "Orly", StateName: "Florida", CountryName: "United States", Latitude: "28.5", Longitude: "-81.4", TimeZone: "America/New_York"},
		{Name: "London", StateName: "Westminster", CountryName: "United Kingdom", Latitude: "51.51", Longitude: "-0.13", TimeZone: "Europe/London"},
		{Name: "London", StateName: "Ontario", CountryName: "Canada", Latitude: "42.98", Longitude: "-81.23", TimeZone: "America/Toronto"},
		{Name: "Seattle", StateName: "Washington", CountryName: "United States", Latitude: "47.60", Longitude: "-122.33", TimeZone: "America/Los_Angeles"},
	})
	for _, a := range [][]string{
		{"SEA", "Seattle–Tacoma International Airport", "47.45", "-122.31", "America/Los_Angeles"},
		{"CDG", "Charles de Gaulle International Airport (Paris)", "49.01", "2.55", "Europe/Paris"},
		{"ORY", "Paris-Orly Airport", "48.72", "2.38", "Europe/Paris"},
		{"PRX", "Cox Field (Paris, Texas)", "33.64", "-95.45", "America/Chicago"},
		{"BVA", "Tillé Airport", "49.45", "2.11", "Europe/Paris"}, // near Paris, but not named after it
		{"PSB", "Paris Seaplane Base", "48.85", "2.35", "Europe/Paris"},
		{"NCE", "Nice-Côte d'Azur Airport", "43.66", "7.22", "Europe/Paris"},
		{"MCO", "Orlando International Airport", "28.43", "-81.31", "America/New_York"},
	} {
		testutil.CreateRecord(t, s.app, "airports", map[string]any{"iataCode": a[0], "name": a[1], "latitude": a[2], "longitude": a[3], "timezone": a[4]})
	}
	testutil.CreateRecord(t, s.app, "airlines", map[string]any{"code": "AF", "name": "Air France", "logo": "https://example.com/AF.png"})
	return s
}

func metadataOf(t *testing.T, s *testServer, collection, id string) (metadata map[string]any) {
	t.Helper()
	record, err := s.app.FindRecordById(collection, id)
	if err != nil {
		t.Fatal(err)
	}
	if err := record.UnmarshalJSONField("metadata", &metadata); err != nil {
		t.Fatal(err)
	}
	return metadata
}

func TestAddFlight(t *testing.T) {
	s := newBookingServer(t)
	args := map[string]any{
		"tripId": tripId, "from": "cdg", "to": "Seattle", "departure": "2096-06-05T10:30", "arrival": "2096-06-05T11:55", "flightNumber": "af 338",
		"confirmationCode": "XK42", "seats": "12A", "notes": "Window", "amount": 640, "currency": "eur", "link": "https://example.com/flight",
	}

	var out mcpserver.AddFlightOutput
	s.ok(tokens["collaborator"], "add_flight", args, &out)
	want := mcpserver.Transportation{
		Id: out.Flight.Id, Type: "flight", Origin: "CDG", Destination: "SEA", Departure: "2096-06-05T10:30", Arrival: "2096-06-05T11:55",
		OriginTimezone: "Europe/Paris", DestinationTimezone: "America/Los_Angeles", Cost: &mcpserver.Money{Amount: 640, Currency: "EUR"},
		Link: "https://example.com/flight", Details: map[string]any{"flightNumber": "AF338", "reservation": "XK42", "seats": "12A", "notes": "Window"},
	}
	if !reflect.DeepEqual(out.Flight, want) || len(out.Warnings) != 0 {
		t.Fatalf("unexpected flight %s", pretty(out))
	}

	// with the whole airports and airline, as the web app's form saves them for the map
	metadata := metadataOf(t, s, "transportations", out.Flight.Id)
	origin, _ := metadata["origin"].(map[string]any)
	destination, _ := metadata["destination"].(map[string]any)
	provider, _ := metadata["provider"].(map[string]any)
	if origin["latitude"] != "49.01" || origin["iataCode"] != "CDG" || destination["longitude"] != "-122.31" || provider["name"] != "Air France" {
		t.Fatalf("unexpected metadata %s", pretty(metadata))
	}
	record, _ := s.app.FindRecordById("transportations", out.Flight.Id)
	expense, err := s.app.FindRecordById("trip_expenses", record.GetString("expenseId"))
	if err != nil || expense.GetString("name") != "Flight: CDG to SEA" || expense.GetString("category") != "transportation" || expense.GetString("trip") != tripId {
		t.Fatalf("unexpected expense %v %v", expense, err)
	}

	s.expectToolError(tokens["owner"], "add_flight", args, "already has a flight between these airports at this time")
	if expenses, _ := s.app.FindRecordsByFilter("trip_expenses", "name = 'Flight: CDG to SEA'", "", 0, 0); len(expenses) != 1 {
		t.Fatalf("the cost should be there once, found %d", len(expenses))
	}

	out = mcpserver.AddFlightOutput{}
	s.ok(tokens["owner"], "add_flight", map[string]any{
		"tripId": tripId, "from": "NCE", "to": "Orly", "departure": "2096-06-02T10:30", "arrival": "2096-06-02T12:00", "airline": "Air Nowhere",
	}, &out)
	if out.Flight.Destination != "ORY" || len(out.Warnings) != 1 || !strings.Contains(out.Warnings[0], "Air Nowhere") {
		t.Fatalf("an unknown airline should be mentioned, got %s", pretty(out))
	}
}

func TestAddFlightAsksWhatIsUnclear(t *testing.T) {
	s := newBookingServer(t)
	flight := func(changes map[string]any) map[string]any {
		args := map[string]any{"tripId": tripId, "from": "SEA", "to": "CDG", "departure": "2096-06-01T14:00", "arrival": "2096-06-02T09:00"}
		for k, v := range changes {
			args[k] = v
		}
		return args
	}
	before, _ := s.app.CountRecords("transportations")

	for _, c := range []struct {
		contains string
		changes  map[string]any
	}{
		{"Which airport does it leave from?", map[string]any{"from": ""}},
		{"does not know the airport \"Atlantis\"", map[string]any{"to": "Atlantis"}},
		// named after the city, then near it, then what few people fly to
		{"Paris-Orly Airport (ORY); Charles de Gaulle International Airport (Paris) (CDG); Cox Field (Paris, Texas) (PRX); Tillé Airport (BVA); Paris Seaplane Base (PSB)?", map[string]any{"to": "Paris"}},
		{"same airport", map[string]any{"to": "Seattle, United States"}},
		{"When does it land", map[string]any{"arrival": ""}},
		{"At what time does it leave on 2096-06-01", map[string]any{"departure": "2096-06-01"}},
		{"without a UTC offset", map[string]any{"departure": "2096-06-01T14:00-07:00"}},
		{"the trip is from 2096-06-01 to 2096-06-05", map[string]any{"departure": "2095-06-01T14:00"}},
		// 17:00 in Paris is only an hour after 14:00 in Seattle the day before
		{"lands before it leaves", map[string]any{"arrival": "2096-06-01T17:00"}},
		{"would take 34 hours", map[string]any{"arrival": "2096-06-03T09:00"}},
	} {
		s.expectToolError(tokens["owner"], "add_flight", flight(c.changes), c.contains)
	}
	s.expectToolError(tokens["owner"], "add_flight", flight(map[string]any{"amount": -1, "currency": "EUR"}), "amount must be")
	if after, _ := s.app.CountRecords("transportations"); after != before {
		t.Fatalf("no flight should have been added, went from %d to %d", before, after)
	}

	result, forms := s.callWithForms("add_flight", map[string]any{"tripId": tripId, "from": "Seattle", "to": "Paris", "departure": "2096-06-01"},
		accept(map[string]any{"from": "Seattle–Tacoma International Airport (SEA)", "to": "Paris-Orly Airport (ORY)", "departure": "2096-06-01T14:00", "arrival": "2096-06-02T09:00"}))
	if result.IsError {
		t.Fatalf("add_flight failed: %s", pretty(result))
	}
	fields := forms[0].Schema.Properties
	if len(fields["to"].Enum) != 5 || fields["from"].Default != "Seattle–Tacoma International Airport (SEA)" || fields["departure"].Default != "2096-06-01" {
		t.Fatalf("unexpected form %s", pretty(forms))
	}
	if _, err := s.app.FindFirstRecordByFilter("transportations", "origin = 'SEA' && destination = 'ORY' && departureTimezone = 'America/Los_Angeles'"); err != nil {
		t.Fatalf("the flight should have been added: %v", err)
	}
}

func TestAddFlightNeedsTheAirports(t *testing.T) {
	s := newWritingServer(t)
	s.expectToolError(tokens["owner"], "add_flight", map[string]any{"tripId": tripId, "from": "SEA", "to": "CDG"}, "administrator has to load the airports")
}

// ---- add_lodging

// withHotels has the places explorer know two hotels and a station in Paris.
func withHotels(t *testing.T, s *testServer) {
	t.Helper()
	paris := squares.At(48.85, 2.35)
	content, fingerprint, err := squares.Encode(paris, "2026-12-20T00:00:00Z", []squares.Poi{
		{Id: "way/9", Name: "Hôtel Regina Louvre", Lat: 48.8640, Lon: 2.3323, Tags: []string{"tourism=hotel"}, Address: "2 Place des Pyramides, Paris"},
		{Id: "way/10", Name: "Hôtel du Louvre", Lat: 48.8630, Lon: 2.3360, Tags: []string{"tourism=hotel"}, Address: "1 Place André Malraux, Paris"},
		{Id: "node/11", Name: "Paris Gare du Nord", Lat: 48.8809, Lon: 2.3553, Tags: []string{"railway=station"}, Address: "18 Rue de Dunkerque, Paris"},
	})
	if err != nil {
		t.Fatal(err)
	}
	index, err := (&squares.Index{Version: squares.Version, Updated: "2026-12-20T00:00:00Z", Areas: []string{"planet"},
		Squares: map[string]string{paris.Name(): fingerprint}}).Encode()
	if err != nil {
		t.Fatal(err)
	}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/" + squares.IndexPath:
			_, _ = w.Write(index)
		case "/" + squares.Path(paris.Name(), fingerprint):
			_, _ = w.Write(content)
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(server.Close)
	testutil.SetSetting(t, s.app, "places_explorer", map[string]any{"enabled": true, "source": "gazetteer", "gazetteerUrl": server.URL})
}

func TestAddLodging(t *testing.T) {
	s := newBookingServer(t)
	args := map[string]any{
		"tripId": tripId, "name": "Hotel Regina  Louvre", "checkIn": "2096-06-04T15:00", "checkOut": "2096-06-05T11:00",
		"confirmationCode": "RL-7", "amount": 210, "currency": "EUR", "notes": "Late arrival",
	}

	// without the places explorer it is at the trip's destination
	var out mcpserver.AddLodgingOutput
	s.ok(tokens["collaborator"], "add_lodging", args, &out)
	want := mcpserver.Lodging{
		Id: out.Lodging.Id, Type: "hotel", Name: "Hotel Regina Louvre", Address: "Paris", CheckIn: "2096-06-04T15:00", CheckOut: "2096-06-05T11:00",
		Timezone: "Europe/Paris", ConfirmationCode: "RL-7", Cost: &mcpserver.Money{Amount: 210, Currency: "EUR"}, Details: map[string]any{"notes": "Late arrival"},
	}
	if !reflect.DeepEqual(out.Lodging, want) || len(out.Warnings) != 1 || !strings.Contains(out.Warnings[0], "in the middle of Paris") {
		t.Fatalf("unexpected stay %s", pretty(out))
	}
	metadata := metadataOf(t, s, "lodgings", out.Lodging.Id)
	if place, _ := metadata["place"].(map[string]any); place["latitude"] != "48.85" || metadata["location"] != nil {
		t.Fatalf("unexpected metadata %s", pretty(metadata))
	}
	if expense, err := s.app.FindFirstRecordByData("trip_expenses", "name", "Lodging: Hotel Regina Louvre"); err != nil || expense.GetString("category") != "lodging" {
		t.Fatalf("unexpected expense %v %v", expense, err)
	}
	s.expectToolError(tokens["owner"], "add_lodging", args, "already has a stay with this name")
}

func TestAddLodgingFindsWhereItIs(t *testing.T) {
	s := newBookingServer(t)
	withHotels(t, s)
	stay := func(name, address string) mcpserver.AddLodgingOutput {
		t.Helper()
		var out mcpserver.AddLodgingOutput
		s.ok(tokens["owner"], "add_lodging", map[string]any{
			"tripId": tripId, "name": name, "address": address, "checkIn": "2096-06-04T15:00", "checkOut": "2096-06-05T11:00",
		}, &out)
		return out
	}
	stay("Fetch the places", "")
	if err := pois.Run(s.app, time.Now); err != nil {
		t.Fatal(err)
	}

	for name, want := range map[string]struct{ given, saved, location string }{
		"Hotel Regina Louvre": {"", "2 Place des Pyramides, Paris", "way/9"},
		"Regina Louvre":       {"", "2 Place des Pyramides, Paris", "way/9"}, // only one hotel fits
		"Hôtel du Louvre":     {"By the museum", "By the museum", "way/10"},
		"Louvre":              {"", "Paris", ""}, // either of them
	} {
		out := stay(name, want.given)
		location, _ := metadataOf(t, s, "lodgings", out.Lodging.Id)["location"].(map[string]any)
		id, _ := location["id"].(string)
		// the web app only uses a location that has the address of the stay
		if out.Lodging.Address != want.saved || id != want.location || id != "" && location["address"] != want.saved || (id == "") != (len(out.Warnings) == 1) {
			encoded, _ := json.Marshal(location)
			t.Errorf("%s: unexpected stay %s at %s", name, pretty(out), encoded)
		}
	}
}

func TestAddLodgingAsksWhatIsUnclear(t *testing.T) {
	s := newBookingServer(t)
	stay := func(changes map[string]any) map[string]any {
		args := map[string]any{"tripId": tripId, "name": "Ritz", "checkIn": "2096-06-01T15:00", "checkOut": "2096-06-03T11:00"}
		for k, v := range changes {
			args[k] = v
		}
		return args
	}
	for contains, changes := range map[string]map[string]any{
		"name is required":                          {"name": " "},
		"type must be one of":                       {"type": "castle"},
		"web address":                               {"link": "javascript:alert(1)"},
		"When does it begin":                        {"checkIn": ""},
		"At what time does it end":                  {"checkOut": "2096-06-03"},
		"ends before it begins":                     {"checkOut": "2096-06-01T11:00"},
		"the trip is from 2096-06-01":               {"checkOut": "2096-06-08T11:00"},
		`"Rome" is not a destination of`:            {"destination": "Rome"},
		"Which destination is it in: Paris, France": {"destination": "Rome"},
	} {
		s.expectToolError(tokens["owner"], "add_lodging", stay(changes), contains)
	}

	// a trip to two places, and an answer that is wrong at first
	trip, _ := s.app.FindRecordById("trips", tripId)
	trip.Set("destinations", []map[string]any{
		{"id": "1", "name": "Paris", "countryName": "France", "latitude": "48.85", "longitude": "2.35", "timezone": "Europe/Paris"},
		{"id": "2", "name": "Seattle", "countryName": "United States", "latitude": "47.60", "longitude": "-122.33", "timezone": "America/Los_Angeles"},
	})
	if err := s.app.Save(trip); err != nil {
		t.Fatal(err)
	}
	result, forms := s.callWithForms("add_lodging", map[string]any{"tripId": tripId, "name": "Ritz", "checkIn": "2096-06-01", "checkOut": "2096-06-03", "destination": "Rome"},
		accept(map[string]any{"checkIn": "2096-06-01T15:00", "checkOut": "2096-06-01T11:00", "destination": "Seattle, United States"}),
		accept(map[string]any{"checkIn": "2096-06-01T15:00", "checkOut": "2096-06-03T11:00", "destination": "Seattle, United States"}))
	if result.IsError {
		t.Fatalf("add_lodging failed: %s", pretty(result))
	}
	first, second := forms[0].Schema.Properties, forms[1].Schema.Properties
	if first["checkIn"].Default != "2096-06-01T15:00" || first["checkOut"].Default != "2096-06-03T11:00" || len(first["destination"].Enum) != 2 ||
		second["destination"].Default != "Seattle, United States" {
		t.Fatalf("unexpected forms %s", pretty(forms))
	}
	s.expectToolError(tokens["owner"], "add_lodging", map[string]any{"tripId": pastTripId, "name": "Ritz", "checkIn": "2001-03-01T15:00", "checkOut": "2001-03-03T11:00"}, "What is its address")
	record, err := s.app.FindFirstRecordByData("lodgings", "name", "Ritz")
	if err != nil || record.GetString("timezone") != "America/Los_Angeles" {
		t.Fatalf("unexpected stay %v %v", record, err)
	}
}

// ---- add_train

func TestAddTrain(t *testing.T) {
	s := newBookingServer(t)
	withHotels(t, s)
	args := map[string]any{
		"tripId": tripId, "from": "Paris", "to": "London, United Kingdom", "fromStation": "Gare du Nord", "toStation": "St Pancras",
		// it arrives an hour and a half later: London is an hour behind
		"departure": "2096-06-05T10:00", "arrival": "2096-06-05T10:30", "provider": "Eurostar 9014", "confirmationCode": "TR-5", "amount": 88, "currency": "EUR",
	}
	// the first question about Paris has its places fetched
	s.ok(tokens["owner"], "add_lodging", map[string]any{"tripId": tripId, "name": "Fetch", "checkIn": "2096-06-01T15:00", "checkOut": "2096-06-02T11:00"}, nil)
	if err := pois.Run(s.app, time.Now); err != nil {
		t.Fatal(err)
	}

	var out mcpserver.AddTrainOutput
	s.ok(tokens["collaborator"], "add_train", args, &out)
	want := mcpserver.Transportation{
		Id: out.Train.Id, Type: "train", Origin: "Paris", Destination: "London", Departure: "2096-06-05T10:00", Arrival: "2096-06-05T10:30",
		OriginTimezone: "Europe/Paris", DestinationTimezone: "Europe/London", Cost: &mcpserver.Money{Amount: 88, Currency: "EUR"},
		Details: map[string]any{
			"provider": "Eurostar 9014", "reservation": "TR-5",
			"originAddress": "Paris Gare du Nord, 18 Rue de Dunkerque, Paris", "destinationAddress": "St Pancras",
		},
	}
	// the station in London is not known
	if !reflect.DeepEqual(out.Train, want) || len(out.Warnings) != 1 || !strings.Contains(out.Warnings[0], "in the middle of London") {
		t.Fatalf("unexpected train %s", pretty(out))
	}
	metadata := metadataOf(t, s, "transportations", out.Train.Id)
	origin, _ := metadata["origin"].(map[string]any)
	destination, _ := metadata["destination"].(map[string]any)
	station, _ := metadata["originLocation"].(map[string]any)
	if origin["latitude"] != "48.85" || destination["latitude"] != "51.51" || station["id"] != "node/11" ||
		station["address"] != metadata["originAddress"] || metadata["destinationLocation"] != nil {
		t.Fatalf("unexpected metadata %s", pretty(metadata))
	}
	if expense, err := s.app.FindFirstRecordByData("trip_expenses", "name", "Transportation: Paris -> London"); err != nil || expense.GetString("category") != "transportation" {
		t.Fatalf("unexpected expense %v %v", expense, err)
	}
	s.expectToolError(tokens["owner"], "add_train", args, "already has a train between these places at this time")
}

func TestAddTrainAsksWhatIsUnclear(t *testing.T) {
	s := newBookingServer(t)
	for contains, changes := range map[string]map[string]any{
		"Which city does it leave from":                                {"from": ""},
		"does not know the place \"Atlantis\"":                         {"to": "Atlantis"},
		"London, Westminster, United Kingdom; London, Ontario, Canada": {"to": "London"},
		"between which stations":                                       {"to": "Paris"},
		"At what time does it arrive":                                  {"arrival": "2096-06-05"},
		"arrives before it leaves":                                     {"to": "London, United Kingdom", "arrival": "2096-06-05T08:59"},
		"the trip is from 2096-06-01 to":                               {"departure": "2095-06-05T10:00"},
	} {
		args := map[string]any{"tripId": tripId, "from": "Paris", "to": "Seattle", "departure": "2096-06-05T10:00", "arrival": "2096-06-05T12:00"}
		for k, v := range changes {
			args[k] = v
		}
		s.expectToolError(tokens["owner"], "add_train", args, contains)
	}

	result, forms := s.callWithForms("add_train", map[string]any{"tripId": tripId, "from": "Paris", "to": "London", "toStation": "St Pancras", "departure": "2096-06-05T10:00", "arrival": "2096-06-05T10:30"},
		accept(map[string]any{"from": "Paris", "to": "London, Westminster, United Kingdom", "fromStation": "", "toStation": "St Pancras", "departure": "2096-06-05T10:00", "arrival": "2096-06-05T10:30"}))
	if result.IsError || len(forms[0].Schema.Properties["to"].Enum) != 2 || forms[0].Schema.Properties["toStation"].Default != "St Pancras" {
		t.Fatalf("unexpected result %s after %s", pretty(result), pretty(forms))
	}
}

// The trip's own destinations are enough for a train between them, but other
// cities take the list of places.
func TestAddTrainWithoutThePlaces(t *testing.T) {
	s := newWritingServer(t)
	args := map[string]any{"tripId": tripId, "from": "Paris", "to": "Lyon", "departure": "2096-06-05T10:00", "arrival": "2096-06-05T12:00"}
	s.expectToolError(tokens["owner"], "add_train", args, "administrator has to load the places")
	args["to"], args["fromStation"], args["toStation"] = "Paris", "Gare du Nord", "Gare de Lyon"
	s.ok(tokens["owner"], "add_train", args, nil)
}

// ---- add_car_rental

func TestAddCarRental(t *testing.T) {
	s := newBookingServer(t)
	args := map[string]any{
		"tripId": tripId, "company": "Hertz", "pickupLocation": "Gare de Lyon", "pickup": "2096-06-02T09:00", "dropOff": "2096-06-04T18:00",
		"confirmationCode": "HZ-1", "amount": 150, "currency": "EUR", "notes": "Automatic",
	}
	var out mcpserver.AddCarRentalOutput
	s.ok(tokens["collaborator"], "add_car_rental", args, &out)
	want := mcpserver.Transportation{
		// returned to where it was picked up, when nothing else is said
		Id: out.Rental.Id, Type: "rental_car", Origin: "Gare de Lyon", Destination: "Gare de Lyon", Departure: "2096-06-02T09:00", Arrival: "2096-06-04T18:00",
		OriginTimezone: "Europe/Paris", DestinationTimezone: "Europe/Paris", Cost: &mcpserver.Money{Amount: 150, Currency: "EUR"},
		Details: map[string]any{"rentalCompany": "Hertz", "confirmationCode": "HZ-1", "notes": "Automatic"},
	}
	if !reflect.DeepEqual(out.Rental, want) || len(out.Warnings) != 0 {
		t.Fatalf("unexpected rental %s", pretty(out))
	}
	if place, _ := metadataOf(t, s, "transportations", out.Rental.Id)["place"].(map[string]any); place["name"] != "Paris" || place["latitude"] != "48.85" {
		t.Fatalf("unexpected place %s", pretty(place))
	}
	if expense, err := s.app.FindFirstRecordByData("trip_expenses", "name", "Car Rental: Hertz"); err != nil || expense.GetString("category") != "transportation" {
		t.Fatalf("unexpected expense %v %v", expense, err)
	}
	s.expectToolError(tokens["owner"], "add_car_rental", args, "already has a car rental")

	// a trip without a destination has nothing to put it on the map with
	out = mcpserver.AddCarRentalOutput{}
	s.ok(tokens["owner"], "add_car_rental", map[string]any{"tripId": pastTripId, "company": "Hertz", "pickupLocation": "Termini", "pickup": "2001-03-01T09:00", "dropOff": "2001-03-02T18:00"}, &out)
	if len(out.Warnings) != 1 || !strings.Contains(out.Warnings[0], "no time zone") {
		t.Fatalf("unexpected rental %s", pretty(out))
	}
}

func TestAddCarRentalAsksWhatIsUnclear(t *testing.T) {
	s := newBookingServer(t)
	for contains, changes := range map[string]map[string]any{
		"Which company":                    {"company": " "},
		"Where is the car picked up":       {"pickupLocation": ""},
		"At what time does it begin":       {"pickup": "2096-06-02"},
		"ends before it begins":            {"dropOff": "2096-06-02T08:00"},
		"the trip is from 2096-06-01 to":   {"dropOff": "2096-06-09T08:00"},
		"\"Rome\" is not a destination of": {"destination": "Rome"},
	} {
		args := map[string]any{"tripId": tripId, "company": "Hertz", "pickupLocation": "Gare de Lyon", "pickup": "2096-06-02T09:00", "dropOff": "2096-06-04T18:00"}
		for k, v := range changes {
			args[k] = v
		}
		s.expectToolError(tokens["owner"], "add_car_rental", args, contains)
	}

	result, forms := s.callWithForms("add_car_rental", map[string]any{"tripId": tripId, "pickup": "2096-06-02", "dropOff": "2096-06-04T18:00"},
		accept(map[string]any{"company": "Sixt", "pickupLocation": "Orly", "dropOffLocation": "Gare de Lyon", "pickup": "2096-06-02T09:00", "dropOff": "2096-06-04T18:00"}))
	if result.IsError || !strings.Contains(pretty(result), "Gare de Lyon") || forms[0].Schema.Properties["pickup"].Default != "2096-06-02" {
		t.Fatalf("unexpected result %s after %s", pretty(result), pretty(forms))
	}
}
