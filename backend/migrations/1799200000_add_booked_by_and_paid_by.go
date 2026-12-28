package migrations

import (
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	m "ganigeorgiev.com/pocketbase/pocketbase/migrations"
)

// Who booked something, and who paid for it. Both are optional, and empty for
// everything saved before. Who paid is not a share: splits say who a cost is
// for, paidBy whose money it was.
func init() {
	fields := map[string]string{
		"transportations": "bookedBy",
		"lodgings":        "bookedBy",
		"activities":      "bookedBy",
		"trip_expenses":   "paidBy",
	}

	m.Register(func(app core.App) error {
		profiles, err := app.FindCollectionByNameOrId("traveller_profiles")
		if err != nil {
			return err
		}
		for name, field := range fields {
			collection, err := app.FindCollectionByNameOrId(name)
			if err != nil {
				return err
			}
			collection.Fields.Add(&core.RelationField{Name: field, CollectionId: profiles.Id, MaxSelect: 1})
			if err := app.Save(collection); err != nil {
				return err
			}
		}
		return nil
	}, func(app core.App) error {
		for name, field := range fields {
			collection, err := app.FindCollectionByNameOrId(name)
			if err != nil {
				return err
			}
			collection.Fields.RemoveByName(field)
			if err := app.Save(collection); err != nil {
				return err
			}
		}
		return nil
	})
}
