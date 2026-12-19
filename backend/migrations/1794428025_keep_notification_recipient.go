package migrations

import (
	"fmt"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	m "ganigeorgiev.com/pocketbase/pocketbase/migrations"
)

// The update rule for notifications only checked the stored recipient, so a
// user could create a notification for themselves and then change its userId,
// placing any sender and text in somebody else's inbox.
const keepsSameRecipient = `(@request.body.userId:isset = false || @request.body.userId = userId)`

func init() {
	m.Register(func(app core.App) error {
		return setNotificationUpdateRule(app, rule(`userId = @request.auth.id`, keepsSameRecipient))
	}, func(app core.App) error {
		return setNotificationUpdateRule(app, rule(`userId = @request.auth.id`))
	})
}

func setNotificationUpdateRule(app core.App, updateRule *string) error {
	collection, err := app.FindCollectionByNameOrId("notifications")
	if err != nil {
		return fmt.Errorf("collection %q not found: %w", "notifications", err)
	}

	collection.UpdateRule = updateRule

	return app.Save(collection)
}
