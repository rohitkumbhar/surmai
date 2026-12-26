package migrations

import (
	"backend/immich"
	"backend/settings"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	m "ganigeorgiev.com/pocketbase/pocketbase/migrations"
)

// Photo albums shown on a trip, each opened by a shared link of an Immich
// server, and the setting that says which servers may be used. The link is a
// secret of the person who added it, so it is hidden from the API, and only a
// Surmai route that has checked it creates an album. The setting starts off.
func init() {
	m.Register(func(app core.App) error {
		trips, err := app.FindCollectionByNameOrId("trips")
		if err != nil {
			return err
		}
		users, err := app.FindCollectionByNameOrId("users")
		if err != nil {
			return err
		}

		albums := core.NewBaseCollection("trip_albums")
		albums.Fields.Add(
			&core.RelationField{
				Name: "trip", Required: true, CollectionId: trips.Id, CascadeDelete: true, MaxSelect: 1,
			},
			// Whose link it is. The album goes when they do.
			&core.RelationField{
				Name: "addedBy", Required: true, CollectionId: users.Id, CascadeDelete: true, MaxSelect: 1,
			},
			&core.TextField{Name: "name", Max: 200},
			// The address in the link, as listed in the settings
			&core.TextField{Name: "server", Required: true, Max: 500},
			&core.TextField{Name: "albumId", Required: true, Max: 36},
			&core.SelectField{
				Name: "linkKind", Required: true, Hidden: true, MaxSelect: 1,
				Values: []string{immich.KindKey, immich.KindSlug},
			},
			&core.TextField{Name: "linkSecret", Required: true, Hidden: true, Max: 500},
			&core.AutodateField{Name: "created", OnCreate: true},
			&core.AutodateField{Name: "updated", OnCreate: true, OnUpdate: true},
		)
		albums.AddIndex("idx_trip_albums_album", true, "trip, server, albumId", "")

		albums.ListRule = rule(tripContentReadable)
		albums.ViewRule = rule(tripContentReadable)
		albums.CreateRule = nil
		albums.UpdateRule = nil
		albums.DeleteRule = rule(tripContentWritable)
		if err := app.Save(albums); err != nil {
			return err
		}

		config, err := app.FindCollectionByNameOrId("surmai_settings")
		if err != nil {
			return err
		}
		setting := core.NewRecord(config)
		setting.Set("id", settings.ImmichKey)
		setting.Set("value", map[string]any{"mode": "off", "servers": []any{}})
		return app.Save(setting)
	}, func(app core.App) error {
		if setting, _ := app.FindRecordById("surmai_settings", settings.ImmichKey); setting != nil {
			if err := app.Delete(setting); err != nil {
				return err
			}
		}
		albums, err := app.FindCollectionByNameOrId("trip_albums")
		if err != nil {
			return nil
		}
		return app.Delete(albums)
	})
}
