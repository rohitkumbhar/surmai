package routes

import (
	"backend/flightwatch"
	"net/http"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// GetFlightStatus returns the live status of a flight on a trip the caller can
// read, on the days it flies, from the flight provider the administrator
// chose. Any other day, or with no provider that has live data, it answers
// 204 with nothing, so a trip page can always ask.
func GetFlightStatus(e *core.RequestEvent, now func() time.Time) error {
	transportation, err := e.App.FindRecordById("transportations", e.Request.PathValue("id"))
	if err != nil {
		return e.NotFoundError("", nil)
	}
	info, err := e.RequestInfo()
	if err != nil {
		return e.NotFoundError("", nil)
	}
	allowed, err := e.App.CanAccessRecord(transportation, info, transportation.Collection().ViewRule)
	if err != nil || !allowed {
		return e.NotFoundError("", nil)
	}

	booking, ok := flightwatch.BookingFrom(transportation)
	if !ok || !booking.FliesOn(now()) {
		return e.NoContent(http.StatusNoContent)
	}
	status, err := flightwatch.Look(e.App, booking, now(), flightwatch.ShowFor)
	if err != nil {
		return e.NoContent(http.StatusNoContent)
	}
	return e.JSON(http.StatusOK, status)
}
