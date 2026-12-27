package routes

import (
	"backend/explore"
	"backend/pois"
	"backend/settings"
	bt "backend/types"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"slices"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

const maxExploreRequest = 4 << 10

type explorePlacesRequest struct {
	// DestinationId names one of the trip's destinations to search around.
	// Without it, Latitude and Longitude are the center of the search.
	DestinationId string   `json:"destinationId"`
	Latitude      *float64 `json:"latitude"`
	Longitude     *float64 `json:"longitude"`
	Radius        int      `json:"radius"`
	Categories    []string `json:"categories"`
	// Kinds narrows the categories, such as to museums.
	Kinds []string `json:"kinds"`
	Name  string   `json:"name"`
}

// ExplorePlaces finds things to do around a trip destination or a point, among
// the places this server keeps. What is not there yet is fetched meanwhile, and
// the answer says so.
func ExplorePlaces(e *core.RequestEvent) error {
	config := settings.FetchPlacesExplorer(e.App)
	if !config.Enabled {
		return e.JSON(http.StatusServiceUnavailable, map[string]string{"error": "the places explorer is not enabled"})
	}

	var payload explorePlacesRequest
	if err := json.NewDecoder(io.LimitReader(e.Request.Body, maxExploreRequest)).Decode(&payload); err != nil {
		return e.BadRequestError("invalid request body", nil)
	}

	search := explore.Search{Radius: payload.Radius, Categories: payload.Categories, Kinds: payload.Kinds, Name: payload.Name}
	switch {
	case payload.DestinationId != "":
		trip, _ := e.Get("trip").(*core.Record)
		lat, lon, ok := destinationCoordinates(trip, payload.DestinationId)
		if !ok {
			return e.BadRequestError("the destination is not part of this trip or has no coordinates", nil)
		}
		search.Latitude, search.Longitude = lat, lon
	case payload.Latitude != nil && payload.Longitude != nil:
		search.Latitude, search.Longitude = *payload.Latitude, *payload.Longitude
	default:
		return e.BadRequestError("a destinationId or a latitude and longitude is required", nil)
	}

	search, err := search.Normalize()
	if err != nil {
		return e.BadRequestError(err.Error(), nil)
	}
	search.Categories = slices.DeleteFunc(search.Categories, func(category string) bool {
		return slices.Contains(config.HiddenCategories, category)
	})

	userId := ""
	if e.Auth != nil {
		userId = e.Auth.Id
	}
	result, err := pois.Search(e.App, userId, search, time.Now())
	if errors.Is(err, pois.ErrTooMany) {
		return e.TooManyRequestsError("Too many new areas. Try again in an hour.", nil)
	}
	if err != nil {
		e.App.Logger().Error("Could not search the places of the explorer", "error", err)
		return e.InternalServerError("the places could not be searched", nil)
	}
	return e.JSON(http.StatusOK, result)
}

// PlacesExplorerStatus tells administrators how far the places are.
func PlacesExplorerStatus(e *core.RequestEvent) error {
	status, err := pois.GetStatus(e.App)
	if err != nil {
		return err
	}
	return e.JSON(http.StatusOK, status)
}

// RefreshPlacesExplorer has all places fetched from the Gazetteer again. An
// Overpass server is not asked for that much at once.
func RefreshPlacesExplorer(e *core.RequestEvent) error {
	config := settings.FetchPlacesExplorer(e.App)
	if !config.Enabled || config.Source != settings.GazetteerSource {
		return e.BadRequestError("the explorer has to be on and use a Gazetteer", nil)
	}
	if err := pois.Refresh(e.App, time.Now()); err != nil {
		return err
	}
	return PlacesExplorerStatus(e)
}

func destinationCoordinates(trip *core.Record, destinationId string) (float64, float64, bool) {
	if trip == nil {
		return 0, 0, false
	}
	var destinations []bt.Destination
	if err := trip.UnmarshalJSONField("destinations", &destinations); err != nil {
		return 0, 0, false
	}
	for _, destination := range destinations {
		if destination.Id == destinationId {
			return pois.Coordinates(destination)
		}
	}
	return 0, 0, false
}
