package migrations

import (
	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	m "ganigeorgiev.com/pocketbase/pocketbase/migrations"
)

// The places of the destination explorer were in data.db for a while, before a
// release had them. They have a file of their own now, and are fetched again:
// see backend/pois.
//
// The migrations that made the tables are gone from the code. They are also
// taken out of the history: a version of Surmai that still has them then makes
// the tables again, if somebody goes back to it, instead of missing them.
func init() {
	m.Register(func(app core.App) error {
		for _, table := range []string{"explorer_pois_area", "explorer_pois", "explorer_squares", "explorer_meta"} {
			if _, err := app.DB().NewQuery("DROP TABLE IF EXISTS " + table).Execute(); err != nil {
				return err
			}
		}
		_, err := app.DB().Delete(core.DefaultMigrationsTable, dbx.HashExp{"file": []any{
			"1798700000_create_explorer_tables.go", "1798900000_add_explorer_details.go",
		}}).Execute()
		return err
	}, func(core.App) error { return nil })
}
