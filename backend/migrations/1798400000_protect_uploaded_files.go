package migrations

import (
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	m "ganigeorgiev.com/pocketbase/pocketbase/migrations"
)

// Documents, such as tickets and copies of passports, used to open for anyone
// with their address, even after losing access to the trip. A protected file
// opens only with a short-lived token of someone who may see its record.
//
// Cover images and avatars stay as they were: pages show them as plain images.
func init() {
	files := map[string]string{
		"trip_attachments":   "file",
		"traveller_profiles": "attachments",
		// From before attachments had a collection of their own
		"transportations": "attachments",
		"lodgings":        "attachments",
		"activities":      "attachments",
	}

	protect := func(app core.App, protected bool) error {
		for name, fieldName := range files {
			collection, err := app.FindCollectionByNameOrId(name)
			if err != nil {
				return err
			}
			field, ok := collection.Fields.GetByName(fieldName).(*core.FileField)
			if !ok {
				continue
			}
			field.Protected = protected
			if err := app.Save(collection); err != nil {
				return err
			}
		}
		return nil
	}

	m.Register(func(app core.App) error {
		return protect(app, true)
	}, func(app core.App) error {
		return protect(app, false)
	})
}
