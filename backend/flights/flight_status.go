package flights

import "time"

// The states a flight can be in on the day it flies.
const (
	StatusScheduled = "scheduled"
	StatusDelayed   = "delayed"
	StatusDeparted  = "departed"
	StatusLanded    = "landed"
	StatusCancelled = "cancelled"
	StatusDiverted  = "diverted"
)

// DelayedAfter is how late a flight has to be expected before it counts as
// delayed, the threshold airlines and airports use.
const DelayedAfter = 15 * time.Minute

// FlightStatus is where a flight stands on the day it flies: its gates and
// terminals, how late it is, and its expected and actual times.
type FlightStatus struct {
	Status string `json:"status"`

	DepartureGate     string `json:"departureGate,omitempty"`
	DepartureTerminal string `json:"departureTerminal,omitempty"`
	ArrivalGate       string `json:"arrivalGate,omitempty"`
	ArrivalTerminal   string `json:"arrivalTerminal,omitempty"`
	BaggageClaim      string `json:"baggageClaim,omitempty"`

	// Minutes late; negative when early
	DepartureDelayMinutes int `json:"departureDelayMinutes"`
	ArrivalDelayMinutes   int `json:"arrivalDelayMinutes"`

	ScheduledDeparture *time.Time `json:"scheduledDeparture,omitempty"`
	EstimatedDeparture *time.Time `json:"estimatedDeparture,omitempty"`
	ActualDeparture    *time.Time `json:"actualDeparture,omitempty"`
	ScheduledArrival   *time.Time `json:"scheduledArrival,omitempty"`
	EstimatedArrival   *time.Time `json:"estimatedArrival,omitempty"`
	ActualArrival      *time.Time `json:"actualArrival,omitempty"`

	// When the provider was asked
	CheckedAt time.Time `json:"checkedAt"`
}

// Leg says which flight to look up. A number alone is not enough: one number
// can fly several legs in a day, such as Sydney to Singapore and on to London.
type Leg struct {
	FlightNumber string

	// Departure is when it is booked to leave, as the local time at its origin
	// marked UTC, the way trips keep times
	Departure time.Time

	// The IATA codes of the booked airports, empty when not known
	Origin      string
	Destination string
}

// StatusProvider looks up a flight on the day it leaves its origin. Only
// providers with live data implement it.
type StatusProvider interface {
	GetFlightStatus(leg Leg, config *FlightInfoProviderConfig) (*FlightStatus, error)
}
