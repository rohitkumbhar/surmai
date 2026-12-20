package migrations

import (
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	m "ganigeorgiev.com/pocketbase/pocketbase/migrations"
)

// An MCP token is read-only unless its user created it to allow changes, so a
// user can give an assistant they trust less a token that cannot write.
// Tokens made before this are read-only.
func init() {
	m.Register(func(app core.App) error {
		tokens, err := app.FindCollectionByNameOrId("mcp_tokens")
		if err != nil {
			return err
		}
		if tokens.Fields.GetByName("scope") != nil {
			return nil
		}
		tokens.Fields.Add(&core.SelectField{
			Name:      "scope",
			Values:    []string{"read", "read_write"},
			MaxSelect: 1,
		})
		return app.Save(tokens)
	}, func(app core.App) error {
		tokens, err := app.FindCollectionByNameOrId("mcp_tokens")
		if err != nil {
			return nil
		}
		tokens.Fields.RemoveByName("scope")
		return app.Save(tokens)
	})
}
