// Package flightroute looks up where a flight goes by its number, with the
// provider an administrator chose.
package flightroute

import (
	"backend/cache"
	"backend/datasets"
	"backend/flights"
	"backend/settings"
	"backend/types"
	"regexp"
	"strings"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"github.com/ringsaturn/tzf"
)

const kept = 5 * time.Minute

// Find gives the route of a flight, or nil when the provider does not know it.
// It is an error when there is no provider. The number becomes part of an
// address, so it has to come from a path or be checked first.
func Find(app core.App, number string, finder tzf.F) (*flights.FlightRoute, error) {
	key := "flight-" + number
	if known, found := cache.Get(key); found {
		route, _ := known.(*flights.FlightRoute)
		return route, nil
	}
	config, provider, err := settings.FetchFlightInfoProvider(app)
	if err != nil {
		return nil, err
	}
	route, err := provider.GetFlightRoute(number, config, finder)
	if err != nil {
		route = nil
	} else {
		route.Airline = knownAirline(app, route.Airline, number)
	}
	cache.Set(key, route, kept)
	return route, nil
}

// airlineDesignator is the airline's part of a flight number, such as IB in
// IB788.
var airlineDesignator = regexp.MustCompile(`^([A-Z0-9]{2})\s*\d`)

// AirlineCode is the IATA code a flight number begins with, or empty when it
// begins with another code, as AAL100 does.
func AirlineCode(flightNumber string) string {
	if found := airlineDesignator.FindStringSubmatch(strings.ToUpper(strings.TrimSpace(flightNumber))); found != nil {
		return found[1]
	}
	return ""
}

// knownAirline is the airline of a flight as Surmai has it, with its id, name
// and code, as if it was picked in the form: found by the flight number, which
// is the airline on the ticket, else by the code the provider gives, which is
// the airline that flies the plane. Providers give at most a name, so without
// it the airline would be kept as text that matches nothing. An airline Surmai
// does not have stays as the provider gives it. The lookup is sent no date, so it
// is the one that has the code today.
func knownAirline(app core.App, airline types.Airline, flightNumber string) types.Airline {
	for _, code := range []string{AirlineCode(flightNumber), strings.ToUpper(strings.TrimSpace(airline.Code))} {
		if record := datasets.FindAirline(app, code, ""); record != nil {
			return types.Airline{Id: record.Id, Name: record.GetString("name"), Code: record.GetString("code")}
		}
	}
	return airline
}
