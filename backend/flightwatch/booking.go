// Package flightwatch follows booked flights. It looks up where a flight
// stands, for the trip page and for itself, and tells the people on a flight
// when something they need to know changes: the gate, a delay, a cancellation.
package flightwatch

import (
	"backend/flights"
	"backend/localtime"
	"encoding/json"
	"strings"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// Booking is a flight on a trip, as far as looking it up goes.
type Booking struct {
	Leg flights.Leg
	// Arrival is when it is booked to land, as the local time at its
	// destination marked UTC
	Arrival time.Time
	// The time zones at both ends, nil when not known
	OriginZone      *time.Location
	DestinationZone *time.Location
}

type airport struct {
	IataCode string `json:"iataCode"`
	Timezone string `json:"timezone"`
}

// BookingFrom reads a transportation record. It reports false when the record
// is not a flight that can be looked up.
func BookingFrom(record *core.Record) (Booking, bool) {
	if record.GetString("type") != "flight" {
		return Booking{}, false
	}
	var metadata struct {
		FlightNumber string          `json:"flightNumber"`
		Origin       json.RawMessage `json:"origin"`
		Destination  json.RawMessage `json:"destination"`
	}
	_ = json.Unmarshal([]byte(record.GetString("metadata")), &metadata)
	number := strings.ToUpper(strings.ReplaceAll(metadata.FlightNumber, " ", ""))
	departure := record.GetDateTime("departureTime").Time()
	if number == "" || departure.IsZero() {
		return Booking{}, false
	}

	// An airport may also be saved as plain text, which leaves these empty
	var origin, destination airport
	_ = json.Unmarshal(metadata.Origin, &origin)
	_ = json.Unmarshal(metadata.Destination, &destination)
	return Booking{
		Leg: flights.Leg{
			FlightNumber: number,
			Departure:    departure.UTC(),
			Origin:       strings.ToUpper(strings.TrimSpace(origin.IataCode)),
			Destination:  strings.ToUpper(strings.TrimSpace(destination.IataCode)),
		},
		Arrival:         record.GetDateTime("arrivalTime").Time().UTC(),
		OriginZone:      zoneOf(record.GetString("departureTimezone"), origin.Timezone),
		DestinationZone: zoneOf(record.GetString("arrivalTimezone"), destination.Timezone),
	}, true
}

// zoneOf is the time zone of one end of a flight: the booking's own zone
// field, which Surmai fills in as it is saved, else the zone of the airport
// saved with it.
func zoneOf(names ...string) *time.Location {
	for _, name := range names {
		if zone, ok := localtime.Location(name); ok {
			return zone
		}
	}
	return nil
}

func orUTC(zone *time.Location) *time.Location {
	if zone == nil {
		return time.UTC
	}
	return zone
}

// departs and lands are the booked times as instants, hours off at worst when
// the time zone is not known.
func (booking Booking) departs() time.Time {
	return localtime.InstantIn(booking.Leg.Departure, orUTC(booking.OriginZone))
}

func (booking Booking) lands() time.Time {
	lands := time.Time{}
	if !booking.Arrival.IsZero() {
		lands = localtime.InstantIn(booking.Arrival, orUTC(booking.DestinationZone))
	}
	if departs := booking.departs(); lands.Before(departs) {
		return departs
	}
	return lands
}

// key names the booked leg. Changing the booking changes it.
func (booking Booking) key() string {
	return strings.Join([]string{booking.Leg.FlightNumber, booking.Leg.Departure.Format(localtime.Layout),
		booking.Leg.Origin, booking.Leg.Destination}, "-")
}

// FliesOn reports whether now falls on the days the flight flies: from the day
// it leaves at its origin to the day it lands at its destination.
func (booking Booking) FliesOn(now time.Time) bool {
	leaves, lands := dayOf(booking.Leg.Departure), dayOf(booking.Arrival)
	if lands.Before(leaves) {
		lands = leaves
	}
	return !dayOf(now.In(orUTC(booking.OriginZone))).Before(leaves) &&
		!dayOf(now.In(orUTC(booking.DestinationZone))).After(lands)
}

// dayOf is the calendar day a time shows, whatever its zone. Times on trips are
// the local time at the place marked UTC, so for them it is the local day.
func dayOf(value time.Time) time.Time {
	return time.Date(value.Year(), value.Month(), value.Day(), 0, 0, 0, 0, time.UTC)
}
