package routes

import (
	"backend/flightroute"
	"net/http"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"github.com/ringsaturn/tzf"
)

func GetFlightRoute(e *core.RequestEvent, finder tzf.F) error {
	route, err := flightroute.Find(e.App, e.Request.PathValue("flightNumber"), finder)
	if err != nil {
		return err
	}
	if route == nil {
		return e.JSON(http.StatusNotFound, "")
	}
	return e.JSON(http.StatusOK, route)
}
