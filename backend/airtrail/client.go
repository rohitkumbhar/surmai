// Package airtrail talks to an AirTrail server (https://github.com/johanohly/AirTrail),
// a log of the flights someone has taken, through its API v1.
//
// Each person connects their own account with an API key they made in
// AirTrail. The key is a secret: it goes in the Authorization header only, and
// no error repeats it.
package airtrail

import (
	"backend/useragent"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
)

// What can be wrong. They are told apart because each asks for something else
// of the person who sees it.
var (
	// ErrUnreachable: no AirTrail answers at the address
	ErrUnreachable = errors.New("AirTrail does not answer")
	// ErrKey: AirTrail does not accept the key, or it was revoked
	ErrKey = errors.New("AirTrail does not accept the API key")
	// ErrScope: the key may not do this, or the person's role in AirTrail
	// does not allow it
	ErrScope = errors.New("the API key may not do this")
	// ErrRejected: AirTrail did not take the flight as it was sent
	ErrRejected = errors.New("AirTrail did not take the flight")
)

const (
	timeout   = 15 * time.Second
	maxAnswer = 4 << 20
	maxKey    = 500
	pageSize  = 100
	// How many pages of flights are read, newest first, looking for a day:
	// 2,000 flights
	maxPages = 20
)

// Not to be redirected: the administrator chose this server, and the key would
// go along to the one it points to.
var client = &http.Client{
	Timeout:       timeout,
	CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
}

// Client calls one AirTrail server as one person.
type Client struct {
	// Server is the origin Surmai reaches AirTrail at
	Server string
	Key    string
}

// ValidKey reports whether a key could be one. It is not sent anywhere.
func ValidKey(key string) bool {
	if key == "" || len(key) > maxKey {
		return false
	}
	for _, r := range key {
		if r <= ' ' || r > '~' {
			return false
		}
	}
	return true
}

// Origin returns the origin of a server address, such as
// https://flights.example.com, or an error for anything else.
func Origin(address string) (string, error) {
	parsed, err := url.Parse(strings.TrimSpace(address))
	if err != nil || parsed.Hostname() == "" || parsed.User != nil || parsed.RawQuery != "" || parsed.Fragment != "" {
		return "", errors.New("not the address of a server")
	}
	if path := strings.Trim(parsed.Path, "/"); path != "" {
		return "", errors.New("not the address of a server")
	}
	scheme, host := strings.ToLower(parsed.Scheme), strings.ToLower(parsed.Host)
	switch scheme {
	case "https":
		host = strings.TrimSuffix(host, ":443")
	case "http":
		host = strings.TrimSuffix(host, ":80")
	default:
		return "", errors.New("not the address of a server")
	}
	return scheme + "://" + strings.TrimSuffix(host, ":"), nil
}

// Discover asks a server which release of AirTrail it runs, without a key. It
// fails unless the server speaks API v1.
func Discover(ctx context.Context, server string) (string, error) {
	var answer struct {
		Api struct {
			Version string `json:"version"`
		} `json:"api"`
		Instance struct {
			Version string `json:"version"`
		} `json:"instance"`
	}
	if err := (Client{Server: server}).ask(ctx, http.MethodGet, "/api/v1", nil, &answer); err != nil {
		return "", err
	}
	if answer.Api.Version != "v1" {
		return "", fmt.Errorf("%w: it does not offer API v1", ErrUnreachable)
	}
	return cleanText(answer.Instance.Version, 40), nil
}

// Me is the person a key belongs to.
type Me struct {
	Id          string `json:"id"`
	Username    string `json:"username"`
	DisplayName string `json:"displayName"`
}

// Name is how the person is shown.
func (m Me) Name() string {
	if name := cleanText(m.DisplayName, 100); name != "" {
		return name
	}
	return cleanText(m.Username, 100)
}

// Me asks whose key it is. It is how a key is checked.
func (c Client) Me(ctx context.Context) (Me, error) {
	var answer struct {
		Data Me `json:"data"`
	}
	if err := c.ask(ctx, http.MethodGet, "/api/v1/me", nil, &answer); err != nil {
		return Me{}, err
	}
	if answer.Data.Id == "" {
		return Me{}, fmt.Errorf("%w: the answer is not from AirTrail", ErrUnreachable)
	}
	return answer.Data, nil
}

// Airport is an airport as AirTrail knows it.
type Airport struct {
	Id       int    `json:"id"`
	Icao     string `json:"icao"`
	Iata     string `json:"iata"`
	Name     string `json:"name"`
	Timezone string `json:"timezone"`
}

// Airline is an airline as AirTrail knows it.
type Airline struct {
	Id   int    `json:"id"`
	Name string `json:"name"`
	Icao string `json:"icao"`
	Iata string `json:"iata"`
}

// Passenger is one person on a flight. User is empty for a guest.
type Passenger struct {
	User *struct {
		Id string `json:"id"`
	} `json:"user"`
	SeatNumber *string `json:"seatNumber"`
}

// Flight is a flight in someone's log. Its times are instants, with an offset.
type Flight struct {
	Id                 int         `json:"id"`
	Date               string      `json:"date"`
	DatePrecision      string      `json:"datePrecision"`
	Departure          *string     `json:"departure"`
	Arrival            *string     `json:"arrival"`
	DepartureScheduled *string     `json:"departureScheduled"`
	ArrivalScheduled   *string     `json:"arrivalScheduled"`
	FlightNumber       *string     `json:"flightNumber"`
	From               *Airport    `json:"from"`
	To                 *Airport    `json:"to"`
	Airline            *Airline    `json:"airline"`
	Passengers         []Passenger `json:"passengers"`
}

// FlightsOn lists the person's own flights on a day, as 2027-04-10. AirTrail
// lists them newest first and cannot be asked for a day, so its list is read
// until the day is passed.
func (c Client) FlightsOn(ctx context.Context, day string) ([]Flight, error) {
	if _, err := time.Parse(time.DateOnly, day); err != nil {
		return nil, errors.New("not a day")
	}
	found := []Flight{}
	cursor := ""
	for range maxPages {
		query := url.Values{"scope": {"mine"}, "limit": {fmt.Sprint(pageSize)}}
		if cursor != "" {
			query.Set("cursor", cursor)
		}
		var answer struct {
			Data []Flight `json:"data"`
			Page struct {
				NextCursor *string `json:"nextCursor"`
			} `json:"page"`
		}
		if err := c.ask(ctx, http.MethodGet, "/api/v1/flights?"+query.Encode(), nil, &answer); err != nil {
			return nil, err
		}
		passed := false
		for _, flight := range answer.Data {
			switch {
			case flight.Date == day && flight.DatePrecision != "month" && flight.DatePrecision != "year":
				found = append(found, flight)
			case flight.Date != "" && flight.Date < day:
				passed = true
			}
		}
		if passed || answer.Page.NextCursor == nil || *answer.Page.NextCursor == "" || len(answer.Data) == 0 {
			break
		}
		cursor = *answer.Page.NextCursor
	}
	return found, nil
}

// FindAirport looks up an airport by its IATA or ICAO code. AirTrail ranks an
// exact code above the airports whose name contains it, so the first page holds
// it when there is one.
func (c Client) FindAirport(ctx context.Context, code string) (*Airport, error) {
	code = strings.ToUpper(strings.TrimSpace(code))
	if code == "" {
		return nil, nil
	}
	var answer struct {
		Data []Airport `json:"data"`
	}
	if err := c.ask(ctx, http.MethodGet, "/api/v1/airports?"+url.Values{"query": {code}}.Encode(), nil, &answer); err != nil {
		return nil, err
	}
	for _, airport := range answer.Data {
		if strings.EqualFold(airport.Iata, code) || strings.EqualFold(airport.Icao, code) {
			return &airport, nil
		}
	}
	return nil, nil
}

// FindAirline looks up an airline by its IATA or ICAO code, which AirTrail ranks
// first as well. Nil is not an error: a flight can go without.
func (c Client) FindAirline(ctx context.Context, code string) (*Airline, error) {
	code = strings.ToUpper(strings.TrimSpace(code))
	if code == "" {
		return nil, nil
	}
	var answer struct {
		Data []Airline `json:"data"`
	}
	if err := c.ask(ctx, http.MethodGet, "/api/v1/airlines?"+url.Values{"query": {code}}.Encode(), nil, &answer); err != nil {
		return nil, err
	}
	for _, airline := range answer.Data {
		if strings.EqualFold(airline.Iata, code) || strings.EqualFold(airline.Icao, code) {
			return &airline, nil
		}
	}
	return nil, nil
}

// NewPassenger is the person adding the flight.
type NewPassenger struct {
	UserId     string  `json:"userId"`
	SeatNumber *string `json:"seatNumber"`
}

// NewFlight is a flight to add. Times have an offset.
type NewFlight struct {
	Date         string         `json:"date"`
	FromId       int            `json:"fromId"`
	ToId         int            `json:"toId"`
	Departure    *string        `json:"departure"`
	Arrival      *string        `json:"arrival"`
	FlightNumber *string        `json:"flightNumber"`
	AirlineId    *int           `json:"airlineId"`
	Passengers   []NewPassenger `json:"passengers"`
}

// AddFlight adds a flight to the person's log and returns its id.
func (c Client) AddFlight(ctx context.Context, flight NewFlight) (int, error) {
	var answer struct {
		Data struct {
			Id int `json:"id"`
		} `json:"data"`
	}
	if err := c.ask(ctx, http.MethodPost, "/api/v1/flights", flight, &answer); err != nil {
		return 0, err
	}
	if answer.Data.Id <= 0 {
		return 0, fmt.Errorf("%w: the answer is not from AirTrail", ErrUnreachable)
	}
	return answer.Data.Id, nil
}

// ask sends a request and reads the JSON it is answered with.
func (c Client) ask(ctx context.Context, method, path string, body, answer any) error {
	var content io.Reader
	if body != nil {
		encoded, err := json.Marshal(body)
		if err != nil {
			return err
		}
		content = bytes.NewReader(encoded)
	}
	request, err := http.NewRequestWithContext(ctx, method, c.Server+path, content)
	if err != nil {
		return fmt.Errorf("%w: %v", ErrUnreachable, plain(err))
	}
	request.Header.Set("Accept", "application/json")
	useragent.Apply(request)
	if body != nil {
		request.Header.Set("Content-Type", "application/json")
	}
	if c.Key != "" {
		request.Header.Set("Authorization", "Bearer "+c.Key)
	}
	response, err := client.Do(request)
	if err != nil {
		return fmt.Errorf("%w: %v", ErrUnreachable, plain(err))
	}
	defer response.Body.Close()

	read, err := io.ReadAll(io.LimitReader(response.Body, maxAnswer+1))
	if err != nil {
		return fmt.Errorf("%w: %v", ErrUnreachable, plain(err))
	}
	switch status := response.StatusCode; {
	case status == http.StatusUnauthorized:
		return ErrKey
	case status == http.StatusForbidden:
		return fmt.Errorf("%w: %s", ErrScope, problem(read))
	case status == http.StatusUnprocessableEntity || status == http.StatusBadRequest || status == http.StatusConflict:
		return fmt.Errorf("%w: %s", ErrRejected, problem(read))
	case status < 200 || status > 299:
		return fmt.Errorf("%w: status %d", ErrUnreachable, status)
	case len(read) > maxAnswer:
		return fmt.Errorf("%w: the answer is too long", ErrUnreachable)
	}
	if answer == nil {
		return nil
	}
	if err := json.Unmarshal(read, answer); err != nil {
		return fmt.Errorf("%w: the answer is not from AirTrail", ErrUnreachable)
	}
	return nil
}

// problem is the message of an AirTrail error, shortened.
func problem(content []byte) string {
	var answer struct {
		Error struct {
			Code    string `json:"code"`
			Message string `json:"message"`
		} `json:"error"`
	}
	if json.Unmarshal(content, &answer) != nil {
		return "no reason given"
	}
	text := strings.TrimSpace(answer.Error.Code + " " + answer.Error.Message)
	if text == "" {
		return "no reason given"
	}
	return cleanText(text, 200)
}

// plain is an error without the address it was about, which can hold a cursor.
func plain(err error) string {
	var urlErr *url.Error
	if errors.As(err, &urlErr) {
		return urlErr.Err.Error()
	}
	return err.Error()
}

// cleanText keeps printable text, up to n runes.
func cleanText(text string, n int) string {
	text = strings.Map(func(r rune) rune {
		if r < ' ' || r == 0x7f {
			return -1
		}
		return r
	}, strings.TrimSpace(text))
	if runes := []rune(text); len(runes) > n {
		text = string(runes[:n])
	}
	return text
}
