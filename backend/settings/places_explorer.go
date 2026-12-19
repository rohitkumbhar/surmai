package settings

import "ganigeorgiev.com/pocketbase/pocketbase/core"

const (
	PlacesExplorerKey = "places_explorer"
	// DefaultOverpassURL is suggested to administrators, not used until they enable the explorer.
	DefaultOverpassURL = "https://overpass-api.de/api/interpreter"
)

// PlacesExplorer is the Overpass endpoint the destination explorer asks.
type PlacesExplorer struct {
	Enabled     bool   `json:"enabled"`
	OverpassUrl string `json:"overpassUrl"`
}

// FetchPlacesExplorer returns the explorer configuration. The explorer is off
// unless an administrator turned it on and gave a usable endpoint.
func FetchPlacesExplorer(app core.App) PlacesExplorer {
	explorer := PlacesExplorer{}
	if !readSetting(app, PlacesExplorerKey, &explorer) || !ValidHttpURL(explorer.OverpassUrl) {
		return PlacesExplorer{Enabled: false, OverpassUrl: DefaultOverpassURL}
	}
	return explorer
}
