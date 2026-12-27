package migrations

import (
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	m "ganigeorgiev.com/pocketbase/pocketbase/migrations"
)

// More about the places of the explorer, such as the cuisine and the names in
// other languages: see explore.Details. It is JSON, since it is only shown.
func init() {
	m.Register(func(app core.App) error {
		_, err := app.DB().NewQuery("ALTER TABLE explorer_pois ADD COLUMN details TEXT NOT NULL DEFAULT ''").Execute()
		return err
	}, func(app core.App) error {
		_, err := app.DB().NewQuery("ALTER TABLE explorer_pois DROP COLUMN details").Execute()
		return err
	})
}
