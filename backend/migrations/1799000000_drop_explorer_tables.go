package migrations

import (
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	m "ganigeorgiev.com/pocketbase/pocketbase/migrations"
)

// The places of the destination explorer were in data.db for a while, before a
// release had them. They have a file of their own now, and are fetched again:
// see backend/pois.
func init() {
	m.Register(func(app core.App) error {
		for _, table := range []string{"explorer_pois_area", "explorer_pois", "explorer_squares", "explorer_meta"} {
			if _, err := app.DB().NewQuery("DROP TABLE IF EXISTS " + table).Execute(); err != nil {
				return err
			}
		}
		return nil
	}, func(core.App) error { return nil })
}
