package migrations

import (
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	m "ganigeorgiev.com/pocketbase/pocketbase/migrations"
)

// Each MCP token stores a hash of its user's tokenKey from when it was made.
// PocketBase changes that key on a password or email change, which then ends
// the token (see backend/mcpserver). Tokens made before this have no key and
// stop working, so their users create new ones.
func init() {
	m.Register(func(app core.App) error {
		tokens, err := app.FindCollectionByNameOrId("mcp_tokens")
		if err != nil {
			return err
		}
		if tokens.Fields.GetByName("userTokenKey") != nil {
			return nil
		}
		tokens.Fields.Add(&core.TextField{
			Name:   "userTokenKey",
			Hidden: true,
			Max:    128,
		})
		return app.Save(tokens)
	}, func(app core.App) error {
		tokens, err := app.FindCollectionByNameOrId("mcp_tokens")
		if err != nil {
			return nil
		}
		tokens.Fields.RemoveByName("userTokenKey")
		return app.Save(tokens)
	})
}
