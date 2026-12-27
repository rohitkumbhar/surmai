package migrations

import (
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	m "ganigeorgiev.com/pocketbase/pocketbase/migrations"
)

// The trip journal: what someone wrote about a day of a trip. Every note is a
// record of its own with its own author, so that two people writing about the
// same day, one of them offline, never overwrite each other.
//
// Everyone who may read the trip reads the whole journal and may write in it,
// also someone who is on the trip only as a traveller. A note is changed by
// its author alone. The owner and the collaborators may delete any note, and
// may change one without an author: it came with an imported trip, or its
// author's account is gone.
func init() {
	m.Register(func(app core.App) error {
		if existing, _ := app.FindCollectionByNameOrId("trip_journal"); existing != nil {
			return nil
		}
		trips, err := app.FindCollectionByNameOrId("trips")
		if err != nil {
			return err
		}
		users, err := app.FindCollectionByNameOrId("users")
		if err != nil {
			return err
		}

		journal := core.NewBaseCollection("trip_journal")
		journal.Fields.Add(
			&core.RelationField{
				Name: "trip", Required: true, CollectionId: trips.Id, CascadeDelete: true, MaxSelect: 1,
			},
			// Emptied when the account is deleted: the note stays with the trip
			&core.RelationField{Name: "author", CollectionId: users.Id, MaxSelect: 1},
			// Users cannot read each other's accounts, so the name is kept
			// here; see hooks.SignJournalNote
			&core.TextField{Name: "authorName"},
			// The day it is about, stored as midnight like other days
			&core.DateField{Name: "day", Required: true},
			&core.TextField{Name: "text", Required: true, Max: 10000},
			&core.AutodateField{Name: "created", OnCreate: true},
			&core.AutodateField{Name: "updated", OnCreate: true, OnUpdate: true},
		)
		journal.AddIndex("idx_trip_journal_trip", false, "trip, day", "")
		journal.AddIndex("idx_trip_journal_author", false, "author", "")

		const own = `(author = @request.auth.id && ` + tripContentReadable + `)`
		const withoutAuthor = `(author = "" && ` + tripContentWritable + `)`
		const keepsSameAuthor = `(@request.body.author:isset = false || @request.body.author = author)`

		journal.ListRule = rule(tripContentReadable)
		journal.ViewRule = rule(tripContentReadable)
		journal.CreateRule = rule(own)
		journal.UpdateRule = rule("("+own+" || "+withoutAuthor+")", keepsSameTrip, keepsSameAuthor)
		journal.DeleteRule = rule("(" + own + " || " + tripContentWritable + ")")

		return app.Save(journal)
	}, func(app core.App) error {
		journal, err := app.FindCollectionByNameOrId("trip_journal")
		if err != nil {
			return err
		}
		return app.Delete(journal)
	})
}
