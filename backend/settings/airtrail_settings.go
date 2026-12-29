package settings

import (
	"backend/airtrail"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// AirTrailKey is the surmai_settings record with the AirTrail server that
// people may connect their account to.
const AirTrailKey = "airtrail"

// AirTrail says which AirTrail server flights can be added to and suggested
// from. Both addresses are origins, such as https://flights.example.com.
type AirTrail struct {
	// Url is the address people open AirTrail at
	Url string `json:"url"`
	// InternalUrl is where Surmai reaches it, when that is another address,
	// such as one on the home network
	InternalUrl string `json:"internalUrl"`
}

// Enabled reports whether a server is set.
func (config AirTrail) Enabled() bool {
	return config.Url != ""
}

// Reach is the address to call.
func (config AirTrail) Reach() string {
	if config.InternalUrl != "" {
		return config.InternalUrl
	}
	return config.Url
}

// FetchAirTrail returns the setting. It is off unless an administrator set a
// server, and an entry that is not the address of a server turns it off.
func FetchAirTrail(app core.App) AirTrail {
	stored := AirTrail{}
	if !readSetting(app, AirTrailKey, &stored) || stored.Url == "" {
		return AirTrail{}
	}
	url, err := airtrail.Origin(stored.Url)
	if err != nil {
		return AirTrail{}
	}
	config := AirTrail{Url: url}
	if stored.InternalUrl != "" {
		if config.InternalUrl, err = airtrail.Origin(stored.InternalUrl); err != nil {
			return AirTrail{}
		}
	}
	return config
}
