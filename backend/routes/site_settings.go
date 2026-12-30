package routes

import (
	"backend/settings"
	"backend/types"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"net/http"
)

func SiteSettings(e *core.RequestEvent, demoMode bool, version types.VersionInfo) error {

	_, riErr := e.RequestInfo()
	if riErr != nil {
		return riErr
	}
	explorer := settings.FetchPlacesExplorer(e.App)
	data := map[string]any{
		"emailEnabled":              e.App.Settings().SMTP.Enabled,
		"demoMode":                  demoMode,
		"signupsEnabled":            signupsEnabled(e),
		"emailVerificationRequired": emailVerificationRequired(e),
		"version":                   version,
		"mapTiles":                  settings.FetchMapTiles(e.App),
		"placesExplorerEnabled":     explorer.Enabled,
		"placesExplorerHidden":      explorer.HiddenCategories,
		"pushNotificationsEnabled":  settings.FetchPushSettings(e.App).Enabled,
		"photosEnabled":             settings.FetchImmich(e.App).Enabled(),
		"airtrailEnabled":           settings.FetchAirTrail(e.App).Enabled(),
	}
	return e.JSON(http.StatusOK, data)

}

func emailVerificationRequired(e *core.RequestEvent) bool {
	usersCollection, err := e.App.FindCollectionByNameOrId("users")
	return err == nil && settings.RequiresVerifiedEmail(usersCollection)
}

// formSignupRule lets people register with the form, but not through SSO.
// src/lib/api/pocketbase/settings.ts saves it.
const formSignupRule = `@request.context != "oauth2"`

func signupsEnabled(e *core.RequestEvent) bool {
	usersCollection, _ := e.App.FindCollectionByNameOrId("users")
	rule := usersCollection.CreateRule
	return rule != nil && (*rule == "" || *rule == formSignupRule)
}
