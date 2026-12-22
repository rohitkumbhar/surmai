package migrations

import (
	"backend/passports"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	m "ganigeorgiev.com/pocketbase/pocketbase/migrations"
)

// Passports get their own structured list on a traveller profile: number,
// issuing country, nationality, issue and expiry dates, and room for more
// than one. Each profile's passportId, and the passport dates kept among its
// additional fields, move into it, and the passportId field goes.
func init() {
	m.Register(func(app core.App) error {
		collection, err := app.FindCollectionByNameOrId("traveller_profiles")
		if err != nil {
			return err
		}
		if collection.Fields.GetByName("passports") == nil {
			collection.Fields.Add(&core.JSONField{Name: "passports"})
			if err := app.Save(collection); err != nil {
				return err
			}
		}

		records, err := app.FindAllRecords(collection)
		if err != nil {
			return err
		}
		for _, record := range records {
			var additional []map[string]any
			_ = record.UnmarshalJSONField("additionalFields", &additional)
			list, remaining := passports.FromLegacy(record.GetString("passportId"), additional)
			if list == nil {
				continue
			}
			if remaining == nil {
				remaining = []map[string]any{}
			}
			record.Set("passports", list)
			record.Set("additionalFields", remaining)
			if err := app.SaveNoValidate(record); err != nil {
				return err
			}
		}

		if field := collection.Fields.GetByName("passportId"); field != nil {
			collection.Fields.RemoveById(field.GetId())
		}
		return app.Save(collection)
	}, func(app core.App) error {
		collection, err := app.FindCollectionByNameOrId("traveller_profiles")
		if err != nil {
			return err
		}
		if collection.Fields.GetByName("passportId") == nil {
			collection.Fields.Add(&core.TextField{Name: "passportId"})
			if err := app.Save(collection); err != nil {
				return err
			}
		}

		records, err := app.FindAllRecords(collection)
		if err != nil {
			return err
		}
		for _, record := range records {
			var list []passports.Passport
			var additional []map[string]any
			_ = record.UnmarshalJSONField("passports", &list)
			_ = record.UnmarshalJSONField("additionalFields", &additional)
			if len(list) == 0 {
				continue
			}
			number, fields := passports.ToLegacy(list, additional)
			record.Set("passportId", number)
			record.Set("additionalFields", fields)
			if err := app.SaveNoValidate(record); err != nil {
				return err
			}
		}

		if field := collection.Fields.GetByName("passports"); field != nil {
			collection.Fields.RemoveById(field.GetId())
		}
		return app.Save(collection)
	})
}
