package migrations

import (
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	m "ganigeorgiev.com/pocketbase/pocketbase/migrations"
)

// A trip's first and last days, stored like every other date in Surmai, next
// to the legacy startDate and endDate, which keep their values for the apps
// and clients that read them. The server fills the days in for existing trips
// when it starts; see backend/tripdates and docs/time-zones.md.
func init() {
	m.Register(func(app core.App) error {
		trips, err := app.FindCollectionByNameOrId("trips")
		if err != nil {
			return err
		}
		for _, name := range []string{"startDay", "endDay"} {
			if trips.Fields.GetByName(name) == nil {
				trips.Fields.Add(&core.DateField{Name: name})
			}
		}
		if trips.Fields.GetByName("daysSource") == nil {
			trips.Fields.Add(&core.TextField{Name: "daysSource", Max: 16})
		}
		return app.Save(trips)
	}, func(app core.App) error {
		trips, err := app.FindCollectionByNameOrId("trips")
		if err != nil {
			return nil
		}
		trips.Fields.RemoveByName("startDay")
		trips.Fields.RemoveByName("endDay")
		trips.Fields.RemoveByName("daysSource")
		return app.Save(trips)
	})
}
