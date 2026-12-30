package migrations

import (
	"slices"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	m "ganigeorgiev.com/pocketbase/pocketbase/migrations"
)

// A cruise is a transportation of its own, with its ship, cabin and ports of
// call in its metadata.
func init() {
	m.Register(func(app core.App) error {
		collection, err := app.FindCollectionByNameOrId("transportations")
		if err != nil {
			return err
		}
		if field, ok := collection.Fields.GetByName("type").(*core.SelectField); ok && !slices.Contains(field.Values, "cruise") {
			field.Values = append(field.Values, "cruise")
		}
		return app.Save(collection)
	}, func(app core.App) error {
		// Cruises go back to being boats, which they are to older versions, with
		// their details left in the metadata. Plain SQL leaves updated alone.
		if _, err := app.DB().NewQuery("UPDATE transportations SET type = 'boat' WHERE type = 'cruise'").Execute(); err != nil {
			return err
		}
		collection, err := app.FindCollectionByNameOrId("transportations")
		if err != nil {
			return err
		}
		if field, ok := collection.Fields.GetByName("type").(*core.SelectField); ok {
			field.Values = slices.DeleteFunc(field.Values, func(value string) bool { return value == "cruise" })
		}
		return app.Save(collection)
	})
}
