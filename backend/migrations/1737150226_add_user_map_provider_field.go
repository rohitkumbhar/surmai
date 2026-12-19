package migrations

import (
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	m "ganigeorgiev.com/pocketbase/pocketbase/migrations"
)

func init() {
	m.Register(func(app core.App) error {
		users, err := app.FindCollectionByNameOrId("users")
		if err != nil {
			return err
		}

		timezone := users.Fields.GetByName("mapsProvider")
		if timezone == nil {
			users.Fields.Add(
				&core.TextField{
					Name: "mapsProvider",
				})
		}

		return app.Save(users)

	}, func(app core.App) error {
		users, err := app.FindCollectionByNameOrId("users")
		if err != nil {
			return err
		}
		users.Fields.RemoveByName("mapsProvider")
		return nil
	})
}
