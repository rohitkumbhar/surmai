package settings

import "ganigeorgiev.com/pocketbase/pocketbase/core"

// PushKey is the surmai_settings record with the settings for notifications on
// phones and computers.
const PushKey = "push_notifications"

// PushSettings are off unless an administrator turns them on: messages pass,
// encrypted, through the push service of each browser's maker.
type PushSettings struct {
	Enabled bool `json:"enabled"`
	// ExtraServices are origins of push services allowed besides those of
	// Google, Mozilla, Apple and Microsoft, such as https://push.example.com
	ExtraServices []string `json:"extraServices"`
}

// FetchPushSettings reads the settings; missing or unreadable ones mean off.
func FetchPushSettings(app core.App) PushSettings {
	push := PushSettings{}
	if !readSetting(app, PushKey, &push) {
		return PushSettings{}
	}
	return push
}
