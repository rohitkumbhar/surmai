package migrations

import (
	"backend/settings"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	m "ganigeorgiev.com/pocketbase/pocketbase/migrations"
)

// Where every map loads its tiles from. Administrators can point it at a tile
// server of their own, since the tile server learns which areas are viewed.
func init() {
	m.Register(func(app core.App) error {
		collection, err := app.FindCollectionByNameOrId("surmai_settings")
		if err != nil {
			return err
		}

		defaults := map[string]any{
			settings.MapTilesKey: map[string]any{
				"url":         settings.DefaultTileURL,
				"attribution": settings.DefaultAttribution,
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
		for _, key := range []string{settings.MapTilesKey} {
			if record, _ := app.FindRecordById("surmai_settings", key); record != nil {
				if err := app.Delete(record); err != nil {
					return err
				}
			}
		}
		return nil
	})
}
