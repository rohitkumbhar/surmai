package flightaware

import (
	"backend/flights"
	"backend/types"
	"backend/useragent"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/ringsaturn/tzf"
)

// FlightAwareResponse represents the response from the FlightAware AeroApi
type FlightAwareResponse struct {
	Links    Links    `json:"links"`
	NumPages int      `json:"num_pages"`
	Flights  []Flight `json:"flights"`
}

type Links struct {
	Next string `json:"next"`
}

type Flight struct {
	Ident                         string   `json:"ident"`
	IdentIcao                     string   `json:"ident_icao"`
	IdentIata                     string   `json:"ident_iata"`
	ActualRunwayOff               string   `json:"actual_runway_off"`
	ActualRunwayOn                string   `json:"actual_runway_on"`
	FaFlightId                    string   `json:"fa_flight_id"`
	Operator                      string   `json:"operator"`
	OperatorIcao                  string   `json:"operator_icao"`
	OperatorIata                  string   `json:"operator_iata"`
	FlightNumber                  string   `json:"flight_number"`
	Registration                  string   `json:"registration"`
	AtcIdent                      string   `json:"atc_ident"`
	InboundFaFlightId             string   `json:"inbound_fa_flight_id"`
	Codeshares                    []string `json:"codeshares"`
	CodesharesIata                []string `json:"codeshares_iata"`
	Blocked                       bool     `json:"blocked"`
	Diverted                      bool     `json:"diverted"`
	Cancelled                     bool     `json:"cancelled"`
	PositionOnly                  bool     `json:"position_only"`
	Origin                        Airport  `json:"origin"`
	Destination                   Airport  `json:"destination"`
	DepartureDelay                int      `json:"departure_delay"`
	ArrivalDelay                  int      `json:"arrival_delay"`
	FiledEte                      int      `json:"filed_ete"`
	ProgressPercent               int      `json:"progress_percent"`
	Status                        string   `json:"status"`
	AircraftType                  string   `json:"aircraft_type"`
	RouteDistance                 int      `json:"route_distance"`
	FiledAirspeed                 int      `json:"filed_airspeed"`
	FiledAltitude                 int      `json:"filed_altitude"`
	Route                         string   `json:"route"`
	BaggageClaim                  string   `json:"baggage_claim"`
	SeatsCabinBusiness            int      `json:"seats_cabin_business"`
	SeatsCabinCoach               int      `json:"seats_cabin_coach"`
	SeatsCabinFirst               int      `json:"seats_cabin_first"`
	GateOrigin                    string   `json:"gate_origin"`
	GateDestination               string   `json:"gate_destination"`
	TerminalOrigin                string   `json:"terminal_origin"`
	TerminalDestination           string   `json:"terminal_destination"`
	Type                          string   `json:"type"`
	ScheduledOut                  string   `json:"scheduled_out"`
	EstimatedOut                  string   `json:"estimated_out"`
	ActualOut                     string   `json:"actual_out"`
	ScheduledOff                  string   `json:"scheduled_off"`
	EstimatedOff                  string   `json:"estimated_off"`
	ActualOff                     string   `json:"actual_off"`
	ScheduledOn                   string   `json:"scheduled_on"`
	EstimatedOn                   string   `json:"estimated_on"`
	ActualOn                      string   `json:"actual_on"`
	ScheduledIn                   string   `json:"scheduled_in"`
	EstimatedIn                   string   `json:"estimated_in"`
	ActualIn                      string   `json:"actual_in"`
	ForesightPredictionsAvailable bool     `json:"foresight_predictions_available"`
}

type Airport struct {
	Code           string `json:"code"`
	CodeIcao       string `json:"code_icao"`
	CodeIata       string `json:"code_iata"`
	CodeLid        string `json:"code_lid"`
	Timezone       string `json:"timezone"`
	Name           string `json:"name"`
	City           string `json:"city"`
	AirportInfoUrl string `json:"airport_info_url"`
}

// FlightAware reads flight routes from the FlightAware AeroAPI.
//
// The zero value calls the public API. BaseURL and Client are set by tests.
type FlightAware struct {
	BaseURL string
	Client  *http.Client
}

// DefaultBaseURL is the public AeroAPI.
const DefaultBaseURL = "https://aeroapi.flightaware.com/aeroapi"

func (fa FlightAware) GetFlightRoute(flightNumber string, config *flights.FlightInfoProviderConfig, tzf tzf.F) (*flights.FlightRoute, error) {
	// Construct the API URL with the flight number
	url := fmt.Sprintf("%s/flights/%s?ident_type=designator", flights.BaseURL(fa.BaseURL, DefaultBaseURL), flightNumber)

	client := flights.Client(fa.Client)
	req, err := http.NewRequest("GET", url, nil)
	if err != nil {
		return nil, fmt.Errorf("failed to create request: %v", err)
	}

	// Add the API key to the request headers
	req.Header.Add("x-apikey", config.ApiKey)
	useragent.Apply(req)

	// Send the request
	resp, err := client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("failed to connect to FlightAware API: %v", err)
	}
	defer resp.Body.Close()

	// Read the response body
	body, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, fmt.Errorf("failed to read response from FlightAware API: %v", err)
	}

	// Check if the response status code is not successful
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("FlightAware API returned error: %s (status code: %d)", string(body), resp.StatusCode)
	}

	// Parse the JSON response
	var result FlightAwareResponse
	err = json.Unmarshal(body, &result)
	if err != nil {
		return nil, fmt.Errorf("failed to parse FlightAware API response: %v", err)
	}

	// Check if there are any flights in the response
	if len(result.Flights) == 0 {
		return nil, errors.New("no flights found for the given flight number")
	}

	// Use the first flight in the response
	flight := result.Flights[0]

	// Check if the flight is cancelled
	if flight.Cancelled {
		return nil, errors.New("flight is cancelled")
	}

	// Create origin airport
	originAirport := types.Airport{
		Name:       flight.Origin.Name,
		IataCode:   flight.Origin.CodeIata,
		IsoCountry: "", // Not provided in the API response
		Timezone:   flight.Origin.Timezone,
	}

	// Create destination airport
	destinationAirport := types.Airport{
		Name:       flight.Destination.Name,
		IataCode:   flight.Destination.CodeIata,
		IsoCountry: "", // Not provided in the API response
		Timezone:   flight.Destination.Timezone,
	}

	// Create airline
	// The operator is its ICAO code, such as IBE: the IATA code finds it
	// among Surmai's airlines
	airline := types.Airline{
		Name: flight.Operator,
		Code: flight.OperatorIata,
	}

	// Parse departure and arrival times
	var departureTime, arrivalTime time.Time

	// Try to use actual times first, then estimated, then scheduled
	departureTimeStr := flight.ActualOut
	if departureTimeStr == "" {
		departureTimeStr = flight.EstimatedOut
	}
	if departureTimeStr == "" {
		departureTimeStr = flight.ScheduledOut
	}

	arrivalTimeStr := flight.ActualIn
	if arrivalTimeStr == "" {
		arrivalTimeStr = flight.EstimatedIn
	}
	if arrivalTimeStr == "" {
		arrivalTimeStr = flight.ScheduledIn
	}

	if departureTimeStr != "" {
		departureTime, err = time.Parse(time.RFC3339, departureTimeStr)
		if err != nil {
			// If there's an error parsing the time, just leave it as zero value
			departureTime = time.Time{}
		}
	}

	if arrivalTimeStr != "" {
		arrivalTime, err = time.Parse(time.RFC3339, arrivalTimeStr)
		if err != nil {
			// If there's an error parsing the time, just leave it as zero value
			arrivalTime = time.Time{}
		}
	}

	// Create flight route
	flightRoute := &flights.FlightRoute{
		Origin:        originAirport,
		Destination:   destinationAirport,
		Airline:       airline,
		DepartureTime: departureTime,
		ArrivalTime:   arrivalTime,
	}

	return flightRoute, nil
}

// GetFlightStatus returns where a booked flight stands: gates, terminals and
// delays.
func (fa FlightAware) GetFlightStatus(leg flights.Leg, config *flights.FlightInfoProviderConfig) (*flights.FlightStatus, error) {
	date := time.Date(leg.Departure.Year(), leg.Departure.Month(), leg.Departure.Day(), 0, 0, 0, 0, time.UTC)
	// A window wide enough for a local day anywhere; the right one is picked below
	query := url.Values{}
	query.Set("ident_type", "designator")
	query.Set("start", date.Add(-14*time.Hour).Format(time.RFC3339))
	query.Set("end", date.Add(38*time.Hour).Format(time.RFC3339))
	address := fmt.Sprintf("%s/flights/%s?%s", flights.BaseURL(fa.BaseURL, DefaultBaseURL), url.PathEscape(leg.FlightNumber), query.Encode())

	req, err := http.NewRequest("GET", address, nil)
	if err != nil {
		return nil, fmt.Errorf("failed to create request: %v", err)
	}
	req.Header.Add("x-apikey", config.ApiKey)
	useragent.Apply(req)

	resp, err := flights.Client(fa.Client).Do(req)
	if err != nil {
		return nil, fmt.Errorf("failed to connect to FlightAware API: %v", err)
	}
	defer resp.Body.Close()

	body, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, fmt.Errorf("failed to read response from FlightAware API: %v", err)
	}
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("FlightAware API returned error: %s (status code: %d)", string(body), resp.StatusCode)
	}

	var result FlightAwareResponse
	if err := json.Unmarshal(body, &result); err != nil {
		return nil, fmt.Errorf("failed to parse FlightAware API response: %v", err)
	}

	flight := pickLeg(result.Flights, leg)
	if flight == nil {
		return nil, errors.New("no flight with that number leaves on that day from the booked airport")
	}
	status := statusOf(*flight)
	if !flight.Destination.mayBe(leg.Destination) {
		// The booking flies on from where this leg lands, so its arrival is
		// not the one booked
		status.ArrivalGate, status.ArrivalTerminal, status.BaggageClaim = "", "", ""
		status.ArrivalDelayMinutes = 0
		status.ScheduledArrival, status.EstimatedArrival, status.ActualArrival = nil, nil, nil
		if status.Status == flights.StatusLanded {
			status.Status = flights.StatusDeparted
		}
	}
	return status, nil
}

// pickLeg returns the flight a booking is for: one that leaves on the day from
// the booked airport, going to the booked destination if any does, and nearest
// the booked time. A flight from another airport is another leg, and no
// status is better than that one's.
func pickLeg(candidates []Flight, leg flights.Leg) *Flight {
	var best *Flight
	bestLands, bestOff := false, time.Duration(0)
	for i := range candidates {
		flight := &candidates[i]
		departs, ok := flight.departs()
		if !ok || departs.Format(time.DateOnly) != leg.Departure.Format(time.DateOnly) || !flight.Origin.mayBe(leg.Origin) {
			continue
		}
		lands := flight.Destination.mayBe(leg.Destination)
		off := departs.Sub(leg.Departure).Abs()
		if best == nil || (lands && !bestLands) || (lands == bestLands && off < bestOff) {
			best, bestLands, bestOff = flight, lands, off
		}
	}
	return best
}

// mayBe reports whether the airport has the code, or could: a code that is not
// known on either side does not rule it out.
func (airport Airport) mayBe(code string) bool {
	known := false
	for _, own := range []string{airport.CodeIata, airport.CodeIcao, airport.CodeLid, airport.Code} {
		if own == "" {
			continue
		}
		known = true
		if strings.EqualFold(own, code) {
			return true
		}
	}
	return !known || code == ""
}

// departs returns when the flight is scheduled to leave, as the local time at
// its origin marked UTC.
func (flight Flight) departs() (time.Time, bool) {
	scheduled, err := time.Parse(time.RFC3339, flight.ScheduledOut)
	if err != nil {
		return time.Time{}, false
	}
	location, err := time.LoadLocation(flight.Origin.Timezone)
	if err != nil {
		location = time.UTC
	}
	local := scheduled.In(location)
	return time.Date(local.Year(), local.Month(), local.Day(), local.Hour(), local.Minute(), 0, 0, time.UTC), true
}

func parseTime(value string) *time.Time {
	if value == "" {
		return nil
	}
	parsed, err := time.Parse(time.RFC3339, value)
	if err != nil {
		return nil
	}
	return &parsed
}

// statusOf turns a FlightAware flight into a FlightStatus. FlightAware gives
// delays in seconds.
func statusOf(flight Flight) *flights.FlightStatus {
	status := &flights.FlightStatus{
		DepartureGate:         flight.GateOrigin,
		DepartureTerminal:     flight.TerminalOrigin,
		ArrivalGate:           flight.GateDestination,
		ArrivalTerminal:       flight.TerminalDestination,
		BaggageClaim:          flight.BaggageClaim,
		DepartureDelayMinutes: flight.DepartureDelay / 60,
		ArrivalDelayMinutes:   flight.ArrivalDelay / 60,
		ScheduledDeparture:    parseTime(flight.ScheduledOut),
		EstimatedDeparture:    parseTime(flight.EstimatedOut),
		ActualDeparture:       firstTime(flight.ActualOut, flight.ActualOff),
		ScheduledArrival:      parseTime(flight.ScheduledIn),
		EstimatedArrival:      parseTime(flight.EstimatedIn),
		ActualArrival:         firstTime(flight.ActualIn, flight.ActualOn),
		CheckedAt:             time.Now().UTC(),
	}

	switch {
	case flight.Cancelled:
		status.Status = flights.StatusCancelled
	case flight.Diverted:
		status.Status = flights.StatusDiverted
	case status.ActualArrival != nil:
		status.Status = flights.StatusLanded
	case status.ActualDeparture != nil:
		status.Status = flights.StatusDeparted
	case time.Duration(flight.DepartureDelay)*time.Second >= flights.DelayedAfter:
		status.Status = flights.StatusDelayed
	default:
		status.Status = flights.StatusScheduled
	}
	return status
}

func firstTime(values ...string) *time.Time {
	for _, value := range values {
		if parsed := parseTime(value); parsed != nil {
			return parsed
		}
	}
	return nil
}
