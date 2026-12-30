package airtrail_test

import (
	"backend/airtrail"
	"backend/testutil"
	"context"
	"errors"
	"fmt"
	"strings"
	"testing"
	"time"
)

func TestOrigin(t *testing.T) {
	for address, want := range map[string]string{
		"https://flights.example.com":       "https://flights.example.com",
		" https://Flights.example.com:443/": "https://flights.example.com",
		"http://airtrail:3000":              "http://airtrail:3000",
		"https://flights.example.com/api":   "",
		"ftp://flights.example.com":         "",
		"https://user:pw@flights.example":   "",
		"flights.example.com":               "",
	} {
		got, err := airtrail.Origin(address)
		if got != want || (want == "") != (err != nil) {
			t.Errorf("Origin(%q) = %q, %v; want %q", address, got, err, want)
		}
	}
}

func TestTimes(t *testing.T) {
	at := "2026-08-08T10:36:00.000+00:00"
	if got := airtrail.Wall(&at, "Europe/Luxembourg"); got != "2026-08-08 12:36:00" {
		t.Errorf("Wall = %q", got)
	}
	if got := airtrail.Wall(nil, "Europe/Berlin"); got != "" {
		t.Errorf("Wall without an instant = %q", got)
	}
	// Surmai keeps the clock at the place as if it were UTC
	wall := time.Date(2026, 1, 8, 12, 36, 0, 0, time.UTC)
	if got := airtrail.Instant(wall, "Europe/Berlin"); got != "2026-01-08T12:36:00+01:00" {
		t.Errorf("Instant in winter = %q", got)
	}
	if got := airtrail.Instant(wall, ""); got != "2026-01-08T12:36:00Z" {
		t.Errorf("Instant without a zone = %q", got)
	}
}

func TestDiscover(t *testing.T) {
	fake := testutil.NewFakeAirTrail(t)
	version, err := airtrail.Discover(context.Background(), fake.URL)
	if err != nil || version != "3.9.0" {
		t.Errorf("Discover = %q, %v", version, err)
	}
}

func TestAWrongKeyIsNotRepeated(t *testing.T) {
	fake := testutil.NewFakeAirTrail(t)
	_, err := airtrail.Client{Server: fake.URL, Key: "secret-guess-123"}.Me(context.Background())
	if !errors.Is(err, airtrail.ErrKey) || strings.Contains(err.Error(), "secret-guess") {
		t.Errorf("Me with a wrong key = %v", err)
	}
}

func TestFlightsOnADay(t *testing.T) {
	fake := testutil.NewFakeAirTrail(t)
	fake.PageSize = 2
	for i, date := range []string{"2026-09-01", "2026-08-08", "2026-08-06", "2026-08-06", "2026-08-01", "2026-07-01", "2026-06-01"} {
		fake.Flights = append(fake.Flights, testutil.AirTrailFlight(80-i, date))
	}
	month := testutil.AirTrailFlight(99, "2026-08-06")
	month["datePrecision"] = "month"
	fake.Flights = append(fake.Flights[:3], append([]map[string]any{month}, fake.Flights[3:]...)...)

	client := airtrail.Client{Server: fake.URL, Key: testutil.AirTrailKey}
	flights, err := client.FlightsOn(context.Background(), "2026-08-06")
	if err != nil {
		t.Fatal(err)
	}
	ids := fmt.Sprint(len(flights))
	for _, flight := range flights {
		ids += fmt.Sprintf(" %d", flight.Id)
	}
	if ids != "2 78 77" {
		t.Errorf("flights on the day: %s", ids)
	}
	if fake.Pages != 3 {
		t.Errorf("read %d pages, want 3: it stops once the day is passed", fake.Pages)
	}
}

func TestAddAFlight(t *testing.T) {
	fake := testutil.NewFakeAirTrail(t)
	client := airtrail.Client{Server: fake.URL, Key: testutil.AirTrailKey}
	from, err := client.FindAirport(context.Background(), "ber")
	if err != nil || from == nil || from.Id != 23335 {
		t.Fatalf("FindAirport = %v, %v", from, err)
	}
	departure := "2026-08-06T21:05:00+02:00"
	id, err := client.AddFlight(context.Background(), airtrail.NewFlight{
		Date: "2026-08-06", FromId: from.Id, ToId: 24479, Departure: &departure,
		Passengers: []airtrail.NewPassenger{{UserId: "kyvb8k3lnub5y5f"}},
	})
	if err != nil || id != 101 {
		t.Fatalf("AddFlight = %d, %v", id, err)
	}
	if got := fake.Added[0]["departure"]; got != departure {
		t.Errorf("sent departure %v", got)
	}

	fake.Forbid = true
	if _, err := client.AddFlight(context.Background(), airtrail.NewFlight{}); !errors.Is(err, airtrail.ErrScope) {
		t.Errorf("AddFlight without the scope = %v", err)
	}
}
