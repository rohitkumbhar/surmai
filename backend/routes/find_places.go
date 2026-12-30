package routes

import (
	"backend/datasets"
	"net/http"
	"strconv"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

const placesPerPage = 20

// FindPlaces looks for cities and towns by any of their names.
func FindPlaces(e *core.RequestEvent) error {
	query := e.Request.URL.Query()
	page, _ := strconv.Atoi(query.Get("page"))
	page = min(max(page, 1), 1000)

	// One more than shown tells whether there is another page
	places, err := datasets.FindPlaces(e.Request.Context(), e.App, query.Get("query"), placesPerPage+1, (page-1)*placesPerPage)
	if err != nil {
		return e.InternalServerError("the places could not be searched", err)
	}
	more := len(places) > placesPerPage
	return e.JSON(http.StatusOK, map[string]any{"items": places[:min(len(places), placesPerPage)], "more": more})
}
