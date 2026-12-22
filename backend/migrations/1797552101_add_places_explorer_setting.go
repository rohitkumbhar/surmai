package migrations

import (
	"backend/settings"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	m "ganigeorgiev.com/pocketbase/pocketbase/migrations"
)

// The Overpass endpoint the destination explorer asks. The explorer stays off
// until an administrator turns it on, because it sends the trip's destinations
// to that endpoint.
func init() {
	m.Register(func(app core.App) error {
		collection, err := app.FindCollectionByNameOrId("surmai_settings")
		if err != nil {
			return err
		}

		defaults := map[string]any{
			settings.PlacesExplorerKey: map[string]any{
				"enabled":     false,
				"overpassUrl": settings.DefaultOverpassURL,
			},
		}

		for key, value := range defaults {
			if existing, _ := app.FindRecordById(collection, key); existing != nil {
				continue
			}
			record := core.NewRecord(collection)
			record.Set("id", key)
			record.Set("value", value)
			if err := app.Save(record); err != nil {
				return err
			}
		}
		return nil
	}, func(app core.App) error {
		for _, key := range []string{settings.PlacesExplorerKey} {
			if record, _ := app.FindRecordById("surmai_settings", key); record != nil {
				if err := app.Delete(record); err != nil {
					return err
				}
			}
		}
		return nil
	})
}
