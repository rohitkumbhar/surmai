package migrations

import (
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	m "ganigeorgiev.com/pocketbase/pocketbase/migrations"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/types"
)

// The to-do, packing and idea lists of a trip. Every entry is a record of its
// own, so that two people who tick different things, one of them offline, do
// not get in each other's way. The free-form notes stay in the trip's notes
// field, where older clients and archives have them.
func init() {
	m.Register(func(app core.App) error {
		if existing, _ := app.FindCollectionByNameOrId("trip_list_items"); existing != nil {
			return nil
		}

		ids := map[string]string{}
		for _, name := range []string{"trips", "traveller_profiles", "activities"} {
			collection, err := app.FindCollectionByNameOrId(name)
			if err != nil {
				return err
			}
			ids[name] = collection.Id
		}

		items := core.NewBaseCollection("trip_list_items")
		items.Fields.Add(
			&core.RelationField{
				Name:          "trip",
				Required:      true,
				CollectionId:  ids["trips"],
				CascadeDelete: true,
				MaxSelect:     1,
			},
			&core.SelectField{
				Name:      "kind",
				Required:  true,
				Values:    []string{"todo", "packing", "idea"},
				MaxSelect: 1,
			},
			&core.TextField{Name: "name", Required: true, Max: 500},
			&core.BoolField{Name: "done"},
			// How many to pack; 0 when it was left out
			&core.NumberField{Name: "quantity", OnlyInt: true, Min: types.Pointer(0.0), Max: types.Pointer(9999.0)},
			// Who does it or packs it; everyone when empty
			&core.RelationField{Name: "traveller", CollectionId: ids["traveller_profiles"], MaxSelect: 1},
			// The day a to-do is due, stored as midnight like other days
			&core.DateField{Name: "due"},
			&core.TextField{Name: "link", Max: 2000},
			&core.TextField{Name: "notes", Max: 5000},
			// What an idea became once it was planned. Deleting the activity
			// empties it, which makes it an idea again.
			&core.RelationField{Name: "activity", CollectionId: ids["activities"], MaxSelect: 1},
			// Entries are listed by this and then by when they were created
			&core.NumberField{Name: "position"},
			&core.AutodateField{Name: "created", OnCreate: true},
			&core.AutodateField{Name: "updated", OnCreate: true, OnUpdate: true},
		)
		items.AddIndex("idx_trip_list_items_trip", false, "trip", "")

		items.ListRule = rule(tripContentReadable)
		items.ViewRule = rule(tripContentReadable)
		items.CreateRule = rule(tripContentWritable)
		items.UpdateRule = rule(tripContentWritable, keepsSameTrip)
		items.DeleteRule = rule(tripContentWritable)

		return app.Save(items)
	}, func(app core.App) error {
		items, err := app.FindCollectionByNameOrId("trip_list_items")
		if err != nil {
			return err
		}
		return app.Delete(items)
	})
}
