package migrations

import (
	"log"
	"strings"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	m "ganigeorgiev.com/pocketbase/pocketbase/migrations"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/dbutils"
)

// Two accounts could have the same email address but for its capitals, while an
// invitation to a trip is for either of them. An address now belongs to one
// account, and signing in works however it is typed. Addresses stay as they are.
//
// A server that already has such accounts keeps the index it has: which of them
// to keep is for a person to decide, and Surmai has to start. New ones are
// refused there too, by hooks.CheckAccountEmail.
func init() {
	compareEmails := func(app core.App, collation string) error {
		users, err := app.FindCollectionByNameOrId("users")
		if err != nil {
			return err
		}
		for i, sql := range users.Indexes {
			index := dbutils.ParseIndex(sql)
			if index.Unique && len(index.Columns) == 1 && strings.EqualFold(index.Columns[0].Name, core.FieldNameEmail) {
				index.Columns[0].Collate = collation
				users.Indexes[i] = index.Build()
			}
		}
		return app.Save(users)
	}

	m.Register(func(app core.App) error {
		var same []string
		err := app.DB().NewQuery(`SELECT GROUP_CONCAT(id, ', ') FROM users WHERE email != ''
			GROUP BY email COLLATE NOCASE HAVING COUNT(*) > 1`).Column(&same)
		if err != nil {
			return err
		}
		if len(same) > 0 {
			log.Printf("These accounts have the same email address but for its capitals. Change or delete all but one: %s",
				strings.Join(same, "; "))
			return nil
		}
		return compareEmails(app, "NOCASE")
	}, func(app core.App) error {
		return compareEmails(app, "")
	})
}
