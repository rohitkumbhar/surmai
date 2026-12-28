package trips

// Readers that turn a trip's records into the exported types. They are shared
// by the trip archive export and the calendar (ICS) route, which previously
// kept its own near-identical copies.

import (
	bt "backend/types"
	"encoding/json"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

func byTrip(trip *core.Record) dbx.Expression {
	return dbx.NewExp("trip = {:tripId}", dbx.Params{"tripId": trip.Id})
}

// unmarshalField reads a JSON field into target. A field holding something
// other than the expected shape is reported and skipped rather than failing the
// whole export, since one malformed record should not make a trip unexportable.
func unmarshalField(app core.App, trip *core.Record, field string, target any) {
	raw := trip.GetString(field)
	if raw == "" {
		return
	}
	if err := json.Unmarshal([]byte(raw), target); err != nil {
		app.Logger().Error("Could not read trip field", "trip", trip.Id, "field", field, "error", err)
	}
}

// Destinations returns the trip's destinations.
func Destinations(app core.App, trip *core.Record) []bt.Destination {
	var destinations []bt.Destination
	unmarshalField(app, trip, "destinations", &destinations)
	return destinations
}

// Participants returns the trip's participants.
func Participants(app core.App, trip *core.Record) []bt.Participant {
	var participants []bt.Participant
	unmarshalField(app, trip, "participants", &participants)
	return participants
}

// Activities returns the trip's activities.
func Activities(app core.App, trip *core.Record) []*bt.Activity {
	records, _ := app.FindAllRecords("activities", byTrip(trip))

	var payload []*bt.Activity
	for _, r := range records {
		item := bt.Activity{
			Id:                   r.Id,
			Name:                 r.GetString("name"),
			Description:          r.GetString("description"),
			Address:              r.GetString("address"),
			StartDate:            r.GetDateTime("startDate"),
			EndDate:              r.GetDateTime("endDate"),
			Timezone:             r.GetString("timezone"),
			ConfirmationCode:     r.GetString("confirmationCode"),
			AttachmentReferences: r.GetStringSlice("attachmentReferences"),
			Link:                 r.GetString("link"),
			ExpenseId:            r.GetString("expenseId"),
			Travellers:           r.GetStringSlice("travellers"),
			BookedBy:             r.GetString("bookedBy"),
		}
		_ = r.UnmarshalJSONField("metadata", &item.Metadata)
		_ = r.UnmarshalJSONField("timezoneSource", &item.TimezoneSource)
		_ = r.UnmarshalJSONField("cost", &item.Cost)
		payload = append(payload, &item)
	}

	return payload
}

// Lodgings returns the trip's lodgings.
func Lodgings(app core.App, trip *core.Record) []*bt.Lodging {
	records, _ := app.FindAllRecords("lodgings", byTrip(trip))

	var payload []*bt.Lodging
	for _, r := range records {
		item := bt.Lodging{
			Id:                   r.Id,
			Type:                 r.GetString("type"),
			Name:                 r.GetString("name"),
			Address:              r.GetString("address"),
			StartDate:            r.GetDateTime("startDate"),
			EndDate:              r.GetDateTime("endDate"),
			Timezone:             r.GetString("timezone"),
			ConfirmationCode:     r.GetString("confirmationCode"),
			AttachmentReferences: r.GetStringSlice("attachmentReferences"),
			Link:                 r.GetString("link"),
			ExpenseId:            r.GetString("expenseId"),
			Travellers:           r.GetStringSlice("travellers"),
			BookedBy:             r.GetString("bookedBy"),
		}
		_ = r.UnmarshalJSONField("metadata", &item.Metadata)
		_ = r.UnmarshalJSONField("timezoneSource", &item.TimezoneSource)
		_ = r.UnmarshalJSONField("cost", &item.Cost)
		payload = append(payload, &item)
	}

	return payload
}

// Transportations returns the trip's transportations.
func Transportations(app core.App, trip *core.Record) []*bt.Transportation {
	records, _ := app.FindAllRecords("transportations", byTrip(trip))

	var payload []*bt.Transportation
	for _, r := range records {
		item := bt.Transportation{
			Id:                   r.Id,
			Type:                 r.GetString("type"),
			Origin:               r.GetString("origin"),
			Destination:          r.GetString("destination"),
			Departure:            r.GetDateTime("departureTime"),
			Arrival:              r.GetDateTime("arrivalTime"),
			DepartureTimezone:    r.GetString("departureTimezone"),
			ArrivalTimezone:      r.GetString("arrivalTimezone"),
			AttachmentReferences: r.GetStringSlice("attachmentReferences"),
			Link:                 r.GetString("link"),
			ExpenseId:            r.GetString("expenseId"),
			Travellers:           r.GetStringSlice("travellers"),
			BookedBy:             r.GetString("bookedBy"),
		}
		_ = r.UnmarshalJSONField("metadata", &item.Metadata)
		_ = r.UnmarshalJSONField("timezoneSource", &item.TimezoneSource)
		_ = r.UnmarshalJSONField("cost", &item.Cost)
		payload = append(payload, &item)
	}

	return payload
}

// Expenses returns the trip's expenses.
func Expenses(app core.App, trip *core.Record) []*bt.Expense {
	records, _ := app.FindAllRecords("trip_expenses", byTrip(trip))

	var payload []*bt.Expense
	for _, r := range records {
		item := bt.Expense{
			Id:                   r.Id,
			Name:                 r.GetString("name"),
			OccurredOn:           r.GetDateTime("occurredOn"),
			Notes:                r.GetString("notes"),
			Category:             r.GetString("category"),
			PaidBy:               r.GetString("paidBy"),
			AttachmentReferences: r.GetStringSlice("attachmentReferences"),
		}
		_ = r.UnmarshalJSONField("cost", &item.Cost)
		_ = r.UnmarshalJSONField("splits", &item.Splits)
		payload = append(payload, &item)
	}

	return payload
}

// ListItems returns the entries of the trip's to-do, packing and idea lists,
// in the order the app lists them.
func ListItems(app core.App, trip *core.Record) []*bt.ListItem {
	records := []*core.Record{}
	err := app.RecordQuery("trip_list_items").AndWhere(byTrip(trip)).OrderBy("position", "created").All(&records)
	if err != nil {
		app.Logger().Error("Could not read the lists of a trip", "trip", trip.Id, "error", err)
	}

	var payload []*bt.ListItem
	for _, r := range records {
		payload = append(payload, &bt.ListItem{
			Id:        r.Id,
			Kind:      r.GetString("kind"),
			Name:      r.GetString("name"),
			Done:      r.GetBool("done"),
			Quantity:  r.GetInt("quantity"),
			Traveller: r.GetString("traveller"),
			Due:       r.GetDateTime("due"),
			Link:      r.GetString("link"),
			Notes:     r.GetString("notes"),
			Activity:  r.GetString("activity"),
			Position:  r.GetFloat("position"),
		})
	}

	return payload
}

// Journal returns the notes of the trip's journal, day by day. They go with the
// names of their authors, not with their accounts, which mean nothing on
// another server.
func Journal(app core.App, trip *core.Record) []*bt.JournalNote {
	records := []*core.Record{}
	err := app.RecordQuery("trip_journal").AndWhere(byTrip(trip)).OrderBy("day", "created").All(&records)
	if err != nil {
		app.Logger().Error("Could not read the journal of a trip", "trip", trip.Id, "error", err)
	}

	var payload []*bt.JournalNote
	for _, r := range records {
		payload = append(payload, &bt.JournalNote{
			Day:    r.GetDateTime("day"),
			Text:   r.GetString("text"),
			Author: r.GetString("authorName"),
		})
	}

	return payload
}
