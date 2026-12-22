package routes

import (
	"backend/expenses"
	"backend/localtime"
	"backend/tripdates"
	"net/http"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// GetTripExpenseSummary converts a trip's expenses to the trip's currency and
// totals them. The trip access middleware has already checked the trip.
func GetTripExpenseSummary(e *core.RequestEvent) error {
	trip := e.Get("trip").(*core.Record)
	if e.Auth == nil || e.Auth.Collection().Name != "users" {
		return e.ForbiddenError("Only users have expense summaries.", nil)
	}

	summary, err := expenses.ForTrip(e.App, e.Auth, trip)
	if err != nil {
		return e.InternalServerError("Could not total the expenses.", err)
	}
	return e.JSON(http.StatusOK, summary)
}

// GetExpenseSummary totals, in the user's currency, the expenses of the trips
// that start within ?tripStartFrom= and before ?tripStartTo=. The Travel Board
// uses it for a year. Both are days (2027-01-01), or ISO 8601 instants from
// older apps, which sent the browser's midnight.
func GetExpenseSummary(e *core.RequestEvent) error {
	if e.Auth == nil || e.Auth.Collection().Name != "users" {
		return e.ForbiddenError("Only users have expense summaries.", nil)
	}

	from, err := parseDay(e.Request.URL.Query().Get("tripStartFrom"))
	if err != nil {
		return e.BadRequestError("tripStartFrom must be a day or an ISO 8601 date and time.", err)
	}
	to, err := parseDay(e.Request.URL.Query().Get("tripStartTo"))
	if err != nil || !to.After(from) {
		return e.BadRequestError("tripStartTo must be a day or an ISO 8601 date and time after tripStartFrom.", err)
	}

	summary, err := expenses.ForTripsStarting(e.App, e.Auth, from, to)
	if err != nil {
		return e.InternalServerError("Could not total the expenses.", err)
	}
	return e.JSON(http.StatusOK, summary)
}

// parseDay reads a day, or an instant that is midnight of a day in the
// browser's zone, as an older app sends it.
func parseDay(value string) (time.Time, error) {
	if day, err := time.Parse(localtime.DateLayout, value); err == nil {
		return day, nil
	}
	instant, err := time.Parse(time.RFC3339, value)
	if err != nil {
		return time.Time{}, err
	}
	day, _, _ := tripdates.Infer(instant, time.Time{})
	return day, nil
}
