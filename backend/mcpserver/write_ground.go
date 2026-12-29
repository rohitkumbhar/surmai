package mcpserver

import (
	"backend/explore"
	"backend/pois"
	"backend/textmatch"
	bt "backend/types"
	"context"
	"fmt"
	"strings"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/types"
)

// ---- add_train

type AddTrainInput struct {
	TripId           string  `json:"tripId" jsonschema:"the trip id, from list_trips"`
	From             string  `json:"from,omitempty" jsonschema:"the city or town it leaves from, with its state or country when it is not a destination of the trip, such as Lille, France"`
	To               string  `json:"to,omitempty" jsonschema:"the city or town it arrives in, in the same way"`
	FromStation      string  `json:"fromStation,omitempty" jsonschema:"the station it leaves from, by name, such as Gare du Nord. Leave out when the user did not say"`
	ToStation        string  `json:"toStation,omitempty" jsonschema:"the station it arrives at, in the same way"`
	Departure        string  `json:"departure,omitempty" jsonschema:"when it leaves, as YYYY-MM-DDTHH:MM in the local time there, without a UTC offset. Give only the day when the time is not known"`
	Arrival          string  `json:"arrival,omitempty" jsonschema:"when it arrives, in the same form and in the local time there"`
	Provider         string  `json:"provider,omitempty" jsonschema:"the train company, with the number of the train when it is known, such as Eurostar 9014"`
	ConfirmationCode string  `json:"confirmationCode,omitempty"`
	Notes            string  `json:"notes,omitempty" jsonschema:"plain text, such as the coach and seats"`
	Link             string  `json:"link,omitempty" jsonschema:"a web address"`
	Amount           float64 `json:"amount,omitempty" jsonschema:"what it costs, which is added to the trip's expenses. Leave out when it is not known"`
	Currency         string  `json:"currency,omitempty" jsonschema:"the ISO 4217 currency code of amount, such as EUR"`
	Confirmed        bool    `json:"confirmed,omitempty" jsonschema:"only after this tool asked for it: true when the user has confirmed that it is another train than the one on the trip"`
}

type UpdateTrainInput struct {
	TrainId string `json:"trainId" jsonschema:"the id of the train, from get_trip"`
	AddTrainInput
}

type TrainOutput struct {
	TripId   string         `json:"tripId"`
	Train    Transportation `json:"train"`
	Changes  []Change       `json:"changes,omitempty" jsonschema:"what was changed, when the trip had the train already"`
	Warnings []string       `json:"warnings,omitempty" jsonschema:"what to tell the user about the train"`
	FilledIn FilledIn       `json:"filledInByUser,omitempty" jsonschema:"what the user just entered or accepted in a form. These are their own details, not placeholders from Surmai"`
}

func addTrain(ctx context.Context, c *caller, in AddTrainInput) (TrainOutput, error) {
	call, err := c.newCall("add_train", in.TripId, "transportations", "train", "train", nil, in.Confirmed)
	if err != nil {
		return TrainOutput{}, err
	}
	return c.planTrain(ctx, call, in)
}

func updateTrain(ctx context.Context, c *caller, in UpdateTrainInput) (TrainOutput, error) {
	call, err := c.newCall("update_train", in.TripId, "transportations", "train", "train", &in.TrainId, in.Confirmed)
	if err != nil {
		return TrainOutput{}, err
	}
	return c.planTrain(ctx, call, in.AddTrainInput)
}

func (c *caller) planTrain(ctx context.Context, call bookingCall, in AddTrainInput) (TrainOutput, error) {
	link, cost, err := linkAndCost(in.Link, in.Amount, in.Currency)
	if err != nil {
		return TrainOutput{}, err
	}
	before := call.metadata()
	oldFrom, oldTo := savedStop(call, before, "origin", "departureTimezone"), savedStop(call, before, "destination", "arrivalTimezone")
	departure := moment{field: "departure", title: "Leaves", asks: "does it leave", means: "it leaves", current: call.wasAt("departureTime")}.give(in.Departure)
	arrival := moment{field: "arrival", title: "Arrives", asks: "does it arrive", means: "it arrives", current: call.wasAt("arrivalTime")}.give(in.Arrival)
	if call.answer != nil {
		in.From, in.To, in.FromStation, in.ToStation = call.answer.text("from"), call.answer.text("to"), call.answer.text("fromStation"), call.answer.text("toStation")
		departure.answer(call.answer)
		arrival.answer(call.answer)
	}

	questions, notes := []string{}, []string{askForTimes}
	from, err := c.findStop(ctx, call.trip, in.From, "leave from", oldFrom, &questions)
	if err != nil {
		return TrainOutput{}, err
	}
	to, err := c.findStop(ctx, call.trip, in.To, "arrive in", oldTo, &questions)
	if err != nil {
		return TrainOutput{}, err
	}
	// A station stays with its city
	fromStation, toStation := strings.TrimSpace(in.FromStation), strings.TrimSpace(in.ToStation)
	if from.old {
		fromStation = firstOf(fromStation, textOf(before, "originAddress"))
	}
	if to.old {
		toStation = firstOf(toStation, textOf(before, "destinationAddress"))
	}
	found := from.place.Name != "" && to.place.Name != ""
	if found && textmatch.Fold(from.place.Name) == textmatch.Fold(to.place.Name) && from.place.Id == to.place.Id && (fromStation == "" || toStation == "") {
		questions = append(questions, fmt.Sprintf("It leaves from and arrives in %s. Which one is wrong, or between which stations is it?", from.place.Name))
	}

	var asked []formField
	asking := false
	if call.current == nil && found {
		asking, err = c.findSame(&call, alike{
			what: "train between these cities", updateTool: "update_train", idName: "trainId", collection: "transportations",
			where:     dbx.HashExp{"type": "train", "origin": from.place.Name, "destination": to.place.Name},
			timeField: "departureTime", at: departure,
			describe: func(r *core.Record) string {
				description := "the one that leaves at " + r.GetDateTime("departureTime").Time().Format(c.clockLayout())
				if provider := textOf(bookingCall{current: r}.metadata(), "provider"); provider != "" {
					description += " (" + provider + ")"
				}
				return description
			},
		}, &questions, &asked, &notes)
		if err != nil {
			return TrainOutput{}, err
		}
		if call.current != nil {
			call.kept = asked
			return c.planTrain(ctx, call, in)
		}
	}
	asked = append(call.kept, asked...)

	times := c.bookingTimes(call.trip, &questions)
	leaves, arrives := times.read(departure), times.read(arrival)
	if err := times.missing(call.outcome("train")); err != nil && !asking {
		return TrainOutput{}, err
	}
	if len(questions) == 0 && (!from.old || !to.old || !leaves.Equal(departure.current) || !arrives.Equal(arrival.current)) {
		if length, known := journeyLength(from.zone(), to.zone(), leaves, arrives); known && length <= 0 {
			questions = append(questions, "It arrives before it leaves, once the time zones are counted. Is it another day?")
		}
	}
	if len(questions) > 0 {
		about := "train"
		if name := firstOf(from.place.Name, from.text); name != "" {
			about += " from " + name
		}
		if name := firstOf(to.place.Name, to.text); name != "" {
			about += " to " + name
		}
		const stationHint = "Leave it empty if you do not know it"
		fields := append(asked,
			from.field("from", "From"), formField{name: "fromStation", title: "From station", description: stationHint, value: fromStation},
			to.field("to", "To"), formField{name: "toStation", title: "To station", description: stationHint, value: toStation})
		fields = append(fields, departure.fields(c.clockLayout())...)
		return TrainOutput{}, c.ask(form{
			tool: call.tool, outcome: call.outcome("train"), about: call.about(about), questions: questions,
			hint: "Times are local to each city.", fields: append(fields, arrival.fields(c.clockLayout())...), notes: notes,
		})
	}

	b := booking{
		collection: "transportations",
		same:       dbx.HashExp{"type": "train", "origin": from.place.Name, "destination": to.place.Name, "departureTime": leaves.Format(types.DefaultDateLayout)},
		duplicate:  "the trip already has a train between these places at this time",
		fields:     map[string]any{"type": "train", "departureTime": leaves, "arrivalTime": arrives},
		metadata:   map[string]any{},
		cost:       cost, costName: "Transportation: " + from.place.Name + " -> " + to.place.Name, category: "transportation", on: leaves,
	}
	put(b.fields, "link", link)
	put(b.metadata, "provider", in.Provider)
	put(b.metadata, "reservation", in.ConfirmationCode)
	put(b.metadata, "notes", in.Notes)

	out := TrainOutput{TripId: call.trip.Id, FilledIn: filledIn(call.answer)}
	for _, end := range []struct {
		key, station string
		stop         stop
	}{{"origin", fromStation, from}, {"destination", toStation, to}} {
		if !end.stop.old {
			b.fields[end.key], b.metadata[end.key] = end.stop.place.Name, end.stop.place
			b.metadata[end.key+"Address"], b.metadata[end.key+"Location"] = nil, nil
		}
		if end.station == "" || end.stop.old && end.station == textOf(before, end.key+"Address") {
			continue
		}
		b.metadata[end.key+"Address"], b.metadata[end.key+"Location"] = end.station, nil
		at := c.findSpots(end.stop.place, explore.Question{Text: end.station, Stations: true})
		switch {
		case at.one != nil:
			address := spotLabel(at.one)
			b.metadata[end.key+"Address"], b.metadata[end.key+"Location"] = address, locationOf(at.one, address)
		case at.preparing:
			out.Warnings = append(out.Warnings, fmt.Sprintf("Surmai is still getting its map of %s, so the station %s is shown in the middle of the city for now. The user can pick the station in Surmai.", end.stop.place.Name, end.station))
		default:
			out.Warnings = append(out.Warnings, fmt.Sprintf("Surmai did not find where the station %s is, so the map shows it in the middle of %s. The user can pick the station in Surmai.", end.station, end.stop.place.Name))
		}
	}

	result, err := c.saveBooking(call, b)
	if err != nil {
		return TrainOutput{}, err
	}
	out.Train, out.Changes = toTransportation(result.after, result.costAfter), changesOf(result, toTransportation)
	if result.before != nil && len(out.Changes) == 0 {
		out.Warnings = append(out.Warnings, nothingChanged)
	}
	return out, nil
}

// stop is a city a journey leaves from or arrives in, or the ones it can be.
type stop struct {
	text    string
	place   bt.Destination
	choices []string
	old     bool   // it is where the train that is changed goes already
	saved   string // the time zone the booking has for it
}

// savedStop is an end of the train that is changed.
func savedStop(call bookingCall, metadata map[string]any, end, zoneField string) stop {
	name := call.was(end)
	if name == "" {
		return stop{}
	}
	place := asDestination(placeOf(metadata, end))
	place.Name = firstOf(place.Name, name)
	return stop{text: name, place: place, old: true, saved: call.was(zoneField)}
}

func (s stop) zone() string { return firstOf(s.saved, s.place.TimeZone) }

func (s stop) field(name, title string) formField {
	return formField{name: name, title: title, description: "A city or town, with its state or country", value: s.text, choices: s.choices, required: true}
}

// findStop finds a city by its name, among the trip's destinations first, and
// adds a question when it takes one. what is what the journey does there.
// Without a text it is where the train goes already.
func (c *caller) findStop(ctx context.Context, trip *core.Record, text, what string, old stop, questions *[]string) (stop, error) {
	text = strings.Join(strings.Fields(text), " ")
	if old.old && (text == "" || textmatch.Fold(text) == textmatch.Fold(old.text)) {
		return old, nil
	}
	if text == "" {
		*questions = append(*questions, fmt.Sprintf("Which city does it %s?", what))
		return stop{}, nil
	}
	if place, err := destinationNamed(trip, text); err == nil && place != nil {
		if destination := asDestination(place); hasPosition(destination) {
			return stop{text: text, place: destination}, nil
		}
	}
	if loaded, err := c.hasDataset("places"); err != nil {
		return stop{}, err
	} else if !loaded {
		return stop{}, fmt.Errorf("nothing was added: this Surmai server has no list of places yet, so it cannot find %s. "+
			"Tell the user that an administrator has to load the places on the settings page first, and that you can add this after that", text)
	}
	found, err := c.findDestination(ctx, text)
	if err != nil {
		return stop{}, err
	}
	switch {
	case len(found.choices) > 0:
		*questions = append(*questions, fmt.Sprintf("Which %q does it %s: %s?", text, what, strings.Join(found.choices, "; ")))
	case !found.known:
		*questions = append(*questions, fmt.Sprintf("Surmai does not know the place %q. Which city or town does it %s?", text, what))
	}
	return stop{text: found.text, place: found.place, choices: found.choices}, nil
}

func hasPosition(place bt.Destination) bool {
	_, _, ok := pois.Coordinates(place)
	return ok
}

// ---- add_car_rental

type AddCarRentalInput struct {
	TripId           string  `json:"tripId" jsonschema:"the trip id, from list_trips"`
	Company          string  `json:"company,omitempty" jsonschema:"the rental company, such as Hertz"`
	PickupLocation   string  `json:"pickupLocation,omitempty" jsonschema:"the address or name of where it is picked up, such as Heathrow Terminal 5"`
	DropOffLocation  string  `json:"dropOffLocation,omitempty" jsonschema:"where it is returned. Leave out when that is where it was picked up"`
	Pickup           string  `json:"pickup,omitempty" jsonschema:"when it is picked up, as YYYY-MM-DDTHH:MM in the local time there, without a UTC offset. Give only the day when the time is not known"`
	DropOff          string  `json:"dropOff,omitempty" jsonschema:"when it is returned, in the same form"`
	Destination      string  `json:"destination,omitempty" jsonschema:"the trip destination it is picked up at, by name, which gives it its time zone. Leave out when the trip has only one"`
	ConfirmationCode string  `json:"confirmationCode,omitempty"`
	Notes            string  `json:"notes,omitempty" jsonschema:"plain text, such as the kind of car"`
	Link             string  `json:"link,omitempty" jsonschema:"a web address"`
	Amount           float64 `json:"amount,omitempty" jsonschema:"what the whole rental costs, which is added to the trip's expenses. Leave out when it is not known"`
	Currency         string  `json:"currency,omitempty" jsonschema:"the ISO 4217 currency code of amount, such as EUR"`
	Confirmed        bool    `json:"confirmed,omitempty" jsonschema:"only after this tool asked for it: true when the user has confirmed that it is another rental than the one on the trip"`
}

type UpdateCarRentalInput struct {
	RentalId string `json:"rentalId" jsonschema:"the id of the car rental, from get_trip"`
	AddCarRentalInput
}

type CarRentalOutput struct {
	TripId   string         `json:"tripId"`
	Rental   Transportation `json:"rental" jsonschema:"departure and arrival are when it is picked up and returned"`
	Changes  []Change       `json:"changes,omitempty" jsonschema:"what was changed, when the trip had the rental already"`
	Warnings []string       `json:"warnings,omitempty" jsonschema:"what to tell the user about the rental"`
	FilledIn FilledIn       `json:"filledInByUser,omitempty" jsonschema:"what the user just entered or accepted in a form. These are their own details, not placeholders from Surmai"`
}

func addCarRental(_ context.Context, c *caller, in AddCarRentalInput) (CarRentalOutput, error) {
	call, err := c.newCall("add_car_rental", in.TripId, "transportations", "rental_car", "car rental", nil, in.Confirmed)
	if err != nil {
		return CarRentalOutput{}, err
	}
	return c.planCarRental(call, in)
}

func updateCarRental(_ context.Context, c *caller, in UpdateCarRentalInput) (CarRentalOutput, error) {
	call, err := c.newCall("update_car_rental", in.TripId, "transportations", "rental_car", "car rental", &in.RentalId, in.Confirmed)
	if err != nil {
		return CarRentalOutput{}, err
	}
	return c.planCarRental(call, in.AddCarRentalInput)
}

func (c *caller) planCarRental(call bookingCall, in AddCarRentalInput) (CarRentalOutput, error) {
	link, cost, err := linkAndCost(in.Link, in.Amount, in.Currency)
	if err != nil {
		return CarRentalOutput{}, err
	}
	pickup := moment{field: "pickup", title: "Picked up", asks: "do you pick the car up", means: "they pick the car up", current: call.wasAt("departureTime")}.give(in.Pickup)
	dropOff := moment{field: "dropOff", title: "Returned", asks: "do you return the car", means: "they return the car", current: call.wasAt("arrivalTime")}.give(in.DropOff)
	if call.answer != nil {
		in.Company, in.PickupLocation, in.DropOffLocation = call.answer.text("company"), call.answer.text("pickupLocation"), call.answer.text("dropOffLocation")
		in.Destination = firstOf(call.answer.text("destination"), in.Destination)
		pickup.answer(call.answer)
		dropOff.answer(call.answer)
	}

	questions, notes := []string{}, []string{askForTimes}
	before := call.metadata()
	oldPickup, oldDropOff := call.was("origin"), call.was("destination")
	company := firstOf(strings.TrimSpace(in.Company), textOf(before, "rentalCompany"))
	pickupLocation := firstOf(strings.TrimSpace(in.PickupLocation), oldPickup)
	dropOffLocation := strings.TrimSpace(in.DropOffLocation)
	if dropOffLocation == "" && oldDropOff != oldPickup {
		dropOffLocation = oldDropOff
	}
	if company == "" && call.current == nil {
		questions = append(questions, "Which company is the car from?")
	}
	if pickupLocation == "" {
		questions = append(questions, "Where do you pick the car up?")
	}

	var asked []formField
	adding := call.current == nil
	asking, err := c.findSame(&call, alike{
		what: "car rental", updateTool: "update_car_rental", idName: "rentalId", collection: "transportations",
		where: dbx.HashExp{"type": "rental_car"}, timeField: "departureTime", at: pickup,
		describe: func(r *core.Record) string {
			return strings.Join(strings.Fields(fmt.Sprintf("the %s car picked up at %s", textOf(bookingCall{current: r}.metadata(), "rentalCompany"),
				r.GetDateTime("departureTime").Time().Format(c.clockLayout()))), " ")
		},
		repeats: func(r *core.Record) bool { return r.GetString("origin") == pickupLocation },
	}, &questions, &asked, &notes)
	if err != nil {
		return CarRentalOutput{}, err
	}
	if adding && call.current != nil {
		call.kept = asked
		return c.planCarRental(call, in)
	}
	asked = append(call.kept, asked...)

	times := c.bookingTimes(call.trip, &questions)
	begins, ends := times.read(pickup), times.read(dropOff)
	if err := times.missing(call.outcome("car rental")); err != nil && !asking {
		return CarRentalOutput{}, err
	}
	if !begins.IsZero() && !ends.IsZero() && !ends.After(begins) {
		questions = append(questions, "You return the car before you pick it up. Is it another day?")
	}
	var place *bt.Destination
	var placeFields []formField
	if call.current == nil || in.Destination != "" {
		place, placeFields = tripPlace(call.trip, in.Destination, &questions)
	}
	if len(questions) > 0 {
		about := "car rental"
		if company != "" {
			about += " from " + company
		}
		fields := append(asked,
			formField{name: "company", title: "Rental company", value: company, required: true},
			formField{name: "pickupLocation", title: "Pick up at", value: pickupLocation, required: true})
		fields = append(fields, pickup.fields(c.clockLayout())...)
		fields = append(fields, formField{name: "dropOffLocation", title: "Return to", description: "Only when that is somewhere else", value: dropOffLocation})
		fields = append(fields, dropOff.fields(c.clockLayout())...)
		return CarRentalOutput{}, c.ask(form{
			tool: call.tool, outcome: call.outcome("car rental"), about: call.about(about), questions: questions,
			hint: "The times are local.", fields: append(fields, placeFields...), notes: notes,
		})
	}

	b := booking{
		collection: "transportations",
		same:       dbx.HashExp{"type": "rental_car", "origin": pickupLocation, "departureTime": begins.Format(types.DefaultDateLayout)},
		duplicate:  "the trip already has a car rental from there at this time",
		fields: map[string]any{
			"type": "rental_car", "origin": pickupLocation, "destination": firstOf(dropOffLocation, pickupLocation), "departureTime": begins, "arrivalTime": ends,
		},
		metadata: map[string]any{},
		cost:     cost, costName: "Car Rental: " + company, category: "transportation", on: begins,
	}
	put(b.fields, "link", link)
	put(b.metadata, "rentalCompany", company)
	put(b.metadata, "confirmationCode", in.ConfirmationCode)
	put(b.metadata, "notes", in.Notes)
	if place != nil {
		b.metadata["place"] = place
	}
	result, err := c.saveBooking(call, b)
	if err != nil {
		return CarRentalOutput{}, err
	}
	out := CarRentalOutput{
		TripId: call.trip.Id, Rental: toTransportation(result.after, result.costAfter), Changes: changesOf(result, toTransportation), FilledIn: filledIn(call.answer),
	}
	if out.Rental.OriginTimezone == "" {
		out.Warnings = append(out.Warnings, noPlaceWarning)
	}
	if result.before != nil && len(out.Changes) == 0 {
		out.Warnings = append(out.Warnings, nothingChanged)
	}
	return out, nil
}
