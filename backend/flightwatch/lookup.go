package flightwatch

import (
	"backend/cache"
	"backend/flights"
	"backend/settings"
	"errors"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// ShowFor is how long a trip page shows a status before the provider is asked
// again, so that people looking at a trip spend few lookups.
const ShowFor = 10 * time.Minute

// ErrNoProvider means there is no provider with live data, or it is off.
var ErrNoProvider = errors.New("no flight provider with live data")

var errRecentlyFailed = errors.New("the last lookup of this flight failed")

type answer struct {
	status *flights.FlightStatus // nil when the lookup failed
	at     time.Time
}

func recent(booking Booking, now time.Time, maxAge time.Duration) (answer, bool) {
	kept, found := cache.Get("flight-status-" + booking.key())
	if !found {
		return answer{}, false
	}
	last, ok := kept.(answer)
	return last, ok && now.Sub(last.at) < maxAge
}

// Look returns where a flight stands, from an answer no older than maxAge or
// from the provider. Everyone on the same flight shares the answers.
func Look(app core.App, booking Booking, now time.Time, maxAge time.Duration) (*flights.FlightStatus, error) {
	config, provider := settings.FetchFlightStatusProvider(app)
	if provider == nil {
		return nil, ErrNoProvider
	}
	if last, ok := recent(booking, now, maxAge); ok {
		if last.status == nil {
			return nil, errRecentlyFailed
		}
		return last.status, nil
	}

	if err := settings.CountFlightLookup(app, now); err != nil {
		app.Logger().Error("Could not count a flight lookup", "error", err)
	}
	status, err := provider.GetFlightStatus(booking.Leg, config)
	if err != nil {
		app.Logger().Warn("Could not look up the flight's status", "flight", booking.Leg.FlightNumber, "error", err)
		status = nil
	}
	cache.Set("flight-status-"+booking.key(), answer{status: status, at: now}, ShowFor)
	return status, err
}
