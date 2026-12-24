package migrations

import (
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	m "ganigeorgiev.com/pocketbase/pocketbase/migrations"
)

// What the server last heard and told about each flight it follows, so that a
// restart neither repeats a notification nor misses a change.
func init() {
	const name = "flight_checks"

	m.Register(func(app core.App) error {
		if existing, _ := app.FindCollectionByNameOrId(name); existing != nil {
			return nil
		}
		transportations, err := app.FindCollectionByNameOrId("transportations")
		if err != nil {
			return err
		}
		// No API rules: only the server uses it
		checks := core.NewBaseCollection(name)
		checks.Fields.Add(
			&core.RelationField{Name: "flight", Required: true, CollectionId: transportations.Id, CascadeDelete: true, MaxSelect: 1},
			// The flight number, time and airports it was for; a changed booking starts over
			&core.TextField{Name: "booking", Required: true, Max: 300},
			&core.JSONField{Name: "told", MaxSize: 2000},
			// Empty once the flight is over
			&core.DateField{Name: "next"},
			&core.NumberField{Name: "failures", OnlyInt: true},
			&core.AutodateField{Name: "created", OnCreate: true},
			&core.AutodateField{Name: "updated", OnCreate: true, OnUpdate: true},
		)
		checks.AddIndex("idx_flight_checks_flight", true, "flight", "")
		return app.Save(checks)
	}, func(app core.App) error {
		checks, _ := app.FindCollectionByNameOrId(name)
		if checks == nil {
			return nil
		}
		return app.Delete(checks)
	})
}
