package routes

import (
	"backend/airtrail"
	"backend/cache"
	"backend/datasets"
	"backend/localtime"
	"backend/settings"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"regexp"
	"strings"
	"sync"
	"time"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

const (
	maxAirTrailRequest = 4 << 10
	airTrailAccounts   = "airtrail_accounts"
	airTrailFlights    = "airtrail_flights"

	// AirTrailKeysPerHour is how many keys one user can have checked in an
	// hour, so that nobody can try out guesses through Surmai.
	AirTrailKeysPerHour = 20
)

// What a call to AirTrail came to. It is part of the answer rather than an
// error, because each asks for something else of the person.
const (
	airTrailOk           = "ok"
	airTrailOff          = "off"
	airTrailNotConnected = "not_connected"
	airTrailKey          = "key"
	airTrailScope        = "scope"
	airTrailUnreachable  = "unreachable"
	airTrailRejected     = "rejected"
	airTrailNoAirport    = "no_airport"
	airTrailAlready      = "already"
)

var singleSeat = regexp.MustCompile(`^[0-9]{1,3}[A-Za-z]$`)

func airTrailState(err error) string {
	switch {
	case errors.Is(err, airtrail.ErrKey):
		return airTrailKey
	case errors.Is(err, airtrail.ErrScope):
		return airTrailScope
	case errors.Is(err, airtrail.ErrRejected):
		return airTrailRejected
	default:
		return airTrailUnreachable
	}
}

// airTrailAccount is the account the user connected on the server set now.
// One connected on another server is left alone, but does not count.
func airTrailAccount(app core.App, config settings.AirTrail, userId string) *core.Record {
	account, err := app.FindFirstRecordByFilter(airTrailAccounts, "user = {:user}", dbx.Params{"user": userId})
	if err != nil || account.GetString("server") != config.Url {
		return nil
	}
	return account
}

func airTrailClient(config settings.AirTrail, account *core.Record) airtrail.Client {
	return airtrail.Client{Server: config.Reach(), Key: account.GetString("apiKey")}
}

func airTrailStatus(e *core.RequestEvent) map[string]any {
	config := settings.FetchAirTrail(e.App)
	status := map[string]any{"enabled": config.Enabled(), "connected": false}
	if !config.Enabled() {
		return status
	}
	status["server"] = config.Url
	if account := airTrailAccount(e.App, config, e.Auth.Id); account != nil {
		status["connected"] = true
		status["name"] = account.GetString("name")
	}
	return status
}

// GetAirTrail tells the user whether AirTrail is on, and whether they connected
// their account. The key itself is never sent back.
func GetAirTrail(e *core.RequestEvent) error {
	return e.JSON(http.StatusOK, airTrailStatus(e))
}

// ConnectAirTrail checks an API key with AirTrail and keeps it for the user.
func ConnectAirTrail(e *core.RequestEvent) error {
	var payload struct {
		ApiKey string `json:"apiKey"`
	}
	if err := json.NewDecoder(io.LimitReader(e.Request.Body, maxAirTrailRequest)).Decode(&payload); err != nil {
		// Without the error, which could repeat a part of the key
		return e.BadRequestError("invalid request body", nil)
	}
	config := settings.FetchAirTrail(e.App)
	if !config.Enabled() {
		return e.JSON(http.StatusOK, map[string]any{"state": airTrailOff})
	}
	key := strings.TrimSpace(payload.ApiKey)
	if !airtrail.ValidKey(key) {
		return e.JSON(http.StatusOK, map[string]any{"state": airTrailKey})
	}
	if cache.Count("airtrail-keys-"+e.Auth.Id, time.Hour) > AirTrailKeysPerHour {
		return e.TooManyRequestsError("Too many keys. Try again later.", nil)
	}

	me, err := airtrail.Client{Server: config.Reach(), Key: key}.Me(e.Request.Context())
	if err != nil {
		e.App.Logger().Warn("Could not check an AirTrail key", "user", e.Auth.Id, "error", err)
		return e.JSON(http.StatusOK, map[string]any{"state": airTrailState(err)})
	}

	account, err := e.App.FindFirstRecordByFilter(airTrailAccounts, "user = {:user}", dbx.Params{"user": e.Auth.Id})
	if err != nil {
		collection, err := e.App.FindCollectionByNameOrId(airTrailAccounts)
		if err != nil {
			return e.InternalServerError("Could not keep the key.", err)
		}
		account = core.NewRecord(collection)
		account.Set("user", e.Auth.Id)
	}
	account.Set("apiKey", key)
	account.Set("airtrailUser", me.Id)
	account.Set("name", me.Name())
	account.Set("server", config.Url)
	if err := e.App.Save(account); err != nil {
		return e.InternalServerError("Could not keep the key.", err)
	}
	status := airTrailStatus(e)
	status["state"] = airTrailOk
	return e.JSON(http.StatusOK, status)
}

// DisconnectAirTrail forgets the user's key. Flights already added stay in
// AirTrail, and stay linked for when they connect that account again.
func DisconnectAirTrail(e *core.RequestEvent) error {
	account, err := e.App.FindFirstRecordByFilter(airTrailAccounts, "user = {:user}", dbx.Params{"user": e.Auth.Id})
	if err == nil {
		if err := e.App.Delete(account); err != nil {
			return e.InternalServerError("Could not remove the key.", err)
		}
	}
	return e.JSON(http.StatusOK, airTrailStatus(e))
}

// CheckAirTrailServer tells an administrator which release of AirTrail a
// server runs.
func CheckAirTrailServer(e *core.RequestEvent) error {
	var payload struct {
		Url         string `json:"url"`
		InternalUrl string `json:"internalUrl"`
	}
	if err := json.NewDecoder(io.LimitReader(e.Request.Body, maxAirTrailRequest)).Decode(&payload); err != nil {
		return e.BadRequestError("invalid request body", nil)
	}
	address := payload.InternalUrl
	if address == "" {
		address = payload.Url
	}
	origin, err := airtrail.Origin(address)
	if err != nil {
		return e.BadRequestError("This is not the address of a server", nil)
	}
	version, err := airtrail.Discover(e.Request.Context(), origin)
	if err != nil {
		// For the administrator, who can do something about it
		return e.JSON(http.StatusOK, map[string]any{"reachable": false, "error": err.Error()})
	}
	return e.JSON(http.StatusOK, map[string]any{"reachable": true, "version": version})
}

// airTrailFlight is a flight from AirTrail, as the flight form takes it.
type airTrailFlight struct {
	AirtrailId   int    `json:"airtrailId"`
	FlightNumber string `json:"flightNumber,omitzero"`
	// The local times at the two airports, as 2027-04-10 08:15:00
	DepartureTime string `json:"departureTime,omitzero"`
	ArrivalTime   string `json:"arrivalTime,omitzero"`
	// The airports and airline as Surmai has them, when it does
	Origin          map[string]any `json:"origin,omitzero"`
	Destination     map[string]any `json:"destination,omitzero"`
	Provider        map[string]any `json:"provider,omitzero"`
	OriginCode      string         `json:"originCode,omitzero"`
	DestinationCode string         `json:"destinationCode,omitzero"`
	AirlineName     string         `json:"airlineName,omitzero"`
	Seat            string         `json:"seat,omitzero"`
	// Linked is the flight of this trip it was added from or to, if any
	Linked string `json:"linked,omitzero"`
}

func airportCode(airport *airtrail.Airport) string {
	if airport == nil {
		return ""
	}
	if airport.Iata != "" {
		return strings.ToUpper(airport.Iata)
	}
	return strings.ToUpper(airport.Icao)
}

func surmaiRecord(app core.App, collection, filter string, params dbx.Params) map[string]any {
	records, err := app.FindRecordsByFilter(collection, filter, "", 1, 0, params)
	if err != nil || len(records) != 1 {
		return nil
	}
	fields := records[0].FieldsData()
	fields["collectionName"] = collection
	return fields
}

// A link holds for the AirTrail account it was made with: another account is
// another log. The server is left out, so that the links still hold when the
// administrator changes AirTrail's address.
func linkedFor(link, account *core.Record) bool {
	return link != nil && account != nil && link.GetString("airtrailUser") == account.GetString("airtrailUser")
}

// linkedFlights maps the flights of the trip the user linked to the AirTrail
// account they are connected with to the AirTrail ids.
func linkedFlights(app core.App, account *core.Record, tripId string) map[string]int {
	linked := map[string]int{}
	if account == nil {
		return linked
	}
	records, err := app.FindRecordsByFilter(airTrailFlights,
		"user = {:user} && airtrailUser = {:airtrailUser} && transportation.trip = {:trip}", "", 0, 0,
		dbx.Params{"user": account.GetString("user"), "airtrailUser": account.GetString("airtrailUser"), "trip": tripId})
	if err != nil {
		return linked
	}
	for _, record := range records {
		linked[record.GetString("transportation")] = record.GetInt("airtrailId")
	}
	return linked
}

func linkedFlight(app core.App, userId, transportationId string) *core.Record {
	record, err := app.FindFirstRecordByFilter(airTrailFlights,
		"user = {:user} && transportation = {:transportation}",
		dbx.Params{"user": userId, "transportation": transportationId})
	if err != nil {
		return nil
	}
	return record
}

// linkFlight links a flight to one in the AirTrail of the account. A link
// made with another account gives way.
func linkFlight(app core.App, account *core.Record, transportationId string, airtrailId int) error {
	userId := account.GetString("user")
	record := linkedFlight(app, userId, transportationId)
	if record == nil {
		collection, err := app.FindCollectionByNameOrId(airTrailFlights)
		if err != nil {
			return err
		}
		record = core.NewRecord(collection)
		record.Set("user", userId)
		record.Set("transportation", transportationId)
	}
	record.Set("airtrailId", airtrailId)
	record.Set("airtrailUser", account.GetString("airtrailUser"))
	return app.Save(record)
}

// airlineOfNumber is the airline's part of a flight number, such as IB in
// IB788.
var airlineOfNumber = regexp.MustCompile(`^([A-Z0-9]{2})\d`)

// flightNumber is a flight number without spaces, as LH123.
func flightNumber(number string) string {
	return strings.ToUpper(strings.Join(strings.Fields(number), ""))
}

// firstZone is the first of the zones this server knows, or "" for UTC.
func firstZone(names ...string) string {
	for _, name := range names {
		if _, ok := localtime.Location(name); ok {
			return name
		}
	}
	return ""
}

func metadataOf(record *core.Record) map[string]any {
	metadata := map[string]any{}
	if raw, err := json.Marshal(record.Get("metadata")); err == nil {
		_ = json.Unmarshal(raw, &metadata)
	}
	if metadata == nil {
		metadata = map[string]any{}
	}
	return metadata
}

// tripFlight is the flight of the trip a request names.
func tripFlight(e *core.RequestEvent, transportationId string) *core.Record {
	trip := e.Get("trip").(*core.Record)
	record, err := e.App.FindRecordById("transportations", transportationId)
	if err != nil || record.GetString("trip") != trip.Id || record.GetString("type") != "flight" {
		return nil
	}
	return record
}

// ListAirTrailLinks tells which flights of the trip the user linked to their
// AirTrail, and to which flight there.
func ListAirTrailLinks(e *core.RequestEvent) error {
	trip := e.Get("trip").(*core.Record)
	account := airTrailAccount(e.App, settings.FetchAirTrail(e.App), e.Auth.Id)
	return e.JSON(http.StatusOK, map[string]any{"links": linkedFlights(e.App, account, trip.Id)})
}

// LinkAirTrailFlight links a flight of the trip to one the user already has in
// AirTrail, when they filled it in from there.
func LinkAirTrailFlight(e *core.RequestEvent) error {
	var payload struct {
		TransportationId string `json:"transportationId"`
		AirtrailId       int    `json:"airtrailId"`
	}
	if err := json.NewDecoder(io.LimitReader(e.Request.Body, maxAirTrailRequest)).Decode(&payload); err != nil || payload.AirtrailId < 1 {
		return e.BadRequestError("invalid request body", nil)
	}
	record := tripFlight(e, payload.TransportationId)
	if record == nil {
		return e.NotFoundError("There is no such flight on this trip.", nil)
	}
	account := airTrailAccount(e.App, settings.FetchAirTrail(e.App), e.Auth.Id)
	if account == nil {
		return e.JSON(http.StatusOK, map[string]any{"state": airTrailNotConnected})
	}
	unlock := lockFlight(e.Auth.Id, record.Id)
	defer unlock()
	if err := linkFlight(e.App, account, record.Id, payload.AirtrailId); err != nil {
		return e.InternalServerError("Could not link the flight.", nil)
	}
	return e.JSON(http.StatusOK, map[string]any{"state": airTrailOk, "airtrailId": payload.AirtrailId})
}

// UnlinkAirTrailFlight forgets which flight in AirTrail a flight of the trip is,
// after the wrong one was picked or the flight was rebooked. The flight stays
// in AirTrail.
func UnlinkAirTrailFlight(e *core.RequestEvent) error {
	record := tripFlight(e, e.Request.PathValue("transportationId"))
	if record == nil {
		return e.NotFoundError("There is no such flight on this trip.", nil)
	}
	unlock := lockFlight(e.Auth.Id, record.Id)
	defer unlock()
	if link := linkedFlight(e.App, e.Auth.Id, record.Id); link != nil {
		if err := e.App.Delete(link); err != nil {
			return e.InternalServerError("Could not unlink the flight.", nil)
		}
	}
	return e.JSON(http.StatusOK, map[string]any{"state": airTrailOk})
}

// ListAirTrailFlights suggests the user's AirTrail flights on a day, for the
// flight form.
func ListAirTrailFlights(e *core.RequestEvent) error {
	trip := e.Get("trip").(*core.Record)
	day := e.Request.URL.Query().Get("date")
	if _, err := time.Parse(time.DateOnly, day); err != nil {
		return e.BadRequestError("date must be a day, such as 2027-04-10", nil)
	}
	config := settings.FetchAirTrail(e.App)
	if !config.Enabled() {
		return e.JSON(http.StatusOK, map[string]any{"state": airTrailOff, "flights": []any{}})
	}
	account := airTrailAccount(e.App, config, e.Auth.Id)
	if account == nil {
		return e.JSON(http.StatusOK, map[string]any{"state": airTrailNotConnected, "flights": []any{}})
	}

	found, err := airTrailClient(config, account).FlightsOn(e.Request.Context(), day)
	if err != nil {
		e.App.Logger().Warn("Could not list AirTrail flights", "user", e.Auth.Id, "error", err)
		return e.JSON(http.StatusOK, map[string]any{"state": airTrailState(err), "flights": []any{}})
	}

	me := account.GetString("airtrailUser")
	linkedTo := map[int]string{}
	for transportationId, airtrailId := range linkedFlights(e.App, account, trip.Id) {
		linkedTo[airtrailId] = transportationId
	}
	flights := make([]airTrailFlight, 0, len(found))
	for _, flight := range found {
		suggestion := airTrailFlight{
			AirtrailId:      flight.Id,
			OriginCode:      airportCode(flight.From),
			DestinationCode: airportCode(flight.To),
			Linked:          linkedTo[flight.Id],
		}
		if flight.FlightNumber != nil {
			suggestion.FlightNumber = flightNumber(*flight.FlightNumber)
		}
		if flight.From != nil {
			// The times it was booked for, as a flight in Surmai has them
			departure := flight.DepartureScheduled
			if departure == nil {
				departure = flight.Departure
			}
			suggestion.DepartureTime = airtrail.Wall(departure, flight.From.Timezone)
			if flight.From.Iata != "" {
				suggestion.Origin = surmaiRecord(e.App, "airports", "iataCode = {:code}", dbx.Params{"code": strings.ToUpper(flight.From.Iata)})
			}
		}
		if flight.To != nil {
			arrival := flight.ArrivalScheduled
			if arrival == nil {
				arrival = flight.Arrival
			}
			suggestion.ArrivalTime = airtrail.Wall(arrival, flight.To.Timezone)
			if flight.To.Iata != "" {
				suggestion.Destination = surmaiRecord(e.App, "airports", "iataCode = {:code}", dbx.Params{"code": strings.ToUpper(flight.To.Iata)})
			}
		}
		if flight.Airline != nil {
			suggestion.AirlineName = flight.Airline.Name
			if flight.Airline.Iata != "" {
				// Codes are used again, so it is the airline that had it that day
				if airline := datasets.FindAirline(e.App, strings.ToUpper(flight.Airline.Iata), flight.Date); airline != nil {
					suggestion.Provider = map[string]any{"id": airline.Id, "name": airline.GetString("name"), "code": airline.GetString("code")}
				}
			}
			if suggestion.Provider == nil && flight.Airline.Name != "" {
				suggestion.Provider = surmaiRecord(e.App, "airlines", "name = {:name}", dbx.Params{"name": flight.Airline.Name})
			}
		}
		for _, passenger := range flight.Passengers {
			if passenger.User != nil && passenger.User.Id == me && passenger.SeatNumber != nil {
				suggestion.Seat = strings.TrimSpace(*passenger.SeatNumber)
			}
		}
		flights = append(flights, suggestion)
	}
	return e.JSON(http.StatusOK, map[string]any{"state": airTrailOk, "flights": flights})
}

// adding keeps one person from adding or linking the same flight twice at once,
// from two tabs, which would make two of it in AirTrail.
var adding sync.Map

func lockFlight(userId, transportationId string) func() {
	lock, _ := adding.LoadOrStore(userId+"/"+transportationId, &sync.Mutex{})
	lock.(*sync.Mutex).Lock()
	return lock.(*sync.Mutex).Unlock
}

// AddFlightToAirTrail adds a flight of the trip to the user's AirTrail, with
// them as its passenger, and links it for them, so it is added once. Nothing is
// added unless the user asks: AirTrail is a log of flights taken. It only
// needs read access to the trip, since it writes nothing on it.
func AddFlightToAirTrail(e *core.RequestEvent) error {
	var payload struct {
		TransportationId string `json:"transportationId"`
	}
	if err := json.NewDecoder(io.LimitReader(e.Request.Body, maxAirTrailRequest)).Decode(&payload); err != nil {
		return e.BadRequestError("invalid request body", nil)
	}
	record := tripFlight(e, payload.TransportationId)
	if record == nil {
		return e.NotFoundError("There is no such flight on this trip.", nil)
	}
	config := settings.FetchAirTrail(e.App)
	if !config.Enabled() {
		return e.JSON(http.StatusOK, map[string]any{"state": airTrailOff})
	}
	account := airTrailAccount(e.App, config, e.Auth.Id)
	if account == nil {
		return e.JSON(http.StatusOK, map[string]any{"state": airTrailNotConnected})
	}
	unlock := lockFlight(e.Auth.Id, record.Id)
	defer unlock()
	if linked := linkedFlight(e.App, e.Auth.Id, record.Id); linkedFor(linked, account) {
		return e.JSON(http.StatusOK, map[string]any{"state": airTrailAlready, "airtrailId": linked.GetInt("airtrailId")})
	}
	client := airTrailClient(config, account)
	// Finished even when the page is closed or the answer is lost, so that a
	// flight AirTrail took is linked and not added again
	ctx := context.WithoutCancel(e.Request.Context())
	failed := func(err error) error {
		e.App.Logger().Warn("Could not add a flight to AirTrail", "user", e.Auth.Id, "flight", record.Id, "error", err)
		return e.JSON(http.StatusOK, map[string]any{"state": airTrailState(err)})
	}

	metadata := metadataOf(record)
	code := func(side string) string {
		if airport, ok := metadata[side].(map[string]any); ok {
			if iata, ok := airport["iataCode"].(string); ok && iata != "" {
				return iata
			}
		}
		return record.GetString(side)
	}
	from, err := client.FindAirport(ctx, code("origin"))
	if err != nil {
		return failed(err)
	}
	to, err := client.FindAirport(ctx, code("destination"))
	if err != nil {
		return failed(err)
	}
	if from == nil || to == nil {
		return e.JSON(http.StatusOK, map[string]any{"state": airTrailNoAirport})
	}

	// The zone Surmai shows the time in comes first, as in flightwatch
	departureZone := firstZone(record.GetString("departureTimezone"), from.Timezone)
	arrivalZone := firstZone(record.GetString("arrivalTimezone"), to.Timezone)
	// Both times are required on a transportation
	departure := record.GetDateTime("departureTime").Time()
	arrival := record.GetDateTime("arrivalTime").Time()
	flight := airtrail.NewFlight{
		Date:       departure.Format(time.DateOnly),
		FromId:     from.Id,
		ToId:       to.Id,
		Passengers: []airtrail.NewPassenger{{UserId: account.GetString("airtrailUser")}},
	}
	if !departure.IsZero() {
		at := airtrail.Instant(departure, departureZone)
		flight.Departure = &at
	}
	if !arrival.IsZero() {
		at := airtrail.Instant(arrival, arrivalZone)
		flight.Arrival = &at
	}
	if number, ok := metadata["flightNumber"].(string); ok && strings.TrimSpace(number) != "" {
		number = flightNumber(number)
		flight.FlightNumber = &number
	}
	// The airline's code, else the airline's part of the flight number, for an
	// airline typed in as a name. One AirTrail does not know is left out
	// rather than refused.
	codes := []string{}
	if provider, ok := metadata["provider"].(map[string]any); ok {
		if code, ok := provider["code"].(string); ok && strings.TrimSpace(code) != "" {
			codes = append(codes, code)
		}
	}
	if flight.FlightNumber != nil {
		if found := airlineOfNumber.FindStringSubmatch(*flight.FlightNumber); found != nil {
			codes = append(codes, found[1])
		}
	}
	for _, code := range codes {
		if airline, err := client.FindAirline(ctx, code); err == nil && airline != nil {
			flight.AirlineId = &airline.Id
			break
		}
	}
	if seats, ok := metadata["seats"].(string); ok && singleSeat.MatchString(strings.TrimSpace(seats)) {
		seat := strings.ToUpper(strings.TrimSpace(seats))
		flight.Passengers[0].SeatNumber = &seat
	}

	id, err := client.AddFlight(ctx, flight)
	if err != nil {
		return failed(err)
	}
	if err := linkFlight(e.App, account, record.Id, id); err != nil {
		// It is in AirTrail now; adding it again would make a second one
		e.App.Logger().Error("Added a flight to AirTrail but could not note it", "flight", record.Id, "airtrailId", id, "error", err)
		return e.InternalServerError("The flight is in AirTrail, but Surmai could not note it.", nil)
	}
	return e.JSON(http.StatusOK, map[string]any{"state": airTrailOk, "airtrailId": id})
}
