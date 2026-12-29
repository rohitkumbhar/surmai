package mcpserver

import (
	"backend/explore"
	"backend/pois"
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
}

type AddTrainOutput struct {
	TripId   string         `json:"tripId"`
	Train    Transportation `json:"train"`
	Warnings []string       `json:"warnings,omitempty" jsonschema:"what to tell the user about the train"`
}

func addTrain(ctx context.Context, c *caller, in AddTrainInput) (AddTrainOutput, error) {
	trip, err := c.writableTrip(in.TripId)
	if err != nil {
		return AddTrainOutput{}, err
	}
	link, cost, err := linkAndCost(in.Link, in.Amount, in.Currency)
	if err != nil {
		return AddTrainOutput{}, err
	}
	answer, err := c.formAnswer("no train was added")
	if err != nil {
		return AddTrainOutput{}, err
	}
	if answer != nil {
		in.From, in.To, in.Departure, in.Arrival = answer.text("from"), answer.text("to"), answer.text("departure"), answer.text("arrival")
		in.FromStation, in.ToStation = answer.text("fromStation"), answer.text("toStation")
	}

	questions := []string{}
	from, err := c.findStop(ctx, trip, in.From, "leave from", &questions)
	if err != nil {
		return AddTrainOutput{}, err
	}
	to, err := c.findStop(ctx, trip, in.To, "arrive in", &questions)
	if err != nil {
		return AddTrainOutput{}, err
	}
	in.FromStation, in.ToStation = strings.TrimSpace(in.FromStation), strings.TrimSpace(in.ToStation)
	if len(questions) == 0 && from.place.Id == to.place.Id && (in.FromStation == "" || in.ToStation == "") {
		questions = append(questions, fmt.Sprintf("It leaves from and arrives in %s. Which one is wrong, or between which stations is it?", from.place.Name))
	}
	times := newBookingTimes(trip, zone(c.user), &questions)
	departure := times.read("leave", in.Departure)
	arrival := times.read("arrive", in.Arrival)
	if len(questions) == 0 {
		if length, known := journeyLength(from.place.TimeZone, to.place.TimeZone, departure, arrival); known && length <= 0 {
			questions = append(questions, "It arrives before it leaves, once the time zones are counted. Is it another day?")
		}
	}
	if len(questions) > 0 {
		return AddTrainOutput{}, c.ask("add_train", "no train was added", questions, []formField{
			from.field("from", "From"), {name: "fromStation", title: "From station", value: in.FromStation},
			to.field("to", "To"), {name: "toStation", title: "To station", value: in.ToStation},
			{name: "departure", title: "Leaves", description: "Local time there, as YYYY-MM-DDTHH:MM", value: in.Departure, required: true},
			{name: "arrival", title: "Arrives", description: "Local time there, as YYYY-MM-DDTHH:MM", value: in.Arrival, required: true},
		})
	}

	out := AddTrainOutput{TripId: trip.Id}
	metadata := map[string]any{
		"origin": from.place, "destination": to.place, "provider": strings.TrimSpace(in.Provider),
		"reservation": strings.TrimSpace(in.ConfirmationCode), "notes": strings.TrimSpace(in.Notes),
	}
	for _, end := range []struct{ key, station string }{{"origin", in.FromStation}, {"destination", in.ToStation}} {
		if end.station == "" {
			continue
		}
		city := metadata[end.key].(bt.Destination)
		address := end.station
		if spot := c.findSpot(city, explore.Question{Text: end.station, Stations: true}); spot != nil {
			address = spot.Name
			if spot.Address != "" && !strings.Contains(spot.Name, spot.Address) {
				address += ", " + spot.Address
			}
			metadata[end.key+"Location"] = locationOf(spot, address)
		} else {
			out.Warnings = append(out.Warnings, fmt.Sprintf("Surmai did not find where the station %s is, so the map shows it in the middle of %s. The user can pick the station in Surmai.", end.station, city.Name))
		}
		metadata[end.key+"Address"] = address
	}

	record, index, err := c.saveBooking(trip, booking{
		collection: "transportations",
		same:       dbx.HashExp{"type": "train", "origin": from.place.Name, "destination": to.place.Name, "departureTime": departure.Format(types.DefaultDateLayout)},
		duplicate:  "the trip already has a train between these places at this time",
		fields: map[string]any{
			"type": "train", "origin": from.place.Name, "destination": to.place.Name, "departureTime": departure, "arrivalTime": arrival,
			"link": link, "metadata": metadata,
		},
		cost: cost, costName: "Transportation: " + from.place.Name + " -> " + to.place.Name, category: "transportation", on: departure,
	})
	if err != nil {
		return AddTrainOutput{}, err
	}
	out.Train = toTransportation(record, index)
	return out, nil
}

// stop is a city a journey leaves from or arrives in, or the ones it can be.
type stop struct {
	text    string
	place   bt.Destination
	choices []string
}

func (s stop) field(name, title string) formField {
	return formField{name: name, title: title, description: "A city or town, with its state or country", value: s.text, choices: s.choices, required: true}
}

// findStop finds a city by its name, among the trip's destinations first, and
// adds a question when it takes one. what is what the journey does there.
func (c *caller) findStop(ctx context.Context, trip *core.Record, text, what string, questions *[]string) (stop, error) {
	text = strings.Join(strings.Fields(text), " ")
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
}

type AddCarRentalOutput struct {
	TripId   string         `json:"tripId"`
	Rental   Transportation `json:"rental" jsonschema:"departure and arrival are when it is picked up and returned"`
	Warnings []string       `json:"warnings,omitempty" jsonschema:"what to tell the user about the rental"`
}

func addCarRental(_ context.Context, c *caller, in AddCarRentalInput) (AddCarRentalOutput, error) {
	trip, err := c.writableTrip(in.TripId)
	if err != nil {
		return AddCarRentalOutput{}, err
	}
	link, cost, err := linkAndCost(in.Link, in.Amount, in.Currency)
	if err != nil {
		return AddCarRentalOutput{}, err
	}
	answer, err := c.formAnswer("no car rental was added")
	if err != nil {
		return AddCarRentalOutput{}, err
	}
	if answer != nil {
		in.Company, in.Pickup, in.DropOff = answer.text("company"), answer.text("pickup"), answer.text("dropOff")
		in.PickupLocation, in.DropOffLocation = answer.text("pickupLocation"), answer.text("dropOffLocation")
		in.Destination = firstOf(answer.text("destination"), in.Destination)
	}

	questions := []string{}
	company, pickupLocation := strings.TrimSpace(in.Company), strings.TrimSpace(in.PickupLocation)
	dropOffLocation := firstOf(strings.TrimSpace(in.DropOffLocation), pickupLocation)
	if company == "" {
		questions = append(questions, "Which company is the car from?")
	}
	if pickupLocation == "" {
		questions = append(questions, "Where is the car picked up?")
	}
	times := newBookingTimes(trip, zone(c.user), &questions)
	pickup := times.read("begin", in.Pickup)
	dropOff := times.read("end", in.DropOff)
	if !pickup.IsZero() && !dropOff.IsZero() && !dropOff.After(pickup) {
		questions = append(questions, "The rental ends before it begins. Is it another day?")
	}
	place, placeFields := tripPlace(trip, in.Destination, &questions)
	if len(questions) > 0 {
		return AddCarRentalOutput{}, c.ask("add_car_rental", "no car rental was added", questions, append([]formField{
			{name: "company", title: "Rental company", value: company, required: true},
			{name: "pickupLocation", title: "Picked up at", value: pickupLocation, required: true},
			{name: "pickup", title: "Picked up", description: "Local time there, as YYYY-MM-DDTHH:MM", value: in.Pickup, required: true},
			{name: "dropOffLocation", title: "Returned to", description: "When that is somewhere else", value: strings.TrimSpace(in.DropOffLocation)},
			{name: "dropOff", title: "Returned", description: "Local time there, as YYYY-MM-DDTHH:MM", value: in.DropOff, required: true},
		}, placeFields...))
	}

	metadata := map[string]any{
		"rentalCompany": company, "confirmationCode": strings.TrimSpace(in.ConfirmationCode), "notes": strings.TrimSpace(in.Notes),
	}
	if place != nil {
		metadata["place"] = place
	}
	record, index, err := c.saveBooking(trip, booking{
		collection: "transportations",
		same:       dbx.HashExp{"type": "rental_car", "origin": pickupLocation, "departureTime": pickup.Format(types.DefaultDateLayout)},
		duplicate:  "the trip already has a car rental from there at this time",
		fields: map[string]any{
			"type": "rental_car", "origin": pickupLocation, "destination": dropOffLocation, "departureTime": pickup, "arrivalTime": dropOff,
			"link": link, "metadata": metadata,
		},
		cost: cost, costName: "Car Rental: " + company, category: "transportation", on: pickup,
	})
	if err != nil {
		return AddCarRentalOutput{}, err
	}
	out := AddCarRentalOutput{TripId: trip.Id, Rental: toTransportation(record, index)}
	if out.Rental.OriginTimezone == "" {
		out.Warnings = []string{noPlaceWarning}
	}
	return out, nil
}
