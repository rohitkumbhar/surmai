package migrations

import (
	"backend/settings"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	m "ganigeorgiev.com/pocketbase/pocketbase/migrations"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/types"
)

// The AirTrail account each person may connect, the flights each person linked
// to their AirTrail, and the site setting with the AirTrail server. The setting
// is empty, which keeps AirTrail off. The key is a secret: the collections have
// no rules, so only Surmai's own routes read and write them, and those never
// send the key back.
func init() {
	m.Register(func(app core.App) error {
		users, err := app.FindCollectionByNameOrId("users")
		if err != nil {
			return err
		}

		accounts := core.NewBaseCollection("airtrail_accounts")
		accounts.Fields.Add(
			&core.RelationField{
				Name:          "user",
				Required:      true,
				CollectionId:  users.Id,
				CascadeDelete: true,
				MaxSelect:     1,
			},
			&core.TextField{Name: "apiKey", Required: true, Hidden: true, Max: 500},
			// The id of the person in AirTrail, for the passenger of a flight
			&core.TextField{Name: "airtrailUser", Required: true, Max: 100},
			&core.TextField{Name: "name", Max: 100},
			// The server it was connected on. A key is no good on another one.
			&core.TextField{Name: "server", Max: 300},
			&core.AutodateField{Name: "created", OnCreate: true},
			&core.AutodateField{Name: "updated", OnCreate: true, OnUpdate: true},
		)
		accounts.AddIndex("idx_airtrail_accounts_user", true, "user", "")
		if err := app.Save(accounts); err != nil {
			return err
		}

		transportations, err := app.FindCollectionByNameOrId("transportations")
		if err != nil {
			return err
		}
		// A flight is shared by everyone on the trip, but each person logs it
		// in their own AirTrail, so the link belongs to the person.
		flights := core.NewBaseCollection("airtrail_flights")
		flights.Fields.Add(
			&core.RelationField{
				Name:          "user",
				Required:      true,
				CollectionId:  users.Id,
				CascadeDelete: true,
				MaxSelect:     1,
			},
			&core.RelationField{
				Name:          "transportation",
				Required:      true,
				CollectionId:  transportations.Id,
				CascadeDelete: true,
				MaxSelect:     1,
			},
			&core.NumberField{Name: "airtrailId", Required: true, OnlyInt: true, Min: types.Pointer(1.0)},
			// The account it is in, since another account is another log
			&core.TextField{Name: "server", Max: 300},
			&core.TextField{Name: "airtrailUser", Max: 100},
			&core.AutodateField{Name: "created", OnCreate: true},
		)
		flights.AddIndex("idx_airtrail_flights_user_transportation", true, "user, transportation", "")
		if err := app.Save(flights); err != nil {
			return err
		}

		collection, err := app.FindCollectionByNameOrId("surmai_settings")
		if err != nil {
			return err
		}
		if existing, _ := app.FindRecordById(collection, settings.AirTrailKey); existing != nil {
			return nil
		}
		record := core.NewRecord(collection)
		record.Set("id", settings.AirTrailKey)
		record.Set("value", map[string]any{"url": "", "internalUrl": ""})
		return app.Save(record)
	}, func(app core.App) error {
		if record, _ := app.FindRecordById("surmai_settings", settings.AirTrailKey); record != nil {
			if err := app.Delete(record); err != nil {
				return err
			}
		}
		for _, name := range []string{"airtrail_flights", "airtrail_accounts"} {
			if collection, err := app.FindCollectionByNameOrId(name); err == nil {
				if err := app.Delete(collection); err != nil {
					return err
				}
			}
		}
		return nil
	})
}
