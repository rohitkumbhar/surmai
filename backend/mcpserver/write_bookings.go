package mcpserver

import (
	"backend/datasets"
	"backend/explore"
	"backend/localtime"
	"backend/pois"
	"backend/settings"
	"backend/textmatch"
	bt "backend/types"
	"encoding/json"
	"errors"
	"fmt"
	"reflect"
	"slices"
	"strings"
	"time"
	"unicode"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/types"
)

// The tools that add and change bookings. They save what the web app's forms
// save, including the airports and the places, which hold the coordinates and
// the time zones that the map and the itinerary need.
//
// Adding and changing a booking is the same work: to change one, whatever is
// not given is taken from the booking, and only what is different is saved.

// bookingCall is one call that adds a booking, or changes current.
type bookingCall struct {
	tool    string
	trip    *core.Record
	answer  formContent
	current *core.Record
	// confirmed is that the user confirmed what the tool asked about before,
	// as told by an assistant that had to ask them itself
	confirmed bool
	// kept are fields whose answers another form needs again
	kept []formField
}

// newCall begins a call to add a booking to a trip, or to change the one with
// an id. kind is the type of a transportation, and what is what people call it.
func (c *caller) newCall(tool, tripId, collection, kind, what string, id *string, confirmed bool) (bookingCall, error) {
	trip, err := c.writableTrip(tripId)
	if err != nil {
		return bookingCall{}, err
	}
	call := bookingCall{tool: tool, trip: trip, confirmed: confirmed && !c.canAskUser()}
	if id != nil {
		record, err := c.app.FindRecordById(collection, *id)
		if err != nil || record.GetString("trip") != trip.Id || kind != "" && record.GetString("type") != kind {
			return bookingCall{}, fmt.Errorf("there is no such %s on this trip. get_trip gives their ids", what)
		}
		call.current = record
	}
	call.answer, err = c.formAnswer(call.outcome(what))
	return call, err
}

func (call bookingCall) outcome(what string) string {
	if call.current != nil {
		return "the " + what + " was not changed"
	}
	return "no " + what + " was added"
}

// about says what a form is for. booking is such as "stay at Ritz".
func (call bookingCall) about(booking string) string {
	trip := strings.Join(strings.Fields(call.trip.GetString("name")), " ")
	if call.current != nil {
		return fmt.Sprintf("Changing your %s on the trip %q", booking, trip)
	}
	return fmt.Sprintf("Adding your %s to the trip %q", booking, trip)
}

// was gives a value of the booking that is changed.
func (call bookingCall) was(field string) string {
	if call.current == nil {
		return ""
	}
	return call.current.GetString(field)
}

func (call bookingCall) wasAt(field string) time.Time {
	if call.current == nil {
		return time.Time{}
	}
	return call.current.GetDateTime(field).Time()
}

// metadata of the booking that is changed; it is empty for a new one.
func (call bookingCall) metadata() map[string]any {
	metadata := map[string]any{}
	if call.current != nil {
		_ = call.current.UnmarshalJSONField("metadata", &metadata)
	}
	return metadata
}

func textOf(values map[string]any, key string) string {
	text, _ := values[key].(string)
	return text
}

func placeOf(values map[string]any, key string) map[string]any {
	place, _ := values[key].(map[string]any)
	return place
}

// ---- bookings the trip may have already

const (
	addAnother = "It is another one, so add it"
	sameField  = "sameBooking"
)

// alike describes the bookings of a trip that a new one may be the same as.
type alike struct {
	what       string // flight
	updateTool string
	idName     string // flightId
	collection string
	where      dbx.HashExp
	timeField  string
	at         *moment
	describe   func(r *core.Record) string // the one that leaves at 10:00
	// repeats tells whether one at the same time is the same booking, and the
	// call one that was made again: saveBooking refuses that. By default it is.
	repeats func(r *core.Record) bool
}

// findSame looks for bookings on the day of a new one, and asks whether it is
// one of them. When the user says so, the call changes that one instead. asking
// is that it added the question, which goes before one about an unknown time:
// the booking that is there has its times.
func (c *caller) findSame(call *bookingCall, a alike, questions *[]string, fields *[]formField, notes *[]string) (asking bool, err error) {
	day, known := a.at.onDay()
	if call.current != nil || call.confirmed || !known {
		return false, nil
	}
	records, err := c.app.FindAllRecords(a.collection, dbx.HashExp{"trip": call.trip.Id}, a.where,
		dbx.NewExp(a.timeField+" >= {:from} AND "+a.timeField+" < {:until}", dbx.Params{
			"from": day.Format(types.DefaultDateLayout), "until": day.AddDate(0, 0, 1).Format(types.DefaultDateLayout),
		}))
	if err != nil {
		return false, fmt.Errorf("could not look for a %s that is there already: %w", a.what, err)
	}
	if len(records) == 0 {
		return false, nil
	}

	if at, known := a.at.exactly(); known && slices.ContainsFunc(records, func(r *core.Record) bool {
		return r.GetDateTime(a.timeField).Time().Equal(at) && (a.repeats == nil || a.repeats(r))
	}) {
		return false, nil
	}

	choice := call.answer.text(sameField)
	field := formField{name: sameField, title: "Is it the same one?", value: choice, required: true}
	descriptions, ids := []string{}, []string{}
	for _, record := range records {
		description := a.describe(record)
		label := "Change " + description
		if choice == label {
			call.current = record
		}
		if !slices.Contains(field.choices, label) {
			field.choices = append(field.choices, label)
			descriptions = append(descriptions, description)
			ids = append(ids, fmt.Sprintf("If it is %s, use %s with %s %s instead.", description, a.updateTool, a.idName, record.Id))
		}
	}
	field.choices = append(field.choices, addAnother)
	*fields = append(*fields, field)
	if choice == addAnother || call.current != nil {
		return false, nil
	}
	*questions = append(*questions, fmt.Sprintf("The trip already has a %s on %s: %s. Is it the same one?", a.what, day.Format(dayInWords), strings.Join(descriptions, "; ")))
	*notes = append(append(*notes, ids...), fmt.Sprintf("If the user says it is another one, call %s again with confirmed set to true.", call.tool))
	return true, nil
}

// ---- where a booking is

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

// spots are the places on the map that a name can mean.
type spots struct {
	one       *explore.Suggestion  // when there is no doubt which it is
	several   []explore.Suggestion // otherwise
	many      bool                 // too many to list, such as the hotels of a chain
	preparing bool                 // the places around the city are still being fetched
}

// findSpots looks for something by its name among the places this server keeps
// around a city.
func (c *caller) findSpots(city bt.Destination, question explore.Question) spots {
	config := settings.FetchPlacesExplorer(c.app)
	lat, lon, ok := pois.Coordinates(city)
	if !config.Enabled || !ok {
		return spots{}
	}
	question.Hidden, question.Chosen = config.HiddenCategories, city.Id
	question.Near = []explore.Destination{{Id: city.Id, Latitude: lat, Longitude: lon}}

	var result spots
	for _, text := range namesOnMap(question.Text, city) {
		question.Text = text
		found, err := pois.Suggest(c.app, c.user.Id, question, time.Now())
		if err != nil {
			// the booking can do without
			c.app.Logger().Warn("Could not look for a place on the map", "error", err)
			return spots{}
		}
		result.preparing = found.Preparing
		name := textmatch.Fold(text)
		var same, longer []explore.Suggestion
		for _, p := range found.Places {
			if textmatch.Fold(p.Name) == name || textmatch.Fold(p.NameEn) == name {
				same = append(same, p)
			} else if strings.HasPrefix(textmatch.Fold(p.Name), name+" ") {
				longer = append(longer, p)
			}
		}
		switch {
		case len(same) == 1 && len(longer) == 0: // or else it is the name of a chain
			result.one = &same[0]
			return result
		case len(found.Places) == 1:
			result.one = &found.Places[0]
			return result
		case len(found.Places) >= explore.MaxSuggestions:
			result.many = true
			return result
		case len(found.Places) > 1:
			result.several = found.Places
			return result
		}
	}
	return result
}

// commonWords say what a place is, not which.
var commonWords = []string{"hotel", "hostel", "motel", "inn", "station", "gare", "the", "a", "an", "le", "la", "de", "of", "in", "at"}

// namesOnMap gives what the map can call something: its name as it is given,
// then without the city, which people add, and then without the common words.
func namesOnMap(name string, city bt.Destination) []string {
	where := nameWords(city.Name + " " + city.StateName + " " + city.CountryName)
	withoutCity := slices.DeleteFunc(nameWords(name), func(word string) bool { return slices.Contains(where, word) })
	telling := slices.DeleteFunc(slices.Clone(withoutCity), func(word string) bool { return slices.Contains(commonWords, word) })
	if len(telling) == 0 {
		return []string{name}
	}
	return []string{name, strings.Join(withoutCity, " "), strings.Join(telling, " ")}
}

func nameWords(name string) []string {
	return strings.FieldsFunc(datasets.SearchText(name), func(r rune) bool { return !unicode.IsLetter(r) && !unicode.IsNumber(r) })
}

// spotLabel is a place with its address.
func spotLabel(spot *explore.Suggestion) string {
	if spot.Address == "" || strings.Contains(spot.Name, spot.Address) {
		return spot.Name
	}
	return spot.Name + ", " + spot.Address
}

// locationOf is where a spot is, as the web app keeps it: only with the
// address it goes with.
func locationOf(spot *explore.Suggestion, address string) map[string]any {
	return map[string]any{"id": spot.Id, "name": spot.Name, "latitude": spot.Latitude, "longitude": spot.Longitude, "address": address}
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

// ---- saving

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

// booking is what saveBooking saves.
type booking struct {
	collection string
	fields     map[string]any
	metadata   map[string]any

	// a new booking with the same values, and name if there is one, is a duplicate
	same      dbx.HashExp
	sameName  string
	duplicate string

	cost               map[string]any
	costName, category string
	on                 time.Time
}

// put sets a value that was given. What was not given is left as it is.
func put(values map[string]any, key, value string) {
	if value = strings.TrimSpace(value); value != "" {
		values[key] = value
	}
}

// saved is a booking as it was, when it was there, and as it is now, with the
// expenses they are linked to.
type saved struct {
	before, after         *core.Record
	costBefore, costAfter map[string]*core.Record
}

// saveBooking adds a booking and its expense, or changes the one of the call.
// Either all of it is saved or nothing. A call to add one that is made again,
// because its answer was lost, does not add it twice.
func (c *caller) saveBooking(call bookingCall, b booking) (saved, error) {
	result := saved{costBefore: map[string]*core.Record{}, costAfter: map[string]*core.Record{}}
	err := c.app.RunInTransaction(func(txApp core.App) error {
		collection, err := txApp.FindCollectionByNameOrId(b.collection)
		if err != nil {
			return err
		}

		record := core.NewRecord(collection)
		metadata := map[string]any{}
		var expense *core.Record
		if call.current == nil {
			existing, err := txApp.FindAllRecords(collection, dbx.HashExp{"trip": call.trip.Id}, b.same)
			if err != nil {
				return err
			}
			if slices.ContainsFunc(existing, func(r *core.Record) bool {
				return b.sameName == "" || textmatch.Fold(r.GetString("name")) == textmatch.Fold(b.sameName)
			}) {
				return errors.New(b.duplicate)
			}
			record.Set("trip", call.trip.Id)
		} else {
			// as it is now, so that what somebody else changed in the meantime is kept
			if record, err = txApp.FindRecordById(collection, call.current.Id); err != nil {
				return errors.New("it is not on the trip anymore")
			}
			result.before = record.Fresh()
			_ = record.UnmarshalJSONField("metadata", &metadata)
			if found, err := txApp.FindRecordById("trip_expenses", record.GetString("expenseId")); err == nil && found.GetString("trip") == call.trip.Id {
				expense = found
				result.costBefore[found.Id], result.costAfter[found.Id] = found.Fresh(), found
			}
		}

		record.Load(b.fields)
		for key, value := range b.metadata {
			if value == nil {
				delete(metadata, key)
			} else {
				metadata[key] = value
			}
		}
		record.Set("metadata", metadata)
		if b.cost != nil {
			if expense == nil {
				if expense, err = addCost(txApp, call.trip, b.costName, b.category, b.on, b.cost); err != nil {
					return err
				}
				result.costAfter[expense.Id] = expense
			} else {
				expense.Set("cost", b.cost)
				if err := txApp.Save(expense); err != nil {
					return fmt.Errorf("could not save the cost: %w", err)
				}
			}
			record.Set("cost", b.cost)
			record.Set("expenseId", expense.Id)
		}
		if err := txApp.Save(record); err != nil {
			return fmt.Errorf("could not save it: %w", err)
		}
		result.after = record
		return nil
	})
	return result, err
}

// Change is a detail of a booking that was changed.
type Change struct {
	Field string `json:"field"`
	From  string `json:"from,omitempty" jsonschema:"absent when it was empty"`
	To    string `json:"to,omitempty"`
}

// changesOf compares a booking in the shape the tools give it, or gives
// nothing when it is new.
func changesOf[T any](s saved, shape func(*core.Record, map[string]*core.Record) T) []Change {
	if s.before == nil {
		return nil
	}
	before, after := flat(shape(s.before, s.costBefore)), flat(shape(s.after, s.costAfter))
	names := map[string]bool{}
	for name := range before {
		names[name] = true
	}
	for name := range after {
		names[name] = true
	}
	changes := []Change{}
	for name := range names {
		if before[name] != after[name] {
			changes = append(changes, Change{Field: name, From: before[name], To: after[name]})
		}
	}
	slices.SortFunc(changes, func(a, b Change) int { return strings.Compare(a.Field, b.Field) })
	return changes
}

// flat gives the values of a booking as text, by their JSON names.
func flat(shape any) map[string]string {
	encoded, _ := json.Marshal(shape)
	var values map[string]any
	_ = json.Unmarshal(encoded, &values)
	texts := map[string]string{}
	for name, value := range values {
		switch v := value.(type) {
		case map[string]any:
			if name == "cost" {
				texts[name] = strings.TrimSpace(fmt.Sprintf("%v %v", v["amount"], v["currency"]))
				continue
			}
			for detail, value := range v {
				texts[detail] = fmt.Sprint(value)
			}
		default:
			texts[name] = fmt.Sprint(v)
		}
	}
	return texts
}

const nothingChanged = "Nothing was different, so nothing was changed."

// samePlace reports whether two places as they are saved are the same.
func samePlace(a, b any) bool {
	encode := func(v any) (values map[string]any) {
		encoded, _ := json.Marshal(v)
		_ = json.Unmarshal(encoded, &values)
		return values
	}
	return reflect.DeepEqual(encode(a), encode(b))
}
