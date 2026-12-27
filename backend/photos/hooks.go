package photos

import (
	"slices"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/list"
)

// BindHooks takes the albums of people who leave a trip off it, and names who
// added each album.
func BindHooks(app core.App) {
	app.OnRecordUpdate("trips").BindFunc(removeAlbumsOfLeavers)
	app.OnRecordEnrich("trip_albums").BindFunc(nameWhoAdded)
}

// removeAlbumsOfLeavers disconnects the albums of collaborators who are taken
// off a trip: the photos are theirs. It runs with the change itself, whichever
// way it is made, so there is no moment in between.
func removeAlbumsOfLeavers(e *core.RecordEvent) error {
	left := list.SubtractSlice(e.Record.Original().GetStringSlice("collaborators"), e.Record.GetStringSlice("collaborators"))
	left = slices.DeleteFunc(left, func(id string) bool { return id == e.Record.GetString("ownerId") })
	if len(left) == 0 {
		return e.Next()
	}

	outside := e.App
	defer func() { e.App = outside }()
	return e.App.RunInTransaction(func(tx core.App) error {
		e.App = tx
		if err := e.Next(); err != nil {
			return err
		}
		albums := []*core.Record{}
		err := tx.RecordQuery("trip_albums").
			AndWhere(dbx.HashExp{"trip": e.Record.Id, "addedBy": list.ToInterfaceSlice(left)}).
			All(&albums)
		if err != nil {
			return err
		}
		for _, album := range albums {
			if err := tx.Delete(album); err != nil {
				return err
			}
		}
		return nil
	})
}

// nameWhoAdded gives the name along with the album. People on a trip cannot
// look each other up.
func nameWhoAdded(e *core.RecordEnrichEvent) error {
	if err := e.Next(); err != nil {
		return err
	}
	if user, err := e.App.FindRecordById("users", e.Record.GetString("addedBy")); err == nil {
		e.Record.WithCustomData(true)
		e.Record.Set("addedByName", user.GetString("name"))
	}
	return nil
}
