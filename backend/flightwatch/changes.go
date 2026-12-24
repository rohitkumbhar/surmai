package flightwatch

import (
	"backend/flights"
	"backend/localtime"
	"backend/notices"
	"strings"
	"time"
)

const (
	// followFrom is how long before it leaves a flight is first looked up.
	followFrom = 24 * time.Hour

	// soon is when people are on their way: from then on a flight is looked up
	// often, and its gate is worth telling. Gates given a day ahead change.
	soon = 4 * time.Hour

	// late is a delay, or a change of one, worth telling
	late = flights.DelayedAfter
	// earlier is how much a delay has to shrink. It is less: someone who
	// trusts the old time could miss the flight.
	earlier = 10 * time.Minute

	// bagsFor is how long after landing the baggage claim is of use
	bagsFor = time.Hour
)

// told is what the people on a flight know, from the notifications they got.
// Before the first it is what was booked.
type told struct {
	Cancelled    bool   `json:"cancelled,omitempty"`
	Diverted     bool   `json:"diverted,omitempty"`
	Gate         string `json:"gate,omitempty"`
	Terminal     string `json:"terminal,omitempty"`
	DelayMinutes int    `json:"delayMinutes,omitempty"`
	BaggageClaim string `json:"baggageClaim,omitempty"`
}

// departure is when a flight is expected to leave, or left.
func (booking Booking) departure(status *flights.FlightStatus) time.Time {
	if status != nil {
		for _, known := range []*time.Time{status.ActualDeparture, status.EstimatedDeparture} {
			if known != nil {
				return *known
			}
		}
		delay := time.Duration(status.DepartureDelayMinutes) * time.Minute
		if status.ScheduledDeparture != nil {
			return status.ScheduledDeparture.Add(delay)
		}
		return booking.departs().Add(delay)
	}
	return booking.departs()
}

// arrival is when a flight is expected to land, or landed.
func (booking Booking) arrival(status *flights.FlightStatus) time.Time {
	if status != nil {
		for _, known := range []*time.Time{status.ActualArrival, status.EstimatedArrival, status.ScheduledArrival} {
			if known != nil {
				return *known
			}
		}
	}
	return booking.lands()
}

// scheduled is when the flight should have left.
func (booking Booking) scheduled(status *flights.FlightStatus) time.Time {
	if status.ScheduledDeparture != nil {
		return *status.ScheduledDeparture
	}
	return booking.departs()
}

// news compares where a flight stands with what the people on it know. It
// returns the kind of notice to send, or "", and what they know after it. A
// notice says everything about the flight, so one is enough when several
// things changed: the one that matters most gives it its title.
func news(known told, booking Booking, status *flights.FlightStatus, now time.Time) (string, told) {
	switch status.Status {
	case flights.StatusCancelled:
		if known.Cancelled {
			return "", known
		}
		known.Cancelled = true
		return notices.FlightCancelled, known

	case flights.StatusDiverted:
		if known.Diverted {
			return "", known
		}
		known.Diverted = true
		return notices.FlightDiverted, known

	case flights.StatusDeparted:
		return "", known

	case flights.StatusLanded:
		if status.BaggageClaim == "" || same(status.BaggageClaim, known.BaggageClaim) ||
			now.Sub(booking.arrival(status)) > bagsFor {
			return "", known
		}
		known.BaggageClaim = status.BaggageClaim
		return notices.FlightBaggage, known
	}

	kind := ""
	is := func(change string) {
		if kind == "" {
			kind = change
		}
	}

	if known.Cancelled {
		is(notices.FlightReinstated)
	}

	delay := time.Duration(status.DepartureDelayMinutes) * time.Minute
	before := time.Duration(known.DelayMinutes) * time.Minute
	switch {
	case delay >= late && (before < late || delay-before >= late || before-delay >= earlier):
		is(notices.FlightDelayed)
	case delay < late && before >= late && before-delay >= earlier:
		is(notices.FlightOnTime)
	}

	if status.DepartureGate != "" && !same(status.DepartureGate, known.Gate) {
		if known.Gate != "" {
			is(notices.FlightGateChanged)
		} else if booking.departure(status).Sub(now) <= soon {
			is(notices.FlightGate)
		}
	}
	if status.DepartureTerminal != "" && !same(status.DepartureTerminal, known.Terminal) {
		if known.Terminal == "" {
			// Nothing to correct: it goes along with the next notice
			known.Terminal = status.DepartureTerminal
		} else {
			is(notices.FlightTerminalChanged)
		}
	}
	if kind == "" {
		return "", known
	}

	known.Cancelled = false
	known.DelayMinutes = status.DepartureDelayMinutes
	if status.DepartureGate != "" {
		known.Gate = status.DepartureGate
	}
	if status.DepartureTerminal != "" {
		known.Terminal = status.DepartureTerminal
	}
	return kind, known
}

func same(a, b string) bool {
	return strings.EqualFold(strings.TrimSpace(a), strings.TrimSpace(b))
}

// noticeOf words a change, with everything else to know about the flight.
func noticeOf(kind string, booking Booking, status *flights.FlightStatus) notices.Notice {
	name := booking.Leg.FlightNumber
	if booking.Leg.Origin != "" && booking.Leg.Destination != "" {
		name += " " + booking.Leg.Origin + " → " + booking.Leg.Destination
	}
	data := map[string]any{"flight": name}
	parts, text := []string{}, []string{}
	add := func(part, english string) {
		parts, text = append(parts, part), append(text, english)
	}

	leaves, booked := booking.clocks(status)
	gate, terminal := status.DepartureGate, status.DepartureTerminal
	subject := ""
	switch kind {
	case notices.FlightCancelled:
		return notices.Notice{Kind: kind, Subject: name + " is cancelled", Data: data,
			Text: "Ask the airline about another flight."}
	case notices.FlightDiverted:
		return notices.Notice{Kind: kind, Subject: name + " is diverted", Data: data,
			Text: "It is not landing where it was booked to. Ask the airline how to go on."}
	case notices.FlightBaggage:
		data["claim"] = status.BaggageClaim
		if status.ArrivalTerminal != "" {
			data["terminal"] = status.ArrivalTerminal
			add("terminal", "Terminal "+status.ArrivalTerminal)
		}
		data[notices.Parts] = parts
		return notices.Notice{Kind: kind, Subject: name + ": bags at " + status.BaggageClaim, Data: data,
			Text: strings.Join(text, " · ")}
	case notices.FlightDelayed:
		subject = name + " is delayed"
	case notices.FlightOnTime:
		subject = name + " is back on time"
	case notices.FlightReinstated:
		subject = name + " is flying after all"
	case notices.FlightGate:
		subject = name + ": gate " + gate
	case notices.FlightGateChanged:
		subject = name + ": gate changed to " + gate
	case notices.FlightTerminalChanged:
		subject = name + ": now from terminal " + terminal
	}

	data["time"] = leaves.Format(localtime.Layout)
	if leaves.Sub(booked) >= late {
		data["booked"] = booked.Format(localtime.Layout)
		add("leaves_late", "Leaves "+leaves.Format("15:04")+" instead of "+booked.Format("15:04"))
	} else {
		add("leaves", "Leaves "+leaves.Format("15:04"))
	}
	if gate != "" {
		data["gate"] = gate
		if kind != notices.FlightGate && kind != notices.FlightGateChanged {
			add("gate", "Gate "+gate)
		}
	}
	if terminal != "" {
		data["terminal"] = terminal
		if kind != notices.FlightTerminalChanged {
			add("terminal", "Terminal "+terminal)
		}
	}
	data[notices.Parts] = parts
	return notices.Notice{Kind: kind, Subject: subject, Text: strings.Join(text, " · "), Data: data}
}

// clocks gives when a flight leaves and when it should have, as the clock at
// its origin shows it. Without the time zone there, the booked time is the only
// one known to be on that clock.
func (booking Booking) clocks(status *flights.FlightStatus) (leaves, booked time.Time) {
	leaves, booked = booking.departure(status), booking.scheduled(status)
	if booking.OriginZone == nil {
		return booking.Leg.Departure.Add(leaves.Sub(booked)), booking.Leg.Departure
	}
	return leaves.In(booking.OriginZone), booked.In(booking.OriginZone)
}

// again is when to look a flight up next, given where it stood just now: nil
// when that could not be found out. The zero time means it is over.
func again(booking Booking, status *flights.FlightStatus, failures int, now time.Time) time.Time {
	departs, lands := booking.departure(status), booking.arrival(status)
	if lands.Before(departs) {
		lands = departs
	}
	where := ""
	if status != nil {
		where = status.Status
	}

	switch where {
	case flights.StatusDiverted:
		return time.Time{}

	case flights.StatusCancelled:
		// Some fly after all
		if next := now.Add(2 * time.Hour); next.Before(booking.departs()) {
			return next
		}
		return time.Time{}

	case flights.StatusLanded:
		if status.BaggageClaim != "" || now.Sub(lands) >= bagsFor {
			return time.Time{}
		}
		return now.Add(15 * time.Minute)

	case flights.StatusDeparted:
		if now.After(lands.Add(3 * time.Hour)) {
			return time.Time{}
		}
		// Whoever is on it cannot do anything until it lands
		return latest(now.Add(15*time.Minute), lands.Add(-15*time.Minute))
	}

	wait := 10 * time.Minute
	switch left := departs.Sub(now); {
	case left > followFrom:
		return departs.Add(-followFrom)
	case left > soon:
		// Not past the time from which it is looked up often
		wait = min(time.Hour, max(left-soon, wait))
	case left < -6*time.Hour:
		// It should have left long ago, and nobody says that it did
		return time.Time{}
	case left < -time.Hour:
		wait = time.Hour
	}
	// A wrong flight number, or a provider that is down, is asked ever less
	return now.Add(max(wait, min(10*time.Minute<<min(failures, 3), time.Hour)))
}

func latest(a, b time.Time) time.Time {
	if a.After(b) {
		return a
	}
	return b
}
