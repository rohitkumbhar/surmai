package mcpserver

import (
	"backend/datasets"
	"backend/textmatch"
	"backend/tripdates"
	"backend/types"
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/security"
	pbtypes "ganigeorgiev.com/pocketbase/pocketbase/tools/types"
)

// create_trip, which asks the user about what is missing or unclear; see ask.go.

const (
	maxTripName     = 100 // as in the trips collection
	maxDestinations = 20
	// how many places of the same name are offered to choose from
	maxPlaceChoices = 20
)

type CreateTripInput struct {
	Name           string   `json:"name,omitempty" jsonschema:"what to call the trip, at most 100 characters"`
	StartDate      string   `json:"startDate,omitempty" jsonschema:"the first day, as YYYY-MM-DD"`
	EndDate        string   `json:"endDate,omitempty" jsonschema:"the last day, as YYYY-MM-DD"`
	Destinations   []string `json:"destinations,omitempty" jsonschema:"the cities or towns it goes to, in order, at most 20. Add the state or country when it is known, such as Paris, France"`
	Description    string   `json:"description,omitempty" jsonschema:"plain text"`
	BudgetAmount   float64  `json:"budgetAmount,omitempty" jsonschema:"the budget for the whole trip. Leave out when the user gave none"`
	BudgetCurrency string   `json:"budgetCurrency,omitempty" jsonschema:"the ISO 4217 currency code of budgetAmount. Defaults to the user's own"`
	Confirmed      bool     `json:"confirmed,omitempty" jsonschema:"only after this tool asked for it: true when the user has confirmed dates in the past, or a place Surmai does not know"`
}

type CreateTripOutput struct {
	Trip     TripSummary `json:"trip"`
	Warnings []string    `json:"warnings,omitempty" jsonschema:"what to tell the user about the trip"`
	FilledIn FilledIn    `json:"filledInByUser,omitempty" jsonschema:"what the user just entered or accepted in a form. These are their own details, not placeholders from Surmai"`
}

// errNoPlaces stops a trip whose destinations could not be found. They would
// only have a name, and the map and the time zones need to know where they are.
var errNoPlaces = errors.New("no trip was created: this Surmai server has no list of places yet, so the trip would have no map or time zones. " +
	"Tell the user that an administrator has to load the places on the settings page first, and that you can create the trip after that")

// newTrip is a trip to create, as far as it is known.
type newTrip struct {
	name, start, end  string
	firstDay, lastDay time.Time
	destinations      []newDestination
	questions         []string // for the user, about what is missing or unclear
}

type newDestination struct {
	text    string
	place   types.Destination
	known   bool     // whether it is in the places list
	choices []string // the places it can be, when that is not clear
}

func createTrip(ctx context.Context, c *caller, in CreateTripInput) (CreateTripOutput, error) {
	var budget map[string]any
	if in.BudgetAmount != 0 || in.BudgetCurrency != "" {
		var err error
		if budget, err = costFrom(in.BudgetAmount, firstOf(in.BudgetCurrency, c.user.GetString("currencyCode"))); err != nil {
			return CreateTripOutput{}, fmt.Errorf("budget: %w", err)
		}
	}

	if len(in.Destinations) > maxDestinations {
		return CreateTripOutput{}, fmt.Errorf("a trip can be created with at most %d destinations", maxDestinations)
	}

	if loaded, err := c.hasDataset("places"); err != nil {
		return CreateTripOutput{}, err
	} else if !loaded {
		return CreateTripOutput{}, errNoPlaces
	}

	// Only the user confirms where they can be asked, not the assistant for them
	confirmed := in.Confirmed && !c.canAskUser()
	answer, err := c.formAnswer("no trip was created")
	if err != nil {
		return CreateTripOutput{}, err
	}
	if answer != nil {
		in = in.with(answer)
		confirmed = true
	}

	trip, err := c.checkNewTrip(ctx, in, confirmed)
	if err != nil {
		return CreateTripOutput{}, err
	}
	if len(trip.questions) > 0 {
		return CreateTripOutput{}, c.ask(form{
			tool: "create_trip", outcome: "no trip was created", about: trip.about(), questions: trip.questions, fields: trip.form(),
		})
	}

	var record *core.Record
	err = c.app.RunInTransaction(func(txApp core.App) error {
		collection, err := txApp.FindCollectionByNameOrId("trips")
		if err != nil {
			return err
		}
		// a call that is made again, because its answer was lost, does not add it twice
		sameDays, err := txApp.FindAllRecords(collection, dbx.HashExp{
			"ownerId":               c.user.Id,
			tripdates.StartDayField: trip.firstDay.Format(pbtypes.DefaultDateLayout),
			tripdates.EndDayField:   trip.lastDay.Format(pbtypes.DefaultDateLayout),
		})
		if err != nil {
			return err
		}
		for _, r := range sameDays {
			if textmatch.Fold(r.GetString("name")) == textmatch.Fold(trip.name) {
				return fmt.Errorf("the user already has a trip with this name and these dates, with the id %s", r.Id)
			}
		}

		places := make([]types.Destination, len(trip.destinations))
		for i, destination := range trip.destinations {
			places[i] = destination.place
		}
		record = core.NewRecord(collection)
		record.Set("ownerId", c.user.Id)
		record.Set("name", trip.name)
		record.Set("description", strings.TrimSpace(in.Description))
		record.Set(tripdates.StartDayField, trip.firstDay)
		record.Set(tripdates.EndDayField, trip.lastDay)
		record.Set("destinations", places)
		if budget != nil {
			record.Set("budget", budget)
		}
		if err := txApp.Save(record); err != nil {
			return fmt.Errorf("could not save the trip: %w", err)
		}
		return nil
	})
	if err != nil {
		return CreateTripOutput{}, err
	}
	out := CreateTripOutput{Trip: c.summarize(record, zone(c.user), time.Now()), FilledIn: filledIn(answer)}
	for _, destination := range trip.destinations {
		if !destination.known {
			out.Warnings = append(out.Warnings, fmt.Sprintf("Surmai does not know where %q is, so it is not on the map and its times have no time zone. "+
				"The user can choose another place for it by editing the trip in Surmai.", destination.text))
		}
	}
	return out, nil
}

// hasDataset reports whether an administrator loaded the list in a collection.
func (c *caller) hasDataset(collectionName string) (bool, error) {
	var some []string
	if err := c.app.DB().Select("id").From(collectionName).Limit(1).Column(&some); err != nil {
		return false, fmt.Errorf("could not read the %s: %w", collectionName, err)
	}
	return len(some) > 0, nil
}

// checkNewTrip finds what is still to be asked about a trip. confirmed is
// whether the user stands by dates in the past and places that are not known.
func (c *caller) checkNewTrip(ctx context.Context, in CreateTripInput, confirmed bool) (*newTrip, error) {
	trip := &newTrip{name: strings.Join(strings.Fields(in.Name), " "), start: strings.TrimSpace(in.StartDate), end: strings.TrimSpace(in.EndDate)}
	ask := func(format string, args ...any) {
		trip.questions = append(trip.questions, fmt.Sprintf(format, args...))
	}

	if trip.name == "" {
		ask("What do you want to call the trip?")
	} else if utf8.RuneCountInString(trip.name) > maxTripName {
		ask("The name can have at most %d characters.", maxTripName)
	}

	var startErr, endErr error
	trip.firstDay, startErr = time.Parse(dateLayout, trip.start)
	trip.lastDay, endErr = time.Parse(dateLayout, trip.end)
	for _, date := range []struct {
		value *string
		which string
		err   error
	}{{&trip.start, "first", startErr}, {&trip.end, "last", endErr}} {
		if date.err != nil {
			if *date.value == "" {
				ask("What is the %s day of the trip?", date.which)
			} else {
				ask("Surmai could not read the date %q. What is the %s day of the trip?", *date.value, date.which)
				*date.value = ""
			}
		}
	}
	if startErr == nil && endErr == nil {
		if trip.lastDay.Before(trip.firstDay) {
			ask("The trip would end on %s, before it starts on %s. Which day is wrong?", trip.lastDay.Format(dayInWords), trip.firstDay.Format(dayInWords))
		} else if today := time.Now().In(zone(c.user)).Format(dateLayout); trip.end < today && !confirmed {
			ask("The trip is from %s to %s, which is in the past. Is the year right?", trip.firstDay.Format(dayInWords), trip.lastDay.Format(dayInWords))
		}
	}

	for _, text := range in.Destinations {
		if text = strings.Join(strings.Fields(text), " "); text == "" {
			continue
		}
		destination, err := c.findDestination(ctx, text)
		if err != nil {
			return nil, err
		}
		switch {
		case len(destination.choices) > 0:
			ask("Which %q is it: %s?", text, strings.Join(destination.choices, "; "))
		case !destination.known && !confirmed:
			ask("Surmai does not know the place %q. Is it spelled right? It can be kept, but without a time zone or a place on the map.", text)
		}
		trip.destinations = append(trip.destinations, destination)
	}
	if len(trip.destinations) == 0 {
		ask("Where does the trip go?")
	}
	return trip, nil
}

// findDestination looks up a place by its name, which its state and country may
// follow after commas. A place that is not known only gets its name, as in the
// web app.
func (c *caller) findDestination(ctx context.Context, text string) (newDestination, error) {
	parts := strings.Split(text, ",")
	// A name can have a comma itself, so the longest name is tried first
	for i := len(parts); i > 0; i-- {
		found, err := datasets.FindPlaces(ctx, c.app, strings.Join(parts[:i], ","), 200, 0)
		if err != nil {
			return newDestination{}, fmt.Errorf("could not search the places: %w", err)
		}
		found = slices.DeleteFunc(found, func(p datasets.FoundPlace) bool { return p.Match != 0 })
		if len(found) == 0 {
			continue
		}

		var there []datasets.FoundPlace
		for _, p := range found {
			if textmatch.Fold(placeLabel(p)) == textmatch.Fold(text) {
				// just what is offered to choose from
				there = []datasets.FoundPlace{p}
				break
			}
			if isIn(p, parts[i:]) {
				there = append(there, p)
			}
		}
		elsewhere := len(there) == 0
		if elsewhere {
			there = found
		}

		labels := []string{}
		for _, p := range there {
			if label := placeLabel(p); !slices.Contains(labels, label) && len(labels) < maxPlaceChoices {
				labels = append(labels, label)
			}
		}
		if elsewhere || len(labels) > 1 {
			return newDestination{text: text, choices: labels}, nil
		}
		p := there[0]
		return newDestination{text: labels[0], known: true, place: types.Destination{
			Id: p.Id, Name: p.Name, StateName: p.StateName, CountryName: p.CountryName,
			Latitude: p.Latitude, Longitude: p.Longitude, TimeZone: p.TimeZone,
		}}, nil
	}
	return newDestination{text: text, place: types.Destination{Id: "create_new_" + security.RandomString(21), Name: text}}, nil
}

// countryCodes are the short names people use that are not the country's code.
var countryCodes = map[string]string{"uk": "gb", "usa": "us"}

// isIn reports whether a place is in all of the regions, which are states or
// countries by name or code.
func isIn(p datasets.FoundPlace, regions []string) bool {
	for _, region := range regions {
		region = textmatch.Fold(region)
		region = firstOf(countryCodes[region], region)
		if !slices.ContainsFunc([]string{p.StateName, p.CountryName, p.StateCode, p.CountryCode}, func(name string) bool { return textmatch.Fold(name) == region }) {
			return false
		}
	}
	return true
}

func placeLabel(p datasets.FoundPlace) string {
	label := p.Name
	for _, region := range []string{p.StateName, p.CountryName} {
		if region != "" {
			label += ", " + region
		}
	}
	return label
}

func (trip *newTrip) about() string {
	if trip.name == "" {
		return "Creating your trip"
	}
	return fmt.Sprintf("Creating your trip %q", trip.name)
}

// form gives the whole trip as a form, with what is known filled in.
func (trip *newTrip) form() []formField {
	fields := []formField{
		{name: "name", title: "Name", value: trip.name, required: true, maxLength: maxTripName},
		{name: "startDate", title: "First day", value: trip.start, required: true, format: "date"},
		{name: "endDate", title: "Last day", value: trip.end, required: true, format: "date"},
	}
	destinations := trip.destinations
	if len(destinations) == 0 {
		destinations = []newDestination{{}}
	}
	for i, destination := range destinations {
		field := formField{name: destinationField(i), title: "Destination", value: destination.text, choices: destination.choices}
		if len(destinations) > 1 {
			field.title = fmt.Sprintf("Destination %d", i+1)
		}
		if len(destination.choices) > 0 {
			field.title += ": " + destination.text
			field.required = true
		} else {
			field.description = "A city or town, with its state or country"
		}
		fields = append(fields, field)
	}
	return fields
}

func destinationField(i int) string { return fmt.Sprintf("destination%d", i+1) }

// with takes over what the user filled in. The form had the whole trip, so
// what they emptied is gone.
func (in CreateTripInput) with(answer formContent) CreateTripInput {
	in.Name, in.StartDate, in.EndDate, in.Destinations = answer.text("name"), answer.text("startDate"), answer.text("endDate"), nil
	for i := range maxDestinations {
		in.Destinations = append(in.Destinations, answer.text(destinationField(i)))
	}
	return in
}
