package routes

import (
	"backend/explore"
	"backend/pois"
	"backend/settings"
	bt "backend/types"
	"encoding/json"
	"io"
	"net/http"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// maxSearched is how many destinations of a trip are looked around.
const maxSearched = 30

type searchPlacesRequest struct {
	// Text is what was typed so far.
	Text string `json:"text"`
	// DestinationId is the destination the entry is at, if it is known yet.
	DestinationId string `json:"destinationId"`
	// Stays is set where people say where they sleep, which leaves out the rest.
	Stays bool `json:"stays"`
	// Stations is set where people say where a train, bus or ferry leaves or arrives.
	Stations bool `json:"stations"`
}

// SearchPlaces suggests hotels, stations, sights and other places by name, near
// the destinations of a trip. It only looks at what this server keeps, so what
// people type goes no further.
func SearchPlaces(e *core.RequestEvent) error {
	config := settings.FetchPlacesExplorer(e.App)
	if !config.Enabled {
		return e.JSON(http.StatusServiceUnavailable, map[string]string{"error": "the places explorer is not enabled"})
	}

	var payload searchPlacesRequest
	if err := json.NewDecoder(io.LimitReader(e.Request.Body, maxExploreRequest)).Decode(&payload); err != nil {
		return e.BadRequestError("invalid request body", nil)
	}

	question := explore.Question{
		Text: payload.Text, Chosen: payload.DestinationId, Stays: payload.Stays, Stations: payload.Stations, Hidden: config.HiddenCategories,
	}
	if trip, _ := e.Get("trip").(*core.Record); trip != nil {
		var destinations []bt.Destination
		if err := trip.UnmarshalJSONField("destinations", &destinations); err == nil {
			for _, destination := range destinations[:min(len(destinations), maxSearched)] {
				if lat, lon, ok := pois.Coordinates(destination); ok {
					question.Near = append(question.Near, explore.Destination{Id: destination.Id, Latitude: lat, Longitude: lon})
				}
			}
		}
	}

	userId := ""
	if e.Auth != nil {
		userId = e.Auth.Id
	}
	result, err := pois.Suggest(e.App, userId, question, time.Now())
	if err != nil {
		e.App.Logger().Error("Could not search for places by name", "error", err)
		return e.InternalServerError("the places could not be searched", nil)
	}
	return e.JSON(http.StatusOK, result)
}
