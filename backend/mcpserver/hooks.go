package mcpserver

import (
	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// BindHooks deletes a user's MCP tokens when PocketBase gives them a new
// tokenKey, on a password or email change. The tokens already stop working
// then (see UserForToken); deleting them keeps them out of the user's list.
func BindHooks(app core.App) {
	app.OnRecordUpdate("users").BindFunc(func(e *core.RecordEvent) error {
		before := e.Record.Original().TokenKey()
		if err := e.Next(); err != nil {
			return err
		}
		if e.Record.TokenKey() == before {
			return nil
		}
		_, err := e.App.DB().Delete(TokensCollection, dbx.HashExp{"user": e.Record.Id}).Execute()
		if err != nil {
			e.App.Logger().Error("Could not delete the MCP tokens of a user whose password changed", "user", e.Record.Id, "error", err)
		}
		return nil
	})
}
