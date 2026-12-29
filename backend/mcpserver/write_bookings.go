package mcpserver

import (
	"backend/datasets"
	"backend/explore"
	"backend/localtime"
	"backend/pois"
	"backend/settings"
	"backend/textmatch"
	"backend/tripdates"
	bt "backend/types"
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/types"
)

// The tools that add bookings. They save what the web app's forms save,
// including the airports and the places, which hold the coordinates and the
// time zones that the map and the itinerary need.

const (
	// a city's airports are looked for this far around it
	airportsWithinKm  = 80
	maxAirportChoices = 12
	// no single flight takes longer, stops included
	longestFlight = 24 * time.Hour
)

// ---- add_flight

type AddFlightInput struct {
	TripId           string  `json:"tripId" jsonschema:"the trip id, from list_trips"`
	From             string  `json:"from,omitempty" jsonschema:"the airport it leaves from, by its IATA code such as SEA. Give the city when the user did not say which airport"`
	To               string  `json:"to,omitempty" jsonschema:"the airport it lands at, in the same way"`
	Departure        string  `json:"departure,omitempty" jsonschema:"when it leaves, as YYYY-MM-DDTHH:MM in the local time there, without a UTC offset. Give only the day when the time is not known"`
	Arrival          string  `json:"arrival,omitempty" jsonschema:"when it lands, in the same form and in the local time there, which can be the next day"`
	FlightNumber     string  `json:"flightNumber,omitempty" jsonschema:"such as BA48"`
	Airline          string  `json:"airline,omitempty" jsonschema:"the airline by name or IATA code. Leave out when the flight number begins with its code"`
	ConfirmationCode string  `json:"confirmationCode,omitempty"`
	Seats            string  `json:"seats,omitempty"`
	Notes            string  `json:"notes,omitempty" jsonschema:"plain text"`
	Link             string  `json:"link,omitempty" jsonschema:"a web address"`
	Amount           float64 `json:"amount,omitempty" jsonschema:"what it costs, which is added to the trip's expenses. Leave out when it is not known"`
	Currency         string  `json:"currency,omitempty" jsonschema:"the ISO 4217 currency code of amount, such as EUR"`
}

type AddFlightOutput struct {
	TripId   string         `json:"tripId"`
	Flight   Transportation `json:"flight"`
	Warnings []string       `json:"warnings,omitempty" jsonschema:"what to tell the user about the flight"`
}

func addFlight(ctx context.Context, c *caller, in AddFlightInput) (AddFlightOutput, error) {
	trip, err := c.writableTrip(in.TripId)
	if err != nil {
		return AddFlightOutput{}, err
	}
	link, cost, err := linkAndCost(in.Link, in.Amount, in.Currency)
	if err != nil {
		return AddFlightOutput{}, err
	}
	if loaded, err := c.hasDataset("airports"); err != nil {
		return AddFlightOutput{}, err
	} else if !loaded {
		return AddFlightOutput{}, errors.New("no flight was added: this Surmai server has no list of airports yet, so the flight would not be on the map or have time zones. " +
			"Tell the user that an administrator has to load the airports on the settings page first, and that you can add the flight after that")
	}

	answer, err := c.formAnswer("no flight was added")
	if err != nil {
		return AddFlightOutput{}, err
	}
	if answer != nil {
		in.From, in.To, in.Departure, in.Arrival = answer.text("from"), answer.text("to"), answer.text("departure"), answer.text("arrival")
	}

	questions := []string{}
	from, err := c.findAirport(ctx, in.From, "leave from", &questions)
	if err != nil {
		return AddFlightOutput{}, err
	}
	to, err := c.findAirport(ctx, in.To, "land at", &questions)
	if err != nil {
		return AddFlightOutput{}, err
	}
	if from.record != nil && to.record != nil && from.record.Id == to.record.Id {
		questions = append(questions, "It leaves from and lands at the same airport. Which one is wrong?")
	}
	times := newBookingTimes(trip, zone(c.user), &questions)
	departure := times.read("leave", in.Departure)
	arrival := times.read("land", in.Arrival)
	if len(questions) == 0 {
		// the clocks at the two airports, not just the local times
		if length, known := journeyLength(from.record.GetString("timezone"), to.record.GetString("timezone"), departure, arrival); known && length <= 0 {
			questions = append(questions, "It lands before it leaves, once the time zones are counted. Is it another day?")
		} else if known && length > longestFlight {
			questions = append(questions, fmt.Sprintf("It would take %d hours. Is it another day?", int(length.Hours())))
		}
	}
	if len(questions) > 0 {
		return AddFlightOutput{}, c.ask("add_flight", "no flight was added", questions, []formField{
			from.field("from", "From"), to.field("to", "To"),
			{name: "departure", title: "Leaves", description: "Local time there, as YYYY-MM-DDTHH:MM", value: in.Departure, required: true},
			{name: "arrival", title: "Lands", description: "Local time there, as YYYY-MM-DDTHH:MM", value: in.Arrival, required: true},
		})
	}

	number := strings.ToUpper(strings.Join(strings.Fields(in.FlightNumber), ""))
	metadata := map[string]any{
		"origin": from.record.FieldsData(), "destination": to.record.FieldsData(), "flightNumber": number,
		"reservation": strings.TrimSpace(in.ConfirmationCode), "seats": strings.TrimSpace(in.Seats), "notes": strings.TrimSpace(in.Notes),
	}
	out := AddFlightOutput{TripId: trip.Id}
	if airline := c.findAirline(in.Airline, number); airline != nil {
		metadata["provider"] = airline.FieldsData()
	} else if in.Airline != "" {
		out.Warnings = append(out.Warnings, fmt.Sprintf("Surmai does not know the airline %q, so the flight was saved without it.", in.Airline))
	}

	fromCode, toCode := from.record.GetString("iataCode"), to.record.GetString("iataCode")
	record, index, err := c.saveBooking(trip, booking{
		collection: "transportations",
		same:       dbx.HashExp{"type": "flight", "origin": fromCode, "destination": toCode, "departureTime": departure.Format(types.DefaultDateLayout)},
		duplicate:  "the trip already has a flight between these airports at this time",
		fields: map[string]any{
			"type": "flight", "origin": fromCode, "destination": toCode, "departureTime": departure, "arrivalTime": arrival,
			"link": link, "metadata": metadata,
		},
		cost: cost, costName: "Flight: " + fromCode + " to " + toCode, category: "transportation", on: departure,
	})
	if err != nil {
		return AddFlightOutput{}, err
	}
	out.Flight = toTransportation(record, index)
	return out, nil
}

// airport is an airport that was found, or the ones it can be.
type airport struct {
	text    string
	record  *core.Record
	choices []string
}

func (a airport) field(name, title string) formField {
	return formField{name: name, title: title, description: "An airport's IATA code, or a city", value: a.text, choices: a.choices, required: true}
}

type airportRow struct {
	Id        string `db:"id"`
	Name      string `db:"name"`
	Code      string `db:"iataCode"`
	Latitude  string `db:"latitude"`
	Longitude string `db:"longitude"`

	far   float64 // from the city, in kilometers
	named bool    // after what was asked for
	rank  int     // what is offered first: those named so, others near the city, bases
}

// isBase tells military airfields, seaplane bases and heliports, which are
// offered after the others.
func isBase(words []string) bool {
	return slices.ContainsFunc([]string{"seaplane", "heliport", "raf", "army", "naval"}, func(word string) bool { return slices.Contains(words, word) }) ||
		slices.Contains(words, "air") && (slices.Contains(words, "base") || slices.Contains(words, "force"))
}

// airportCode finds the code in SEA, and in what is offered to choose from,
// such as London Heathrow Airport (LHR).
var airportCode = regexp.MustCompile(`^(?:.*\()?([A-Za-z]{3})\)?$`)

// findAirport finds an airport by its code, its name or its city, and adds a
// question when it takes one. what is what the flight does there.
func (c *caller) findAirport(ctx context.Context, text, what string, questions *[]string) (airport, error) {
	text = strings.Join(strings.Fields(text), " ")
	if text == "" {
		*questions = append(*questions, fmt.Sprintf("Which airport does it %s?", what))
		return airport{}, nil
	}
	if code := airportCode.FindStringSubmatch(text); code != nil {
		if record, err := c.app.FindFirstRecordByData("airports", "iataCode", strings.ToUpper(code[1])); err == nil {
			return airport{text: airportLabel(record.GetString("name"), record.GetString("iataCode")), record: record}, nil
		}
	}

	var all []airportRow
	if err := c.app.DB().Select("id", "name", "iataCode", "latitude", "longitude").From("airports").
		Where(dbx.Not(dbx.HashExp{"iataCode": ""})).All(&all); err != nil {
		return airport{}, fmt.Errorf("could not search the airports: %w", err)
	}

	// The airports named so, and all those around the city, since many are not
	// named after it
	city, err := c.findDestination(ctx, text)
	if err == nil && len(city.choices) > 0 {
		city, err = c.findDestination(ctx, city.choices[0]) // the best known
	}
	if err != nil {
		return airport{}, err
	}
	cityLat, cityLon, cityKnown := pois.Coordinates(city.place)
	wanted := slices.DeleteFunc(nameWords(text), func(word string) bool { return word == "airport" || word == "international" })
	found := all[:0]
	namedThere, namedElsewhere := false, false
	for _, a := range all {
		lat, latErr := strconv.ParseFloat(a.Latitude, 64)
		lon, lonErr := strconv.ParseFloat(a.Longitude, 64)
		a.far = math.Inf(1)
		if cityKnown && latErr == nil && lonErr == nil {
			a.far = kmBetween(cityLat, cityLon, lat, lon)
		}
		has := nameWords(a.Name)
		named := len(wanted) > 0 && !slices.ContainsFunc(wanted, func(word string) bool { return !slices.Contains(has, word) })
		near := a.far <= airportsWithinKm
		if !named && !near {
			continue
		}
		namedThere, namedElsewhere = namedThere || named && near, namedElsewhere || named && !near
		switch {
		case isBase(has):
			a.rank = 2
		case !named:
			a.rank = 1
		}
		a.named = named
		found = append(found, a)
	}
	if namedElsewhere && !namedThere {
		// It is the name of an airport, not of the city: there is a Heathrow in Florida
		found = slices.DeleteFunc(found, func(a airportRow) bool { return !a.named })
	}
	slices.SortStableFunc(found, func(a, b airportRow) int {
		return cmp.Or(cmp.Compare(a.rank, b.rank), cmp.Compare(a.far, b.far))
	})

	if len(found) == 1 {
		record, err := c.app.FindRecordById("airports", found[0].Id)
		if err != nil {
			return airport{}, fmt.Errorf("could not read the airport: %w", err)
		}
		return airport{text: airportLabel(found[0].Name, found[0].Code), record: record}, nil
	}
	if len(found) == 0 {
		*questions = append(*questions, fmt.Sprintf("Surmai does not know the airport %q. Which airport does it %s? Its IATA code finds it.", text, what))
		return airport{text: text}, nil
	}
	choices := []string{}
	for _, a := range found[:min(len(found), maxAirportChoices)] {
		choices = append(choices, airportLabel(a.Name, a.Code))
	}
	*questions = append(*questions, fmt.Sprintf("Which airport of %q does it %s: %s?", text, what, strings.Join(choices, "; ")))
	return airport{text: text, choices: choices}, nil
}

func airportLabel(name, code string) string { return name + " (" + code + ")" }

func nameWords(name string) []string {
	return strings.FieldsFunc(datasets.SearchText(name), func(r rune) bool { return !unicode.IsLetter(r) && !unicode.IsNumber(r) })
}

func kmBetween(lat1, lon1, lat2, lon2 float64) float64 {
	rad := math.Pi / 180
	h := math.Pow(math.Sin((lat2-lat1)*rad/2), 2) + math.Cos(lat1*rad)*math.Cos(lat2*rad)*math.Pow(math.Sin((lon2-lon1)*rad/2), 2)
	return 2 * 6371 * math.Asin(math.Sqrt(min(h, 1)))
}

// findAirline finds an airline by its name or code, or else by the code that a
// flight number begins with.
func (c *caller) findAirline(airline, flightNumber string) *core.Record {
	name := strings.TrimSpace(airline)
	code := strings.ToUpper(name)
	if name == "" {
		if len(flightNumber) < 3 {
			return nil
		}
		code = flightNumber[:2]
	}
	if record, err := c.app.FindFirstRecordByData("airlines", "code", code); err == nil {
		return record
	}
	if name == "" {
		return nil
	}
	record, err := c.app.FindFirstRecordByFilter("airlines", "name:lower = {:name}", dbx.Params{"name": strings.ToLower(name)})
	if err != nil {
		return nil
	}
	return record
}

// journeyLength gives how long a journey takes, when the time zones of both
// ends are known.
func journeyLength(fromZone, toZone string, departure, arrival time.Time) (time.Duration, bool) {
	from, fromKnown := localtime.Location(fromZone)
	to, toKnown := localtime.Location(toZone)
	if !fromKnown || !toKnown {
		return 0, false
	}
	moment := func(local time.Time, loc *time.Location) time.Time {
		return time.Date(local.Year(), local.Month(), local.Day(), local.Hour(), local.Minute(), 0, 0, loc)
	}
	return moment(arrival, to).Sub(moment(departure, from)), true
}

// ---- add_lodging

// LodgingTypes are the kinds of lodging the web app has.
var LodgingTypes = []string{"hotel", "home", "vacation_rental", "camp_site"}

type AddLodgingInput struct {
	TripId           string  `json:"tripId" jsonschema:"the trip id, from list_trips"`
	Name             string  `json:"name" jsonschema:"the name of the hotel or other place to stay"`
	Type             string  `json:"type,omitempty" jsonschema:"hotel, home, vacation_rental or camp_site. Defaults to hotel"`
	CheckIn          string  `json:"checkIn,omitempty" jsonschema:"as YYYY-MM-DDTHH:MM in the local time there, without a UTC offset. Give only the day when the time is not known"`
	CheckOut         string  `json:"checkOut,omitempty" jsonschema:"in the same form"`
	Destination      string  `json:"destination,omitempty" jsonschema:"the trip destination it is in, by name, which gives it its time zone. Leave out when the trip has only one"`
	Address          string  `json:"address,omitempty" jsonschema:"only as the user gave it. Without one Surmai looks for the place on its map"`
	ConfirmationCode string  `json:"confirmationCode,omitempty"`
	Notes            string  `json:"notes,omitempty" jsonschema:"plain text"`
	Link             string  `json:"link,omitempty" jsonschema:"a web address"`
	Amount           float64 `json:"amount,omitempty" jsonschema:"what the whole stay costs, which is added to the trip's expenses. Leave out when it is not known"`
	Currency         string  `json:"currency,omitempty" jsonschema:"the ISO 4217 currency code of amount, such as EUR"`
}

type AddLodgingOutput struct {
	TripId   string   `json:"tripId"`
	Lodging  Lodging  `json:"lodging"`
	Warnings []string `json:"warnings,omitempty" jsonschema:"what to tell the user about the stay"`
}

func planLodging(_ context.Context, c *caller, in AddLodgingInput) (AddLodgingOutput, error) {
	trip, err := c.writableTrip(in.TripId)
	if err != nil {
		return AddLodgingOutput{}, err
	}
	name := strings.Join(strings.Fields(in.Name), " ")
	if name == "" {
		return AddLodgingOutput{}, errors.New("name is required")
	}
	kind := firstOf(strings.ToLower(strings.TrimSpace(in.Type)), "hotel")
	if !slices.Contains(LodgingTypes, kind) {
		return AddLodgingOutput{}, fmt.Errorf("type must be one of %s", strings.Join(LodgingTypes, ", "))
	}
	link, cost, err := linkAndCost(in.Link, in.Amount, in.Currency)
	if err != nil {
		return AddLodgingOutput{}, err
	}

	answer, err := c.formAnswer("no stay was added")
	if err != nil {
		return AddLodgingOutput{}, err
	}
	if answer != nil {
		in.CheckIn, in.CheckOut = answer.text("checkIn"), answer.text("checkOut")
		in.Destination = firstOf(answer.text("destination"), in.Destination)
		in.Address = firstOf(answer.text("address"), in.Address)
	}

	questions := []string{}
	times := newBookingTimes(trip, zone(c.user), &questions)
	checkIn := times.read("begin", in.CheckIn)
	checkOut := times.read("end", in.CheckOut)
	if !checkIn.IsZero() && !checkOut.IsZero() && !checkOut.After(checkIn) {
		questions = append(questions, "The stay ends before it begins. Is it another day?")
	}
	place, placeFields := tripPlace(trip, in.Destination, &questions)
	address := strings.TrimSpace(in.Address)
	if address == "" && place == nil && len(placeFields) == 0 {
		questions = append(questions, "What is its address? The trip has no destinations to go by.")
	}
	if len(questions) > 0 {
		fields := []formField{
			{name: "checkIn", title: "Check-in", description: "Local time there, as YYYY-MM-DDTHH:MM", value: withClock(in.CheckIn, "15:00"), required: true},
			{name: "checkOut", title: "Check-out", description: "Local time there, as YYYY-MM-DDTHH:MM", value: withClock(in.CheckOut, "11:00"), required: true},
		}
		fields = append(fields, placeFields...)
		if place == nil && len(placeFields) == 0 {
			fields = append(fields, formField{name: "address", title: "Address", value: address, required: true})
		}
		return AddLodgingOutput{}, c.ask("add_lodging", "no stay was added", questions, fields)
	}

	metadata := map[string]any{"notes": strings.TrimSpace(in.Notes)}
	out := AddLodgingOutput{TripId: trip.Id}
	if place != nil {
		metadata["place"] = place
		spot := c.findSpot(*place, explore.Question{Text: name, Stays: true})
		if spot != nil {
			address = firstOf(address, spot.Address)
		}
		// a stay needs an address, and the city is one when nothing else is known
		address = firstOf(address, place.Name)
		if spot != nil {
			metadata["location"] = locationOf(spot, address)
		} else if _, _, ok := pois.Coordinates(*place); ok {
			out.Warnings = append(out.Warnings, fmt.Sprintf("Surmai did not find exactly where it is, so the map shows it in the middle of %s. The user can pick its address in Surmai.", place.Name))
		}
	}

	record, index, err := c.saveBooking(trip, booking{
		collection: "lodgings",
		same:       dbx.HashExp{"startDate": checkIn.Format(types.DefaultDateLayout)},
		sameName:   name,
		duplicate:  "the trip already has a stay with this name from this time",
		fields: map[string]any{
			"type": kind, "name": name, "address": address, "startDate": checkIn, "endDate": checkOut,
			"confirmationCode": strings.TrimSpace(in.ConfirmationCode), "link": link, "metadata": metadata,
		},
		cost: cost, costName: "Lodging: " + name, category: "lodging", on: checkIn,
	})
	if err != nil {
		return AddLodgingOutput{}, err
	}
	out.Lodging = toLodging(record, index)
	if out.Lodging.Timezone == "" {
		out.Warnings = append(out.Warnings, noPlaceWarning)
	}
	return out, nil
}

// withClock adds a usual time to a day, for a form to suggest.
func withClock(value, clock string) string {
	value = strings.TrimSpace(value)
	if _, err := time.Parse(dateLayout, value); err == nil {
		return value + "T" + clock
	}
	return value
}

// findSpot looks for something by its name among the places this server keeps
// around a city, and returns it when there is no doubt which it is.
func (c *caller) findSpot(city bt.Destination, question explore.Question) *explore.Suggestion {
	config := settings.FetchPlacesExplorer(c.app)
	lat, lon, ok := pois.Coordinates(city)
	if !config.Enabled || !ok {
		return nil
	}
	question.Hidden, question.Chosen = config.HiddenCategories, city.Id
	question.Near = []explore.Destination{{Id: city.Id, Latitude: lat, Longitude: lon}}
	found, err := pois.Suggest(c.app, c.user.Id, question, time.Now())
	if err != nil {
		// the booking can do without
		c.app.Logger().Warn("Could not look for a place on the map", "error", err)
		return nil
	}
	name := textmatch.Fold(question.Text)
	same := slices.DeleteFunc(slices.Clone(found.Places), func(p explore.Suggestion) bool {
		return textmatch.Fold(p.Name) != name && textmatch.Fold(p.NameEn) != name
	})
	switch {
	case len(same) == 1:
		return &same[0]
	case len(same) == 0 && len(found.Places) == 1:
		return &found.Places[0]
	}
	return nil
}

// locationOf is where a spot is, as the web app keeps it: only with the
// address it goes with.
func locationOf(spot *explore.Suggestion, address string) map[string]any {
	return map[string]any{"id": spot.Id, "name": spot.Name, "latitude": spot.Latitude, "longitude": spot.Longitude, "address": address}
}

// ---- what bookings share

const noPlaceWarning = "Surmai does not know where this is, so it is not on the map and its times have no time zone. " +
	"That works once the trip has a destination that Surmai knows and this is at it, which the user can set in Surmai."

// tripPlace returns the destination of a trip that a booking is at, or nil. It
// adds a question when that is not clear, and gives the field for a form to
// answer it, or to keep an earlier answer.
func tripPlace(trip *core.Record, name string, questions *[]string) (*bt.Destination, []formField) {
	names := destinationNames(trip)
	if len(names) == 0 {
		return nil, nil
	}
	place, err := destinationNamed(trip, name)
	if place == nil {
		question := fmt.Sprintf("Which destination is it in: %s?", strings.Join(names, "; "))
		if err != nil {
			question = fmt.Sprintf("%q is not a destination of the trip. %s", name, question)
		}
		*questions = append(*questions, question)
		return nil, []formField{{name: "destination", title: "Destination", choices: names, required: true}}
	}
	destination := asDestination(place)
	if name == "" {
		return &destination, nil
	}
	return &destination, []formField{{name: "destination", title: "Destination", value: name}}
}

func asDestination(place map[string]any) (destination bt.Destination) {
	encoded, _ := json.Marshal(place)
	_ = json.Unmarshal(encoded, &destination)
	return destination
}

func linkAndCost(link string, amount float64, currency string) (string, map[string]any, error) {
	link, err := webAddress(link)
	if err != nil {
		return "", nil, err
	}
	if amount == 0 && currency == "" {
		return link, nil, nil
	}
	cost, err := costFrom(amount, currency)
	return link, cost, err
}

// bookingTimes reads the times of a booking and keeps them to the trip's days,
// as the web app's forms do. That also catches a wrong year.
type bookingTimes struct {
	first, last time.Time
	questions   *[]string
}

func newBookingTimes(trip *core.Record, loc *time.Location, questions *[]string) bookingTimes {
	first, last, _ := tripdates.Days(trip, loc)
	return bookingTimes{first: first, last: last, questions: questions}
}

// read reads a time, or adds a question about it and returns none. what is
// what the booking does then, such as land.
func (t bookingTimes) read(what, value string) time.Time {
	ask := func(format string, args ...any) time.Time {
		*t.questions = append(*t.questions, fmt.Sprintf(format, args...))
		return time.Time{}
	}
	value = strings.TrimSpace(value)
	if value == "" {
		return ask("When does it %s, in the local time there?", what)
	}
	if _, err := time.Parse(dateLayout, value); err == nil {
		return ask("At what time does it %s on %s, in the local time there?", what, value)
	}
	read, err := parseLocal("the time", value)
	if err != nil {
		return ask("When does it %s? %q is not a local time as YYYY-MM-DDTHH:MM, without a UTC offset.", what, value)
	}
	if !t.first.IsZero() && read.Before(tripdates.Day(t.first)) || !t.last.IsZero() && !read.Before(tripdates.Day(t.last).AddDate(0, 0, 1)) {
		return ask("It would %s on %s, but the trip is from %s to %s. Is the day right? The trip's dates can be changed in Surmai.",
			what, read.Format(dateLayout), dayString(t.first), dayString(t.last))
	}
	return read
}

// booking is what saveBooking saves.
type booking struct {
	collection string
	fields     map[string]any

	// a booking with the same values, and name if there is one, is a duplicate
	same      dbx.HashExp
	sameName  string
	duplicate string

	cost               map[string]any
	costName, category string
	on                 time.Time
}

// saveBooking adds a booking and its expense, or neither. A call that is made
// again, because its answer was lost, does not add them twice.
func (c *caller) saveBooking(trip *core.Record, b booking) (*core.Record, map[string]*core.Record, error) {
	var record *core.Record
	index := map[string]*core.Record{}
	err := c.app.RunInTransaction(func(txApp core.App) error {
		collection, err := txApp.FindCollectionByNameOrId(b.collection)
		if err != nil {
			return err
		}
		existing, err := txApp.FindAllRecords(collection, dbx.HashExp{"trip": trip.Id}, b.same)
		if err != nil {
			return err
		}
		if slices.ContainsFunc(existing, func(r *core.Record) bool {
			return b.sameName == "" || textmatch.Fold(r.GetString("name")) == textmatch.Fold(b.sameName)
		}) {
			return errors.New(b.duplicate)
		}

		record = core.NewRecord(collection)
		record.Load(b.fields)
		record.Set("trip", trip.Id)
		if b.cost != nil {
			expense, err := addCost(txApp, trip, b.costName, b.category, b.on, b.cost)
			if err != nil {
				return err
			}
			record.Set("cost", b.cost)
			record.Set("expenseId", expense.Id)
			index[expense.Id] = expense
		}
		if err := txApp.Save(record); err != nil {
			return fmt.Errorf("could not save it: %w", err)
		}
		return nil
	})
	return record, index, err
}
