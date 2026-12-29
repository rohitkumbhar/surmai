package migrations

import (
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	m "ganigeorgiev.com/pocketbase/pocketbase/migrations"
)

// The last day an airline had its code, such as 2021-10-15. Codes are used
// again, so two airlines can have the same one. It is empty when the airline has
// the code still, or when the day is not known.
func init() {
	m.Register(func(app core.App) error {
		airlines, err := app.FindCollectionByNameOrId("airlines")
		if err != nil {
			return err
		}
		airlines.Fields.Add(&core.TextField{Name: "until"})
		return app.Save(airlines)
	}, func(app core.App) error {
		airlines, err := app.FindCollectionByNameOrId("airlines")
		if err != nil {
			return err
		}
		airlines.Fields.RemoveByName("until")
		return app.Save(airlines)
	})
}
