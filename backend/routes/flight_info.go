package routes

import (
	"backend/cache"
	"backend/datasets"
	"backend/settings"
	"backend/types"
	"fmt"
	"net/http"
	"regexp"
	"strings"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"github.com/ringsaturn/tzf"
)

func GetFlightRoute(e *core.RequestEvent, finder tzf.F) error {
	flightNumber := e.Request.PathValue("flightNumber")

	val, found := cache.Get(fmt.Sprintf("flight-%s", flightNumber))
	if found {
		if val == nil {
			return e.JSON(http.StatusNotFound, "")
		} else {
			return e.JSON(http.StatusOK, val)
		}
	}

	config, flightsDataProvider, err := settings.FetchFlightInfoProvider(e.App)
	if err != nil {
		return err
	}

	route, err := flightsDataProvider.GetFlightRoute(flightNumber, config, finder)
	if err != nil {
		cache.Set(fmt.Sprintf("flight-%s", flightNumber), nil, 5*time.Minute)
		return e.JSON(http.StatusNotFound, "")
	}
	route.Airline = knownAirline(e.App, route.Airline, flightNumber)
	cache.Set(fmt.Sprintf("flight-%s", flightNumber), route, 5*time.Minute)
	return e.JSON(http.StatusOK, route)
}

// airlineDesignator is the airline's part of a flight number, such as IB in
// IB788.
var airlineDesignator = regexp.MustCompile(`^([A-Z0-9]{2})\s*\d`)

// knownAirline is the airline of a flight as Surmai has it, with its id, name
// and code, as if it was picked in the form: found by the flight number, which
// is the airline on the ticket, else by the code the provider gives, which is
// the airline that flies the plane. Providers give at most a name, so without
// it the airline would be kept as text that matches nothing. An airline Surmai
// does not have stays as the provider gives it. The lookup is sent no date, so it
// is the one that has the code today.
func knownAirline(app core.App, airline types.Airline, flightNumber string) types.Airline {
	var codes []string
	if found := airlineDesignator.FindStringSubmatch(strings.ToUpper(strings.TrimSpace(flightNumber))); found != nil {
		codes = append(codes, found[1])
	}
	codes = append(codes, strings.ToUpper(strings.TrimSpace(airline.Code)))
	for _, code := range codes {
		if record := datasets.FindAirline(app, code, ""); record != nil {
			return types.Airline{Id: record.Id, Name: record.GetString("name"), Code: record.GetString("code")}
		}
	}
	return airline
}
