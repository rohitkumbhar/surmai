package routes

import (
	"net/http"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// SetEmailVerification turns "only verified accounts may sign in" on or off.
//
// The admin screen could patch the users collection itself, as it does for
// other settings, but that request currently overflows the stack when
// PocketBase decodes it with Go 1.27 and takes the server down.
func SetEmailVerification(e *core.RequestEvent) error {
	body := struct {
		Required *bool `json:"required"`
	}{}
	if err := e.BindBody(&body); err != nil || body.Required == nil {
		return e.BadRequestError("Invalid request", err)
	}

	// without mail nobody could get the link that verifies them
	if *body.Required && !e.App.Settings().SMTP.Enabled {
		return e.BadRequestError("Set up email before requiring verified addresses", nil)
	}

	users, err := e.App.FindCollectionByNameOrId("users")
	if err != nil {
		return err
	}

	rule := ""
	if *body.Required {
		rule = "verified = true"
	}
	users.AuthRule = &rule

	if err := e.App.Save(users); err != nil {
		return err
	}

	return e.NoContent(http.StatusNoContent)
}
