package migrations

import (
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	m "ganigeorgiev.com/pocketbase/pocketbase/migrations"
)

// Remembers which traveller profile each merged one became part of, so that a
// device that was offline, or a tab opened before the merge, can still save a
// booking or an expense that names the old profile. The collection has no API
// rules: only the server and superusers read it. A row goes with its profile.
func init() {
	m.Register(func(app core.App) error {
		if existing, _ := app.FindCollectionByNameOrId("merged_travellers"); existing != nil {
			return nil
		}
		profiles, err := app.FindCollectionByNameOrId("traveller_profiles")
		if err != nil {
			return err
		}

		merged := core.NewBaseCollection("merged_travellers")
		merged.Fields.Add(
			&core.TextField{
				Name:     "removedId",
				Required: true,
			},
			&core.RelationField{
				Name:          "profile",
				Required:      true,
				CollectionId:  profiles.Id,
				CascadeDelete: true,
				MaxSelect:     1,
			},
			&core.AutodateField{
				Name:     "created",
				OnCreate: true,
			},
		)
		merged.AddIndex("idx_merged_travellers_removed", true, "removedId", "")
		return app.Save(merged)
	}, func(app core.App) error {
		merged, err := app.FindCollectionByNameOrId("merged_travellers")
		if err != nil {
			return err
		}
		return app.Delete(merged)
	})
}
