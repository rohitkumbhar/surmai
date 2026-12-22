package settings

import (
	"encoding/json"
	"net/url"
	"strings"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

const (
	MapTilesKey        = "map_tiles"
	DefaultTileURL     = "https://tile.openstreetmap.org/{z}/{x}/{y}.png"
	DefaultAttribution = `&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors`
	maxAttribution     = 500
)

// MapTiles is where every map in Surmai loads its tiles from.
type MapTiles struct {
	Url         string `json:"url"`
	Attribution string `json:"attribution"`
}

func readSetting(app core.App, key string, into any) bool {
	record, err := app.FindRecordById("surmai_settings", key)
	if err != nil {
		return false
	}
	return json.Unmarshal([]byte(record.GetString("value")), into) == nil
}

// FetchMapTiles returns the configured tile server, or the OpenStreetMap
// default when none is stored or the stored one is not a usable template.
func FetchMapTiles(app core.App) MapTiles {
	tiles := MapTiles{}
	if !readSetting(app, MapTilesKey, &tiles) || !ValidTileURL(tiles.Url) {
		return MapTiles{Url: DefaultTileURL, Attribution: DefaultAttribution}
	}
	tiles.Attribution = strings.TrimSpace(tiles.Attribution)
	if len(tiles.Attribution) > maxAttribution {
		tiles.Attribution = tiles.Attribution[:maxAttribution]
	}
	return tiles
}

// ValidHttpURL reports whether value is an absolute http or https URL.
func ValidHttpURL(value string) bool {
	parsed, err := url.Parse(strings.TrimSpace(value))
	return err == nil && (parsed.Scheme == "http" || parsed.Scheme == "https") && parsed.Host != ""
}

// ValidTileURL reports whether value is an http(s) tile template with {z}, {x} and {y}.
func ValidTileURL(value string) bool {
	for _, placeholder := range []string{"{z}", "{x}", "{y}"} {
		if !strings.Contains(value, placeholder) {
			return false
		}
	}
	return ValidHttpURL(strings.NewReplacer("{s}", "a", "{z}", "0", "{x}", "0", "{y}", "0", "{r}", "").Replace(value))
}
