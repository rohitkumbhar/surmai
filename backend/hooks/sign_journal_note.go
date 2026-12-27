package hooks

import (
	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// SignJournalNote puts the author's name on a note of a trip journal, so that
// others on the trip, who cannot read the author's account, see who wrote it.
// The name is never the client's to choose. A note whose author's account is
// deleted keeps the name it had, and an imported note the one it came with.
func SignJournalNote(e *core.RecordEvent) error {
	if id := e.Record.GetString("author"); id != "" {
		// The relation field reports an account that does not exist
		if author, err := e.App.FindRecordById("users", id); err == nil {
			e.Record.Set("authorName", author.GetString("name"))
		}
	} else if !e.Record.IsNew() {
		e.Record.Set("authorName", e.Record.Original().GetString("authorName"))
	}
	return e.Next()
}

// RenameJournalAuthor puts someone's new name on the notes they wrote.
func RenameJournalAuthor(e *core.RecordEvent) error {
	before, name := e.Record.Original().GetString("name"), e.Record.GetString("name")
	if err := e.Next(); err != nil {
		return err
	}
	if name == before {
		return nil
	}
	_, err := e.App.NonconcurrentDB().Update("trip_journal",
		dbx.Params{"authorName": name}, dbx.HashExp{"author": e.Record.Id}).Execute()
	if err != nil {
		// Not worth refusing the new name for
		e.App.Logger().Error("Could not rename the author of journal notes", "user", e.Record.Id, "error", err)
	}
	return nil
}
