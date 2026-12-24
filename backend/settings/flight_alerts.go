package settings

import (
	"backend/flights"
	"sync"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

const (
	// FlightLookupsKey is the surmai_settings record with this month's number
	// of status lookups.
	FlightLookupsKey = "flight_lookups"

	// DefaultMonthlyLookups stays within what FlightAware gives personal
	// accounts for free, with some left for people opening their trips.
	DefaultMonthlyLookups = 900
)

// FlightAlertsOn reports whether this server follows flights to tell people
// about changes: an administrator turned that on, and the provider has live
// data.
func FlightAlertsOn(app core.App) bool {
	config, provider := FetchFlightStatusProvider(app)
	return provider != nil && config.Alerts
}

// MonthlyLookups is how many lookups a month may be used before flights are no
// longer followed.
func MonthlyLookups(config *flights.FlightInfoProviderConfig) int {
	if config.MonthlyLookups > 0 {
		return config.MonthlyLookups
	}
	return DefaultMonthlyLookups
}

type flightLookups struct {
	Month string `json:"month"`
	Count int    `json:"count"`
}

func monthOf(now time.Time) string { return now.UTC().Format("2006-01") }

// FlightLookups is how many status lookups were made this month, for a trip
// page or to follow a flight.
func FlightLookups(app core.App, now time.Time) int {
	used := flightLookups{}
	if !readSetting(app, FlightLookupsKey, &used) || used.Month != monthOf(now) {
		return 0
	}
	return used.Count
}

var countingLookups sync.Mutex

// CountFlightLookup adds one to this month's lookups.
func CountFlightLookup(app core.App, now time.Time) error {
	countingLookups.Lock()
	defer countingLookups.Unlock()

	count := FlightLookups(app, now) + 1
	record, err := app.FindRecordById("surmai_settings", FlightLookupsKey)
	if err != nil {
		collection, err := app.FindCollectionByNameOrId("surmai_settings")
		if err != nil {
			return err
		}
		record = core.NewRecord(collection)
		record.Set("id", FlightLookupsKey)
	}
	record.Set("value", flightLookups{Month: monthOf(now), Count: count})
	return app.Save(record)
}
