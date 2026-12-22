package routes

import (
	"backend/cache"
	"backend/flights"
	"backend/settings"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// FlightStatusCacheFor is how long a flight's status is kept before the
// provider is asked again, so that people looking at a trip spend few calls.
const FlightStatusCacheFor = 10 * time.Minute

type flightMetadata struct {
	FlightNumber string          `json:"flightNumber"`
	Origin       json.RawMessage `json:"origin"`
	Destination  json.RawMessage `json:"destination"`
}

// timezoneOf reads the timezone of an airport saved on a flight, or UTC.
func timezoneOf(raw json.RawMessage) *time.Location {
	var airport struct {
		Timezone string `json:"timezone"`
	}
	if json.Unmarshal(raw, &airport) == nil && airport.Timezone != "" {
		if location, err := time.LoadLocation(airport.Timezone); err == nil {
			return location
		}
	}
	return time.UTC
}

// airportCode reads the IATA code of an airport saved on a flight, or "".
func airportCode(raw json.RawMessage) string {
	var airport struct {
		IataCode string `json:"iataCode"`
	}
	_ = json.Unmarshal(raw, &airport)
	return strings.ToUpper(strings.TrimSpace(airport.IataCode))
}

// zoneAt is the time zone of one end of a flight: the booking's own zone
// field, which Surmai fills in as it is saved, else the zone of the airport
// saved with it, else UTC.
func zoneAt(transportation *core.Record, field string, airport json.RawMessage) *time.Location {
	if name := transportation.GetString(field); name != "" {
		if location, err := time.LoadLocation(name); err == nil {
			return location
		}
	}
	return timezoneOf(airport)
}

// dateOf is the calendar date of a saved time. Times on trips are saved as the
// local time at the place, marked UTC, so the UTC date is the local date.
func dateOf(value time.Time) time.Time {
	value = value.UTC()
	return time.Date(value.Year(), value.Month(), value.Day(), 0, 0, 0, 0, time.UTC)
}

func localDate(now time.Time, location *time.Location) time.Time {
	local := now.In(location)
	return time.Date(local.Year(), local.Month(), local.Day(), 0, 0, 0, 0, time.UTC)
}

// flightDay reports whether now falls on the days a flight flies: from the
// day it leaves at its origin to the day it lands at its destination.
func flightDay(departure, arrival time.Time, origin, destination *time.Location, now time.Time) bool {
	leaves := dateOf(departure)
	lands := dateOf(arrival)
	if lands.Before(leaves) {
		lands = leaves
	}
	todayThere := localDate(now, origin)
	todayHere := localDate(now, destination)
	return !todayThere.Before(leaves) && !todayHere.After(lands)
}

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

	if transportation.GetString("type") != "flight" {
		return e.NoContent(http.StatusNoContent)
	}
	var metadata flightMetadata
	_ = json.Unmarshal([]byte(transportation.GetString("metadata")), &metadata)
	flightNumber := strings.ToUpper(strings.ReplaceAll(metadata.FlightNumber, " ", ""))
	if flightNumber == "" {
		return e.NoContent(http.StatusNoContent)
	}

	departure := transportation.GetDateTime("departureTime").Time()
	arrival := transportation.GetDateTime("arrivalTime").Time()
	if departure.IsZero() ||
		!flightDay(departure, arrival,
			zoneAt(transportation, "departureTimezone", metadata.Origin),
			zoneAt(transportation, "arrivalTimezone", metadata.Destination), now()) {
		return e.NoContent(http.StatusNoContent)
	}

	config, provider := settings.FetchFlightStatusProvider(e.App)
	if provider == nil {
		return e.NoContent(http.StatusNoContent)
	}

	leg := flights.Leg{
		FlightNumber: flightNumber,
		Departure:    departure.UTC(),
		Origin:       airportCode(metadata.Origin),
		Destination:  airportCode(metadata.Destination),
	}
	key := fmt.Sprintf("flight-status-%s-%s-%s-%s", flightNumber, leg.Departure.Format("2006-01-02T15:04"), leg.Origin, leg.Destination)
	if cached, found := cache.Get(key); found {
		if status, ok := cached.(*flights.FlightStatus); ok && status != nil {
			return e.JSON(http.StatusOK, status)
		}
		return e.NoContent(http.StatusNoContent)
	}

	status, err := provider.GetFlightStatus(leg, config)
	if err != nil {
		e.App.Logger().Warn("Could not look up the flight's status", "flight", flightNumber, "error", err)
		cache.Set(key, (*flights.FlightStatus)(nil), FlightStatusCacheFor)
		return e.NoContent(http.StatusNoContent)
	}
	cache.Set(key, status, FlightStatusCacheFor)
	return e.JSON(http.StatusOK, status)
}
