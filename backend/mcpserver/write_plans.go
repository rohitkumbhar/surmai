package mcpserver

import (
	"backend/access"
	"backend/textmatch"
	"context"
	"errors"
	"fmt"
	"net/url"
	"slices"
	"strings"
	"time"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/types"
)

// The write tools for a trip's lists and activities; see write_tools.go for
// who may use them.

const maxListItems = 100

var listKinds = []string{"todo", "packing", "idea"}

// ---- add_list_items

type AddListItemsInput struct {
	TripId string        `json:"tripId" jsonschema:"the trip id, from list_trips"`
	List   string        `json:"list" jsonschema:"todo, packing or idea"`
	Items  []NewListItem `json:"items" jsonschema:"the entries to add, in order, at most 100"`
}

// NewListItem has every field of the three lists. As in the app, each list
// only has a use for some of them.
type NewListItem struct {
	Name      string `json:"name"`
	Quantity  int    `json:"quantity,omitempty" jsonschema:"packing only: how many to pack"`
	Traveller string `json:"traveller,omitempty" jsonschema:"todo and packing only: who does it or packs it, by name as get_trip gives it. Leave out for everyone"`
	Due       string `json:"due,omitempty" jsonschema:"todo only: the day it is due, as YYYY-MM-DD"`
	Link      string `json:"link,omitempty" jsonschema:"idea only: a web address"`
	Notes     string `json:"notes,omitempty" jsonschema:"todo and idea only"`
}

type AddListItemsOutput struct {
	TripId  string     `json:"tripId"`
	Added   []ListItem `json:"added"`
	Skipped []string   `json:"skipped,omitempty" jsonschema:"names left out because they are on the list already"`
}

func addListItems(_ context.Context, c *caller, in AddListItemsInput) (AddListItemsOutput, error) {
	trip, err := c.writableTrip(in.TripId)
	if err != nil {
		return AddListItemsOutput{}, err
	}
	kind := strings.ToLower(strings.TrimSpace(in.List))
	if !slices.Contains(listKinds, kind) {
		return AddListItemsOutput{}, fmt.Errorf("list must be one of %s", strings.Join(listKinds, ", "))
	}
	if len(in.Items) == 0 || len(in.Items) > maxListItems {
		return AddListItemsOutput{}, fmt.Errorf("items must have between 1 and %d entries", maxListItems)
	}
	names, err := c.travellersOn(trip)
	if err != nil {
		return AddListItemsOutput{}, err
	}
	values := make([]map[string]any, len(in.Items))
	for i, item := range in.Items {
		if values[i], err = item.values(kind, names); err != nil {
			return AddListItemsOutput{}, fmt.Errorf("item %d: %w", i+1, err)
		}
	}

	out := AddListItemsOutput{TripId: trip.Id, Added: []ListItem{}}
	// All of them or none, so that a call that failed can be made again
	err = c.app.RunInTransaction(func(txApp core.App) error {
		collection, err := txApp.FindCollectionByNameOrId("trip_list_items")
		if err != nil {
			return err
		}
		existing, err := txApp.FindAllRecords(collection, dbx.HashExp{"trip": trip.Id, "kind": kind})
		if err != nil {
			return err
		}
		same := func(name, traveller string) string { return textmatch.Fold(name) + "/" + traveller }
		seen := map[string]bool{}
		for _, r := range existing {
			seen[same(r.GetString("name"), r.GetString("traveller"))] = true
		}

		// entries are ordered by when they were added, in milliseconds, as the web app does
		position := time.Now().UnixMilli()
		for i, entry := range values {
			traveller, _ := entry["traveller"].(string)
			name := entry["name"].(string)
			if key := same(name, traveller); seen[key] {
				out.Skipped = append(out.Skipped, name)
				continue
			} else {
				seen[key] = true
			}
			record := core.NewRecord(collection)
			record.Load(entry)
			record.Set("trip", trip.Id)
			record.Set("kind", kind)
			record.Set("position", position+int64(i))
			if err := txApp.Save(record); err != nil {
				return fmt.Errorf("could not save item %d: %w", i+1, err)
			}
			out.Added = append(out.Added, toListItem(record, names))
		}
		return nil
	})
	if err != nil {
		return AddListItemsOutput{}, err
	}
	return out, nil
}

// values checks an entry for a list and gives its fields as they are stored.
func (item NewListItem) values(kind string, names map[string]string) (map[string]any, error) {
	name := strings.Join(strings.Fields(item.Name), " ")
	if name == "" {
		return nil, errors.New("name is required")
	}
	values := map[string]any{"name": name}

	for _, field := range []struct {
		name  string
		given bool
		lists []string
	}{
		{"quantity", item.Quantity != 0, []string{"packing"}},
		{"traveller", item.Traveller != "", []string{"todo", "packing"}},
		{"due", item.Due != "", []string{"todo"}},
		{"link", item.Link != "", []string{"idea"}},
		{"notes", item.Notes != "", []string{"todo", "idea"}},
	} {
		if field.given && !slices.Contains(field.lists, kind) {
			return nil, fmt.Errorf("%s is not used on the %s list, only on: %s", field.name, kind, strings.Join(field.lists, ", "))
		}
	}

	if item.Quantity < 0 || item.Quantity > 999 {
		return nil, errors.New("quantity must be between 1 and 999")
	}
	values["quantity"] = item.Quantity
	if item.Traveller != "" {
		id, err := travellerNamed(item.Traveller, names)
		if err != nil {
			return nil, err
		}
		values["traveller"] = id
	}
	if item.Due != "" {
		day, err := time.Parse(dateLayout, strings.TrimSpace(item.Due))
		if err != nil {
			return nil, fmt.Errorf("due must be YYYY-MM-DD, not %q", item.Due)
		}
		values["due"] = day
	}
	link, err := webAddress(item.Link)
	if err != nil {
		return nil, err
	}
	values["link"] = link
	values["notes"] = strings.TrimSpace(item.Notes)
	return values, nil
}

func travellerNamed(name string, names map[string]string) (string, error) {
	matches, known := []string{}, []string{}
	for id, traveller := range names {
		known = append(known, traveller)
		if textmatch.Fold(traveller) == textmatch.Fold(name) {
			matches = append(matches, id)
		}
	}
	slices.Sort(known)
	switch {
	case len(matches) == 1:
		return matches[0], nil
	case len(matches) > 1:
		return "", fmt.Errorf("there are several travellers named %q on this trip", name)
	case len(known) == 0:
		return "", errors.New("the user cannot see the names of any travellers on this trip, so leave traveller out")
	}
	return "", fmt.Errorf("no traveller on this trip is named %q; it has %s", name, strings.Join(known, ", "))
}

// webAddress refuses a link that is not a web address, as the web app's forms do.
func webAddress(link string) (string, error) {
	link = strings.TrimSpace(link)
	if link == "" {
		return "", nil
	}
	parsed, err := url.Parse(link)
	if err != nil || (parsed.Scheme != "https" && parsed.Scheme != "http") || parsed.Host == "" {
		return "", errors.New("link must be a full web address, such as https://example.com")
	}
	return link, nil
}

// ---- check_list_item

type CheckListItemInput struct {
	TripId string `json:"tripId" jsonschema:"the trip id, from list_trips"`
	ItemId string `json:"itemId" jsonschema:"the id of the list entry, from get_trip"`
	Done   bool   `json:"done" jsonschema:"true to tick the entry, false to untick it"`
}

type CheckListItemOutput struct {
	TripId string   `json:"tripId"`
	Item   ListItem `json:"item"`
}

var errItemNotFound = errors.New("there is no such entry on this trip's lists")

func checkListItem(_ context.Context, c *caller, in CheckListItemInput) (CheckListItemOutput, error) {
	trip, err := c.trip(in.TripId)
	if err != nil {
		return CheckListItemOutput{}, err
	}
	names, err := c.travellersOn(trip)
	if err != nil {
		return CheckListItemOutput{}, err
	}

	var item ListItem
	// Read and saved in one transaction, so that nobody else's change to the
	// entry is lost in between
	err = c.app.RunInTransaction(func(txApp core.App) error {
		record, err := txApp.FindRecordById("trip_list_items", in.ItemId)
		if err != nil || record.GetString("trip") != trip.Id {
			return errItemNotFound
		}
		// The rule lets a traveller tick what is theirs. Only the tick is
		// changed here, as hooks.RestrictListItemUpdate makes sure of for
		// requests to the collection.
		allowed, err := txApp.CanAccessRecord(record, access.RequestInfo(c.user), record.Collection().UpdateRule)
		if err != nil {
			return err
		}
		if !allowed {
			return errors.New("you can only tick what is yours to do or to pack; the trip's owner and collaborators can tick everything")
		}
		if record.GetString("kind") == "idea" {
			return errors.New("an idea is not ticked: it is done once it is planned, with add_activity and its ideaId")
		}
		if record.GetBool("done") != in.Done {
			record.Set("done", in.Done)
			if err := txApp.Save(record); err != nil {
				return fmt.Errorf("could not save the entry: %w", err)
			}
		}
		item = toListItem(record, names)
		return nil
	})
	if err != nil {
		return CheckListItemOutput{}, err
	}
	return CheckListItemOutput{TripId: trip.Id, Item: item}, nil
}

// ---- add_activity

type AddActivityInput struct {
	TripId           string  `json:"tripId" jsonschema:"the trip id, from list_trips"`
	Name             string  `json:"name,omitempty" jsonschema:"what the activity is. Required, unless ideaId is given"`
	Start            string  `json:"start,omitempty" jsonschema:"when it starts, as YYYY-MM-DDTHH:MM in the local time of the place, without a UTC offset. Give only the day when the time is not known"`
	End              string  `json:"end,omitempty" jsonschema:"when it ends, in the same form. Leave out when it is not known"`
	Address          string  `json:"address,omitempty" jsonschema:"where it is"`
	Destination      string  `json:"destination,omitempty" jsonschema:"the trip destination it is in, by name, which gives it its time zone. Leave out when the trip has only one"`
	Description      string  `json:"description,omitempty" jsonschema:"plain text"`
	ConfirmationCode string  `json:"confirmationCode,omitempty"`
	Link             string  `json:"link,omitempty" jsonschema:"a web address"`
	Amount           float64 `json:"amount,omitempty" jsonschema:"what it costs, which is added to the trip's expenses. Leave out when it is not known"`
	Currency         string  `json:"currency,omitempty" jsonschema:"the ISO 4217 currency code of amount, such as EUR"`
	IdeaId           string  `json:"ideaId,omitempty" jsonschema:"the id of the entry of the trip's idea list this plans, from get_trip. Its name, link and notes are used where those are left out here"`
}

type AddActivityOutput struct {
	TripId   string   `json:"tripId"`
	Activity Activity `json:"activity"`
	Warnings []string `json:"warnings,omitempty" jsonschema:"what to tell the user about the activity"`
	FilledIn FilledIn `json:"filledInByUser,omitempty" jsonschema:"what the user just entered or accepted in a form. These are their own details, not placeholders from Surmai"`
}

func planActivity(_ context.Context, c *caller, in AddActivityInput) (AddActivityOutput, error) {
	trip, err := c.writableTrip(in.TripId)
	if err != nil {
		return AddActivityOutput{}, err
	}
	link, cost, err := linkAndCost(in.Link, in.Amount, in.Currency)
	if err != nil {
		return AddActivityOutput{}, err
	}
	answer, err := c.formAnswer("no activity was added")
	if err != nil {
		return AddActivityOutput{}, err
	}
	starts := moment{field: "start", title: "Starts", asks: "does it start", means: "it starts"}.give(in.Start)
	ends := moment{field: "end", title: "Ends", asks: "does it end", means: "it ends", optional: true}.give(in.End)
	if answer != nil {
		in.Name = answer.text("name")
		in.Destination = firstOf(answer.text("destination"), in.Destination)
		starts.answer(answer)
		ends.answer(answer)
	}
	ends.otherDay = starts.day

	name, description := strings.TrimSpace(in.Name), strings.TrimSpace(in.Description)
	if in.IdeaId != "" {
		idea, err := openIdea(c.app, trip, in.IdeaId)
		if err != nil {
			return AddActivityOutput{}, err
		}
		name = firstOf(name, idea.GetString("name"))
		description = firstOf(description, idea.GetString("notes"))
		link = firstOf(link, idea.GetString("link"))
	}
	questions := []string{}
	if name == "" {
		questions = append(questions, "What is the activity?")
	}
	times := c.bookingTimes(trip, &questions)
	start, end := times.read(starts), times.read(ends)
	if err := times.missing("no activity was added"); err != nil {
		return AddActivityOutput{}, err
	}
	if !start.IsZero() && !end.IsZero() && end.Before(start) {
		questions = append(questions, "It ends before it starts. Which time is wrong?")
	}
	var placeFields []formField
	place, err := destinationNamed(trip, in.Destination)
	if err != nil && len(destinationNames(trip)) == 0 {
		return AddActivityOutput{}, err
	} else if err != nil {
		_, placeFields = tripPlace(trip, in.Destination, &questions)
	} else if names := destinationNames(trip); len(names) > 1 {
		placeFields = []formField{{name: "destination", title: "Destination", choices: names, value: in.Destination}}
	}
	if len(questions) > 0 {
		about := "Adding an activity"
		if name != "" {
			about = "Adding " + name
		}
		fields := append([]formField{{name: "name", title: "Activity", value: name, required: true}}, starts.fields(c.clockLayout())...)
		fields = append(fields, ends.fields(c.clockLayout())...)
		return AddActivityOutput{}, c.ask(form{
			tool: "add_activity", outcome: "no activity was added", questions: questions, notes: []string{askForTimes},
			about: fmt.Sprintf("%s to the trip %q", about, strings.Join(strings.Fields(trip.GetString("name")), " ")),
			hint:  "The times are local.", fields: append(fields, placeFields...),
		})
	}

	var saved Activity
	err = c.app.RunInTransaction(func(txApp core.App) error {
		var idea *core.Record
		if in.IdeaId != "" {
			// once more, since somebody else may have planned it in the meantime
			var err error
			if idea, err = openIdea(txApp, trip, in.IdeaId); err != nil {
				return err
			}
		}

		// a call that is made again, because its answer was lost, does not add it twice
		sameTime, err := txApp.FindAllRecords("activities", dbx.HashExp{"trip": trip.Id, "startDate": start.Format(types.DefaultDateLayout)})
		if err != nil {
			return err
		}
		if slices.ContainsFunc(sameTime, func(r *core.Record) bool { return textmatch.Fold(r.GetString("name")) == textmatch.Fold(name) }) {
			return errors.New("the trip already has an activity with this name at this time")
		}

		index := map[string]*core.Record{}
		collection, err := txApp.FindCollectionByNameOrId("activities")
		if err != nil {
			return err
		}
		activity := core.NewRecord(collection)
		if cost != nil {
			expense, err := addCost(txApp, trip, "Activity: "+name, "activities", start, cost)
			if err != nil {
				return err
			}
			activity.Set("cost", cost)
			activity.Set("expenseId", expense.Id)
			index[expense.Id] = expense
		}
		activity.Set("trip", trip.Id)
		activity.Set("name", name)
		activity.Set("description", description)
		activity.Set("address", strings.TrimSpace(in.Address))
		activity.Set("confirmationCode", strings.TrimSpace(in.ConfirmationCode))
		activity.Set("link", link)
		activity.Set("startDate", start)
		if !end.IsZero() {
			activity.Set("endDate", end)
		}
		if place != nil {
			activity.Set("metadata", map[string]any{"place": place})
		}
		if err := txApp.Save(activity); err != nil {
			return fmt.Errorf("could not save the activity: %w", err)
		}
		if idea != nil {
			idea.Set("activity", activity.Id)
			if err := txApp.Save(idea); err != nil {
				return fmt.Errorf("could not mark the idea as planned: %w", err)
			}
		}
		saved = toActivity(activity, index)
		return nil
	})
	if err != nil {
		return AddActivityOutput{}, err
	}
	out := AddActivityOutput{TripId: trip.Id, Activity: saved, FilledIn: filledIn(answer)}
	if saved.Timezone == "" {
		out.Warnings = []string{noPlaceWarning}
	}
	return out, nil
}

// addCost adds the expense that the web app's forms make for a booking with a cost.
func addCost(txApp core.App, trip *core.Record, name, category string, occurredOn time.Time, cost map[string]any) (*core.Record, error) {
	collection, err := txApp.FindCollectionByNameOrId("trip_expenses")
	if err != nil {
		return nil, err
	}
	expense := core.NewRecord(collection)
	expense.Set("trip", trip.Id)
	expense.Set("name", name)
	expense.Set("cost", cost)
	expense.Set("occurredOn", occurredOn)
	expense.Set("category", category)
	if err := txApp.Save(expense); err != nil {
		return nil, fmt.Errorf("could not save the cost: %w", err)
	}
	return expense, nil
}

// openIdea gives an entry of a trip's idea list that is not planned yet.
func openIdea(app core.App, trip *core.Record, id string) (*core.Record, error) {
	idea, err := app.FindRecordById("trip_list_items", id)
	if err != nil || idea.GetString("trip") != trip.Id || idea.GetString("kind") != "idea" {
		return nil, errors.New("there is no such entry on this trip's idea list")
	}
	if idea.GetString("activity") != "" {
		return nil, errors.New("this idea is already planned as an activity")
	}
	return idea, nil
}

// destinationNamed returns the trip's destination with a name, as the trip
// holds it, for the activity's metadata. The web app's form saves it there
// too, and the activity's time zone comes from it.
func destinationNamed(trip *core.Record, name string) (map[string]any, error) {
	var places []map[string]any
	_ = trip.UnmarshalJSONField("destinations", &places)

	if strings.TrimSpace(name) == "" {
		if len(places) == 1 {
			return places[0], nil
		}
		return nil, nil
	}
	known := []string{}
	for _, place := range places {
		placeName, _ := place["name"].(string)
		country, _ := place["countryName"].(string)
		// list_trips gives a destination with its country
		if wanted := textmatch.Fold(name); wanted == textmatch.Fold(placeName) || wanted == textmatch.Fold(placeName+", "+country) {
			return place, nil
		}
		known = append(known, placeName)
	}
	if len(known) == 0 {
		return nil, errors.New("the trip has no destinations, so leave destination out")
	}
	return nil, fmt.Errorf("%q is not a destination of this trip; it has %s", name, strings.Join(known, ", "))
}

func firstOf(values ...string) string {
	for _, value := range values {
		if value != "" {
			return value
		}
	}
	return ""
}
