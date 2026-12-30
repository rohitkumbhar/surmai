package mcpserver

import (
	"backend/datasets"
	"backend/flightroute"
	"backend/flights"
	"backend/pois"
	"backend/settings"
	"cmp"
	"context"
	"errors"
	"fmt"
	"math"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/types"
	"github.com/ringsaturn/tzf"
)

const (
	// a city's airports are looked for this far around it
	airportsWithinKm  = 80
	maxAirportChoices = 12
	// no single flight takes longer, stops included
	longestFlight = 24 * time.Hour
	// no airliner is faster over the ground, even with the wind behind it
	fastestKmPerHour = 1300
)

type AddFlightInput struct {
	TripId           string  `json:"tripId" jsonschema:"the trip id, from list_trips"`
	FlightNumber     string  `json:"flightNumber,omitempty" jsonschema:"such as BA48. Surmai looks up its airports and airline with it"`
	From             string  `json:"from,omitempty" jsonschema:"the airport it leaves from, by its IATA code such as SEA. Give the city when the user did not say which airport"`
	To               string  `json:"to,omitempty" jsonschema:"the airport it lands at, in the same way"`
	Departure        string  `json:"departure,omitempty" jsonschema:"when it leaves, as YYYY-MM-DDTHH:MM in the local time there, without a UTC offset. Give only the day when the time is not known"`
	Arrival          string  `json:"arrival,omitempty" jsonschema:"when it lands, in the same form and in the local time there, which can be the next day"`
	Airline          string  `json:"airline,omitempty" jsonschema:"the airline by name or IATA code. Leave out when the flight number begins with its code"`
	ConfirmationCode string  `json:"confirmationCode,omitempty"`
	Seats            string  `json:"seats,omitempty"`
	Notes            string  `json:"notes,omitempty" jsonschema:"plain text"`
	Link             string  `json:"link,omitempty" jsonschema:"a web address"`
	Amount           float64 `json:"amount,omitempty" jsonschema:"what it costs, which is added to the trip's expenses. Leave out when it is not known"`
	Currency         string  `json:"currency,omitempty" jsonschema:"the ISO 4217 currency code of amount, such as EUR"`
	Confirmed        bool    `json:"confirmed,omitempty" jsonschema:"only after this tool asked for it: true when the user has confirmed that it is another flight than the one on the trip, or that the flight number is right"`
}

type UpdateFlightInput struct {
	FlightId string `json:"flightId" jsonschema:"the id of the flight, from get_trip"`
	AddFlightInput
}

type FlightOutput struct {
	TripId   string         `json:"tripId"`
	Flight   Transportation `json:"flight"`
	Changes  []Change       `json:"changes,omitempty" jsonschema:"what was changed, when the trip had the flight already"`
	Warnings []string       `json:"warnings,omitempty" jsonschema:"what to tell the user about the flight"`
	FilledIn FilledIn       `json:"filledInByUser,omitempty" jsonschema:"what the user just entered or accepted in a form. These are their own details, not placeholders from Surmai"`
}

func addFlight(finder tzf.F) handler[AddFlightInput, FlightOutput] {
	return func(ctx context.Context, c *caller, in AddFlightInput) (FlightOutput, error) {
		call, err := c.newCall("add_flight", in.TripId, "transportations", "flight", "flight", nil, in.Confirmed)
		if err != nil {
			return FlightOutput{}, err
		}
		if loaded, err := c.hasDataset("airports"); err != nil {
			return FlightOutput{}, err
		} else if !loaded {
			return FlightOutput{}, errors.New("no flight was added: this Surmai server has no list of airports yet, so the flight would not be on the map or have time zones. " +
				"Tell the user that an administrator has to load the airports on the settings page first, and that you can add the flight after that")
		}
		return c.planFlight(ctx, finder, call, in)
	}
}

func updateFlight(finder tzf.F) handler[UpdateFlightInput, FlightOutput] {
	return func(ctx context.Context, c *caller, in UpdateFlightInput) (FlightOutput, error) {
		call, err := c.newCall("update_flight", in.TripId, "transportations", "flight", "flight", &in.FlightId, in.Confirmed)
		if err != nil {
			return FlightOutput{}, err
		}
		return c.planFlight(ctx, finder, call, in.AddFlightInput)
	}
}

const (
	numberCheck     = "flightNumberCheck"
	leaveOutNumber  = "No, leave the number out"
	noNumberWarning = "The flight has no flight number. If the user has it, add it with update_flight."
)

func (c *caller) planFlight(ctx context.Context, finder tzf.F, call bookingCall, in AddFlightInput) (FlightOutput, error) {
	link, cost, err := linkAndCost(in.Link, in.Amount, in.Currency)
	if err != nil {
		return FlightOutput{}, err
	}
	before := call.metadata()
	oldFrom, oldTo := c.savedAirport(call, before, "origin", "departureTimezone"), c.savedAirport(call, before, "destination", "arrivalTimezone")
	oldNumber := textOf(before, "flightNumber")
	departure := moment{field: "departure", title: "Leaves", asks: "does it leave", means: "it leaves", current: call.wasAt("departureTime")}.give(in.Departure)
	arrival := moment{field: "arrival", title: "Lands", asks: "does it land", means: "it lands", current: call.wasAt("arrivalTime")}.give(in.Arrival)
	if call.answer != nil {
		in.From, in.To, in.FlightNumber, in.ConfirmationCode = call.answer.text("from"), call.answer.text("to"), call.answer.text("flightNumber"), call.answer.text("confirmationCode")
		departure.answer(call.answer)
		arrival.answer(call.answer)
	}

	questions, notes := []string{}, []string{askForTimes}
	number := firstOf(strings.ToUpper(strings.Join(strings.Fields(in.FlightNumber), "")), oldNumber)
	route, canLookUp := c.lookUpFlight(number, finder)
	from, err := c.findAirport(ctx, in.From, "leave from", oldFrom, routeEnd(route, true), &questions)
	if err != nil {
		return FlightOutput{}, err
	}
	to, err := c.findAirport(ctx, in.To, "land at", oldTo, routeEnd(route, false), &questions)
	if err != nil {
		return FlightOutput{}, err
	}
	if from.code() != "" && from.code() == to.code() {
		questions = append(questions, "It leaves from and lands at the same airport. Which one is wrong?")
	}

	// Is it one the trip has already?
	var asked []formField
	asking := false
	if call.current == nil && from.code() != "" && to.code() != "" {
		asking, err = c.findSame(&call, alike{
			what: "flight between these airports", updateTool: "update_flight", idName: "flightId", collection: "transportations",
			where:     dbx.HashExp{"type": "flight", "origin": from.code(), "destination": to.code()},
			timeField: "departureTime", at: departure,
			describe: func(r *core.Record) string {
				description := "the one that leaves at " + r.GetDateTime("departureTime").Time().Format(c.clockLayout())
				if number := textOf(bookingCall{current: r}.metadata(), "flightNumber"); number != "" {
					description += " (" + number + ")"
				}
				return description
			},
		}, &questions, &asked, &notes)
		if err != nil {
			return FlightOutput{}, err
		}
		if call.current != nil {
			call.kept = asked
			return c.planFlight(ctx, finder, call, in)
		}
	}
	asked = append(call.kept, asked...)

	// Does the flight with this number go there?
	changedRoute := !from.same(oldFrom) || !to.same(oldTo)
	if route != nil && from.code() != "" && to.code() != "" && (call.current == nil || changedRoute || number != oldNumber) &&
		(route.Origin.IataCode != from.code() || route.Destination.IataCode != to.code()) {
		keep := "Yes, keep " + number
		choice := call.answer.text(numberCheck)
		asked = append(asked, formField{name: numberCheck, title: "Is " + number + " right?", description: "Or correct the number", value: choice, choices: []string{keep, leaveOutNumber}})
		switch {
		case choice == leaveOutNumber:
			number = oldNumber
		case choice != keep && !call.confirmed:
			questions = append(questions, fmt.Sprintf("%s is listed as a flight from %s to %s, not from %s to %s. Is the number right?", number,
				airportLabel(route.Origin.Name, route.Origin.IataCode), airportLabel(route.Destination.Name, route.Destination.IataCode), from.code(), to.code()))
			notes = append(notes, "If the user says that the flight number is right, call "+call.tool+" again with confirmed set to true.")
		}
	}

	times := c.bookingTimes(call.trip, &questions)
	leaves, lands := times.read(departure), times.read(arrival)
	if err := times.missing(call.outcome("flight")); err != nil && !asking {
		return FlightOutput{}, err
	}
	if len(questions) == 0 && (changedRoute || !leaves.Equal(departure.current) || !lands.Equal(arrival.current)) {
		// the clocks at the two airports, not just the local times
		if length, known := journeyLength(from.zone(), to.zone(), leaves, lands); known {
			km, placed := from.kmTo(to)
			switch {
			case length <= 0:
				questions = append(questions, "It lands before it leaves, once the time zones are counted. Is it another day?")
			case length > longestFlight:
				questions = append(questions, fmt.Sprintf("It would take %s, once the time zones are counted. Is it another day?", inWords(length)))
			case placed && length.Hours() < km/fastestKmPerHour:
				questions = append(questions, fmt.Sprintf("It would take only %s, once the time zones are counted, which is too short for %.0f km. Which time or day is wrong?", inWords(length), km))
			}
		}
	}
	if len(questions) > 0 {
		about := "flight"
		if number != "" {
			about += " " + number
		}
		if name := firstOf(from.code(), from.text); name != "" {
			about += " from " + name
		}
		if name := firstOf(to.code(), to.text); name != "" {
			about += " to " + name
		}
		numberField := formField{name: "flightNumber", title: "Flight number", description: "Such as BA48. Leave it empty if you do not know it", value: number}
		fields := []formField{numberField}
		fields = append(fields, from.field("from", "From", canLookUp), to.field("to", "To", canLookUp))
		fields = append(fields, departure.fields(c.clockLayout())...)
		fields = append(fields, arrival.fields(c.clockLayout())...)
		fields = append(fields, formField{name: "confirmationCode", title: "Confirmation code", description: "If you have one", value: firstOf(in.ConfirmationCode, textOf(before, "reservation"))})
		return FlightOutput{}, c.ask(form{
			tool: call.tool, outcome: call.outcome("flight"), about: call.about(about), questions: questions,
			hint: "Times are local to each airport.", fields: append(asked, fields...), notes: notes,
		})
	}

	b := booking{
		collection: "transportations",
		same:       dbx.HashExp{"type": "flight", "origin": from.code(), "destination": to.code(), "departureTime": leaves.Format(types.DefaultDateLayout)},
		duplicate:  "the trip already has a flight between these airports at this time",
		fields:     map[string]any{"type": "flight", "departureTime": leaves, "arrivalTime": lands},
		metadata:   map[string]any{},
		cost:       cost, costName: "Flight: " + from.code() + " to " + to.code(), category: "transportation", on: leaves,
	}
	put(b.fields, "link", link)
	if !from.same(oldFrom) {
		b.fields["origin"], b.metadata["origin"] = from.code(), from.data
	}
	if !to.same(oldTo) {
		b.fields["destination"], b.metadata["destination"] = to.code(), to.data
	}
	put(b.metadata, "flightNumber", number)
	put(b.metadata, "reservation", in.ConfirmationCode)
	put(b.metadata, "seats", in.Seats)
	put(b.metadata, "notes", in.Notes)

	out := FlightOutput{TripId: call.trip.Id, FilledIn: filledIn(call.answer)}
	if number != oldNumber || in.Airline != "" {
		day := leaves.Format(time.DateOnly)
		airline := c.findAirline(in.Airline, number, day)
		if airline == nil && in.Airline == "" && route != nil {
			airline = c.findAirline(route.Airline.Name, "", day)
		}
		if airline != nil {
			fields := airline.FieldsData()
			delete(fields, "until")
			b.metadata["provider"] = fields
		} else if in.Airline != "" {
			out.Warnings = append(out.Warnings, fmt.Sprintf("Surmai does not know the airline %q, so the flight was saved without it.", in.Airline))
		} else {
			b.metadata["provider"] = nil // it was that of another number
		}
	}

	result, err := c.saveBooking(call, b)
	if err != nil {
		return FlightOutput{}, err
	}
	out.Flight, out.Changes = toTransportation(result.after, result.costAfter), changesOf(result, toTransportation)
	switch {
	case result.before != nil && len(out.Changes) == 0:
		out.Warnings = append(out.Warnings, nothingChanged)
	case result.before == nil && number == "" && call.answer == nil:
		out.Warnings = append(out.Warnings, noNumberWarning)
	}
	return out, nil
}

// realFlightNumber keeps anything else out of the address of the lookup.
var realFlightNumber = regexp.MustCompile(`^[A-Z0-9]{2,3}[0-9]{1,4}[A-Z]?$`)

// lookUpFlight gives where a flight goes, or nil, and whether an administrator
// turned such lookups on.
func (c *caller) lookUpFlight(number string, finder tzf.F) (*flights.FlightRoute, bool) {
	config, _, err := settings.FetchFlightInfoProvider(c.app)
	if err != nil || !config.Enabled {
		return nil, false
	}
	if !realFlightNumber.MatchString(number) {
		return nil, true
	}
	route, err := flightroute.Find(c.app, number, finder)
	if err != nil || route == nil || route.Origin.IataCode == "" || route.Destination.IataCode == "" {
		return nil, true
	}
	return route, true
}

func routeEnd(route *flights.FlightRoute, origin bool) string {
	switch {
	case route == nil:
		return ""
	case origin:
		return route.Origin.IataCode
	}
	return route.Destination.IataCode
}

// airport is an airport that was found, or the ones it can be.
type airport struct {
	text    string
	data    map[string]any // as bookings keep it
	saved   string         // the time zone the booking has for it
	choices []string
}

// savedAirport is the airport at an end of the flight that is changed.
func (c *caller) savedAirport(call bookingCall, metadata map[string]any, end, zoneField string) airport {
	code := call.was(end)
	if code == "" {
		return airport{}
	}
	data := placeOf(metadata, end)
	if data == nil {
		data = map[string]any{"iataCode": code}
		if record, err := c.app.FindFirstRecordByData("airports", "iataCode", code); err == nil {
			data = record.FieldsData()
		}
	}
	text := code
	if name := textOf(data, "name"); name != "" && textOf(data, "iataCode") != "" {
		text = airportLabel(name, textOf(data, "iataCode"))
	}
	return airport{text: text, data: data, saved: call.was(zoneField)}
}

func airportOf(record *core.Record) airport {
	return airport{text: airportLabel(record.GetString("name"), record.GetString("iataCode")), data: record.FieldsData()}
}

func (a airport) code() string { return textOf(a.data, "iataCode") }

func (a airport) zone() string { return firstOf(a.saved, textOf(a.data, "timezone")) }

func (a airport) same(other airport) bool { return a.code() != "" && a.code() == other.code() }

func (a airport) kmTo(b airport) (float64, bool) {
	var at [4]float64
	for i, text := range []string{textOf(a.data, "latitude"), textOf(a.data, "longitude"), textOf(b.data, "latitude"), textOf(b.data, "longitude")} {
		value, err := strconv.ParseFloat(text, 64)
		if err != nil {
			return 0, false
		}
		at[i] = value
	}
	return kmBetween(at[0], at[1], at[2], at[3]), true
}

func (a airport) field(name, title string, canLookUp bool) formField {
	description := "An airport's IATA code, or a city"
	if canLookUp && len(a.choices) == 0 {
		description += ". Leave it empty to go by the flight number"
	}
	return formField{name: name, title: title, description: description, value: a.text, choices: a.choices, required: !canLookUp || len(a.choices) > 0}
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
// question when it takes one. what is what the flight does there. Without a
// text it is the one the booking has, or that of the flight number, which also
// settles which airport of a city it is.
func (c *caller) findAirport(ctx context.Context, text, what string, old airport, listed string, questions *[]string) (airport, error) {
	text = strings.Join(strings.Fields(text), " ")
	if old.code() != "" && (text == "" || text == old.text || strings.EqualFold(text, old.code())) {
		return old, nil
	}
	if text = firstOf(text, listed); text == "" {
		*questions = append(*questions, fmt.Sprintf("Which airport does it %s?", what))
		return airport{}, nil
	}
	if code := airportCode.FindStringSubmatch(text); code != nil {
		if record, err := c.app.FindFirstRecordByData("airports", "iataCode", strings.ToUpper(code[1])); err == nil {
			return airportOf(record), nil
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

	if i := slices.IndexFunc(found, func(a airportRow) bool { return a.Code == listed }); listed != "" && i >= 0 {
		found = found[i : i+1]
	}
	if len(found) == 1 {
		record, err := c.app.FindRecordById("airports", found[0].Id)
		if err != nil {
			return airport{}, fmt.Errorf("could not read the airport: %w", err)
		}
		return airportOf(record), nil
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

func kmBetween(lat1, lon1, lat2, lon2 float64) float64 {
	rad := math.Pi / 180
	h := math.Pow(math.Sin((lat2-lat1)*rad/2), 2) + math.Cos(lat1*rad)*math.Cos(lat2*rad)*math.Pow(math.Sin((lon2-lon1)*rad/2), 2)
	return 2 * 6371 * math.Asin(math.Sqrt(min(h, 1)))
}

// findAirline finds an airline by its name or code, or else by the code that a
// flight number begins with. It is the one that had the code on the day the
// flight leaves, since codes are used again.
func (c *caller) findAirline(airline, flightNumber, day string) *core.Record {
	name := strings.TrimSpace(airline)
	if name == "" {
		return datasets.FindAirline(c.app, flightroute.AirlineCode(flightNumber), day)
	}
	if record := datasets.FindAirline(c.app, strings.ToUpper(name), day); record != nil {
		return record
	}
	// those that still have their code first
	records, err := c.app.FindRecordsByFilter("airlines", "name:lower = {:name}", "until", 1, 0, dbx.Params{"name": strings.ToLower(name)})
	if err != nil || len(records) == 0 {
		return nil
	}
	return records[0]
}
