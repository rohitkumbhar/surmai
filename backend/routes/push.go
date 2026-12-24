package routes

import (
	"backend/notices"
	"backend/settings"
	"backend/webpush"
	"errors"
	"net/http"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

type pushState struct {
	Enabled bool `json:"enabled"`
	// What a browser needs to subscribe; empty while notifications are off
	PublicKey string `json:"publicKey"`
	// Whether this server tells people about changes to their flights
	Flights bool             `json:"flights"`
	Devices []notices.Device `json:"devices"`
}

// GetPush says whether this server sends notifications to devices, and which
// of the user's get them.
func GetPush(e *core.RequestEvent) error {
	state := pushState{Enabled: settings.FetchPushSettings(e.App).Enabled, Flights: settings.FlightAlertsOn(e.App)}
	devices, err := notices.Devices(e.App, e.Auth.Id)
	if err != nil {
		return e.InternalServerError("Could not read your devices", err)
	}
	state.Devices = devices
	if state.Enabled {
		identity, err := notices.Identity(e.App)
		if err != nil {
			return e.InternalServerError("Could not prepare notifications", err)
		}
		state.PublicKey = identity.PublicKey
	}
	return e.JSON(http.StatusOK, state)
}

// RegisterPushDevice turns notifications on for the browser that asks.
func RegisterPushDevice(e *core.RequestEvent) error {
	if !settings.FetchPushSettings(e.App).Enabled {
		return e.ForbiddenError("Notifications to devices are turned off on this server", nil)
	}
	var request struct {
		webpush.Subscription
		Label string   `json:"label"`
		Muted []string `json:"muted"`
	}
	if err := e.BindBody(&request); err != nil {
		return e.BadRequestError("Invalid device", err)
	}
	device, err := notices.Register(e.App, e.Auth.Id, request.Subscription, request.Label, request.Muted)
	if errors.Is(err, webpush.ErrUnknownService) {
		return e.BadRequestError("This browser uses a push service this server does not send to", nil)
	}
	if errors.Is(err, notices.ErrInvalidDevice) {
		return e.BadRequestError("Invalid device", nil)
	}
	if err != nil {
		return e.InternalServerError("Could not turn on notifications", err)
	}
	return e.JSON(http.StatusOK, device)
}

type pushDeviceRequest struct {
	Endpoint string `json:"endpoint"`
}

// RemovePushDevice turns notifications off for a device of the user. The
// address is in the body, so that it does not end up in access logs.
func RemovePushDevice(e *core.RequestEvent) error {
	var request pushDeviceRequest
	if err := e.BindBody(&request); err != nil {
		return e.BadRequestError("Invalid device", err)
	}
	if err := notices.Unregister(e.App, e.Auth.Id, request.Endpoint); err != nil {
		return e.InternalServerError("Could not turn off notifications", err)
	}
	return e.NoContent(http.StatusNoContent)
}

// TestPushDevice sends a message to a device of the user.
func TestPushDevice(e *core.RequestEvent) error {
	if !settings.FetchPushSettings(e.App).Enabled {
		return e.ForbiddenError("Notifications to devices are turned off on this server", nil)
	}
	var request pushDeviceRequest
	if err := e.BindBody(&request); err != nil {
		return e.BadRequestError("Invalid device", err)
	}
	err := notices.SendTest(e.App, e.Auth, request.Endpoint)
	if errors.Is(err, notices.ErrNoDevice) {
		return e.NotFoundError("Notifications are not on for this device", nil)
	}
	if err != nil {
		e.App.Logger().Warn("Could not send a test notification", "user", e.Auth.Id, "error", err)
		return e.Error(http.StatusBadGateway, "The push service did not take the message", nil)
	}
	return e.NoContent(http.StatusNoContent)
}
