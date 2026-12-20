package migrations

import (
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	m "ganigeorgiev.com/pocketbase/pocketbase/migrations"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/types"
)

// Personal access tokens for the MCP server, and the site setting that turns
// the server on. Each token belongs to one user, who can list and revoke
// (delete) their own. Tokens are created by a Surmai route that generates the
// secret, so the collection has no create or update rule, and only a hash of
// the secret is stored, in a hidden field.
func init() {
	m.Register(func(app core.App) error {
		users, err := app.FindCollectionByNameOrId("users")
		if err != nil {
			return err
		}

		ownToken := types.Pointer(`@request.auth.id != "" && user = @request.auth.id`)

		tokens := core.NewBaseCollection("mcp_tokens")
		tokens.ListRule = ownToken
		tokens.ViewRule = ownToken
		tokens.CreateRule = nil
		tokens.UpdateRule = nil
		tokens.DeleteRule = ownToken

		tokens.Fields.Add(
			&core.RelationField{
				Name:          "user",
				Required:      true,
				CollectionId:  users.Id,
				CascadeDelete: true,
				MaxSelect:     1,
			},
			&core.TextField{
				Name:     "name",
				Required: true,
				Max:      100,
			},
			&core.TextField{
				Name:     "tokenHash",
				Required: true,
				Hidden:   true,
				Max:      128,
			},
			// a hash of the user's tokenKey when the token was made: PocketBase
			// changes the key on a password or email change, which ends the token
			&core.TextField{
				Name:     "userTokenKey",
				Required: true,
				Hidden:   true,
				Max:      128,
			},
			// the first characters of the token, so a user can tell their tokens apart
			&core.TextField{
				Name: "tokenPrefix",
				Max:  32,
			},
			&core.DateField{
				Name: "expiresAt",
			},
			&core.DateField{
				Name: "lastUsedAt",
			},
			&core.AutodateField{
				Name:     "created",
				OnCreate: true,
			},
			&core.AutodateField{
				Name:     "updated",
				OnCreate: true,
				OnUpdate: true,
			},
		)
		tokens.AddIndex("idx_mcp_tokens_hash", true, "tokenHash", "")
		tokens.AddIndex("idx_mcp_tokens_user", false, "user", "")

		if err := app.Save(tokens); err != nil {
			return err
		}

		settings, err := app.FindCollectionByNameOrId("surmai_settings")
		if err != nil {
			return err
		}
		setting := core.NewRecord(settings)
		setting.Set("id", "mcp_server")
		setting.Set("value", map[string]any{
			"enabled":           false,
			"writeToolsEnabled": false,
			"maxTokenDays":      365,
		})
		return app.Save(setting)
	}, func(app core.App) error {
		if setting, err := app.FindRecordById("surmai_settings", "mcp_server"); err == nil {
			if err := app.Delete(setting); err != nil {
				return err
			}
		}

		tokens, err := app.FindCollectionByNameOrId("mcp_tokens")
		if err != nil {
			return nil
		}
		return app.Delete(tokens)
	})
}
