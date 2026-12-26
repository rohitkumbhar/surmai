package settings

import (
	"slices"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

const (
	PlacesExplorerKey = "places_explorer"
	// DefaultOverpassURL is suggested to administrators, not used until they enable the explorer.
	DefaultOverpassURL = "https://overpass-api.de/api/interpreter"

	// GazetteerSource and OverpassSource are where the places can come from.
	GazetteerSource = "gazetteer"
	OverpassSource  = "overpass"

	// DefaultRadiusKm is how far around a destination places are fetched ahead of time.
	DefaultRadiusKm = 50
)

// RadiusChoices are the distances an administrator can choose from.
var RadiusChoices = []int{10, 25, 50}

// PlacesExplorer is where the destination explorer has its places from.
type PlacesExplorer struct {
	Enabled bool `json:"enabled"`
	// Source is empty in settings saved before there was a choice, when it was
	// always Overpass.
	Source       string `json:"source"`
	GazetteerUrl string `json:"gazetteerUrl"`
	OverpassUrl  string `json:"overpassUrl"`
	RadiusKm     int    `json:"radiusKm"`
	// HiddenCategories are the ones people of this server do not get.
	HiddenCategories []string `json:"hiddenCategories"`
}

// Url is the address of the source.
func (p PlacesExplorer) Url() string {
	if p.Source == GazetteerSource {
		return p.GazetteerUrl
	}
	return p.OverpassUrl
}

// FetchPlacesExplorer returns the explorer configuration. The explorer is off
// unless an administrator turned it on and gave a usable address.
func FetchPlacesExplorer(app core.App) PlacesExplorer {
	explorer := PlacesExplorer{}
	stored := readSetting(app, PlacesExplorerKey, &explorer)
	if explorer.Source != GazetteerSource {
		explorer.Source = OverpassSource
	}
	if !slices.Contains(RadiusChoices, explorer.RadiusKm) {
		explorer.RadiusKm = DefaultRadiusKm
	}
	if !stored || !ValidHttpURL(explorer.Url()) {
		explorer.Enabled = false
	}
	return explorer
}
