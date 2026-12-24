package migrations

import (
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	m "ganigeorgiev.com/pocketbase/pocketbase/migrations"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/types"
)

// Notifications say what they are about, so that the app can word them in the
// reader's language, and link to it. The text fields stay filled in for older
// clients. A user can have them sent to their devices, once an administrator
// turns that on.
func init() {
	fields := []core.Field{
		&core.TextField{Name: "kind", Max: 50},
		&core.JSONField{Name: "data", MaxSize: 10000},
		&core.TextField{Name: "link", Max: 500},
		&core.TextField{Name: "key", Max: 200},
	}
	const uniqueKey = "idx_notifications_key"

	m.Register(func(app core.App) error {
		notifications, err := app.FindCollectionByNameOrId("notifications")
		if err != nil {
			return err
		}
		for _, field := range fields {
			if notifications.Fields.GetByName(field.GetName()) == nil {
				notifications.Fields.Add(field)
			}
		}
		notifications.AddIndex(uniqueKey, true, "userId, `key`", "`key` != ''")
		if err := app.Save(notifications); err != nil {
			return err
		}

		if existing, _ := app.FindCollectionByNameOrId("push_devices"); existing == nil {
			users, err := app.FindCollectionByNameOrId("users")
			if err != nil {
				return err
			}
			// No API rules: only the server reads it. An endpoint is all it takes
			// to send to a device, together with this server's key.
			devices := core.NewBaseCollection("push_devices")
			devices.Fields.Add(
				&core.RelationField{Name: "user", Required: true, CollectionId: users.Id, CascadeDelete: true, MaxSelect: 1},
				&core.TextField{Name: "endpoint", Required: true, Max: 2000},
				&core.TextField{Name: "p256dh", Required: true, Max: 200},
				&core.TextField{Name: "auth", Required: true, Max: 100},
				&core.TextField{Name: "label", Max: 100},
				// The groups of notifications this device does not get
				&core.JSONField{Name: "muted", MaxSize: 1000},
				&core.AutodateField{Name: "created", OnCreate: true},
				&core.AutodateField{Name: "updated", OnCreate: true, OnUpdate: true},
			)
			devices.AddIndex("idx_push_devices_endpoint", true, "endpoint", "")
			devices.AddIndex("idx_push_devices_user", false, "user", "")
			if err := app.Save(devices); err != nil {
				return err
			}
		}

		if existing, _ := app.FindRecordById("surmai_settings", "push_notifications"); existing != nil {
			return nil
		}
		settings, err := app.FindCollectionByNameOrId("surmai_settings")
		if err != nil {
			return err
		}
		setting := core.NewRecord(settings)
		setting.Set("id", "push_notifications")
		setting.Set("value", types.JSONMap[any]{"enabled": false, "extraServices": []string{}})
		return app.Save(setting)
	}, func(app core.App) error {
		for _, key := range []string{"push_notifications", "push_identity"} {
			if record, _ := app.FindRecordById("surmai_settings", key); record != nil {
				if err := app.Delete(record); err != nil {
					return err
				}
			}
		}
		if devices, _ := app.FindCollectionByNameOrId("push_devices"); devices != nil {
			if err := app.Delete(devices); err != nil {
				return err
			}
		}
		notifications, err := app.FindCollectionByNameOrId("notifications")
		if err != nil {
			return err
		}
		notifications.RemoveIndex(uniqueKey)
		for _, field := range fields {
			notifications.Fields.RemoveByName(field.GetName())
		}
		return app.Save(notifications)
	})
}
