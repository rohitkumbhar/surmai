package migrations

import (
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	m "ganigeorgiev.com/pocketbase/pocketbase/migrations"
)

// Someone who is on a trip only as a traveller may read it but not change it.
// They may still tick what is theirs to do or to pack. The rule says whose
// entry it has to be; hooks.RestrictListItemUpdate keeps them to the tick. The
// check for an email keeps an entry for nobody from matching a user without one.
const ownListItem = `(kind != "idea" && traveller != "" && @request.auth.email != "" && ` +
	`traveller.email = @request.auth.email && trip.travellers.id ?= traveller)`

func init() {
	setRule := func(app core.App, rule *string) error {
		items, err := app.FindCollectionByNameOrId("trip_list_items")
		if err != nil {
			return err
		}
		items.UpdateRule = rule
		return app.Save(items)
	}
	m.Register(func(app core.App) error {
		return setRule(app, rule("("+tripContentWritable+" || "+ownListItem+")", keepsSameTrip))
	}, func(app core.App) error {
		return setRule(app, rule(tripContentWritable, keepsSameTrip))
	})
}
