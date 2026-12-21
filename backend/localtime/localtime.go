// Package localtime is the one place the Go side of Surmai reads and converts
// the times of bookings.
//
// Surmai stores the time of a booking as the wall-clock time at the place it
// happens, encoded as if it were UTC: a flight leaving New York at 08:15 is
// stored as 08:15Z. The Z is part of the stored form and does not mean UTC.
// A booking may also have the IANA time zone of the place next to that time.
// With one, the time is a real instant; without one it is a floating local
// time, shown as entered and left out of anything that needs an instant.
// See docs/time-zones.md.
package localtime

import (
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/tools/types"
)

const (
	// Layout is a local date and time without a zone, as the MCP tools give it.
	Layout = "2006-01-02T15:04"
	// DateLayout is a local day.
	DateLayout = "2006-01-02"
)

// Wall gives the wall-clock time a stored value stands for, in UTC so that
// its fields are the local date and time as entered.
func Wall(stored time.Time) time.Time {
	return stored.UTC()
}

// Stored encodes a wall-clock time in the stored form: the same date and
// time, in UTC. Any zone on wall is ignored.
func Stored(wall time.Time) time.Time {
	return time.Date(wall.Year(), wall.Month(), wall.Day(), wall.Hour(), wall.Minute(), wall.Second(),
		wall.Nanosecond(), time.UTC)
}

// Format gives a stored value as a local date and time, or "" when unset.
func Format(dt types.DateTime) string {
	if dt.IsZero() {
		return ""
	}
	return Wall(dt.Time()).Format(Layout)
}

// Day gives the local day of a stored value, or "" when unset.
func Day(dt types.DateTime) string {
	if dt.IsZero() {
		return ""
	}
	return Wall(dt.Time()).Format(DateLayout)
}

// Location loads an IANA zone. It reports false for "", for "Local" (the
// server's own zone, which says nothing about the place) and for names the
// zone database does not know, so callers treat them all as floating times.
func Location(zone string) (*time.Location, bool) {
	if zone == "" || zone == "Local" {
		return nil, false
	}
	loc, err := time.LoadLocation(zone)
	if err != nil {
		return nil, false
	}
	return loc, true
}

// Valid reports whether zone is an IANA zone name this server knows.
func Valid(zone string) bool {
	_, ok := Location(zone)
	return ok
}

// Instant converts a stored local time to the instant it is in zone. It
// reports false when the zone is unknown, and the time is then floating.
//
// Daylight-saving changes are resolved as calendar apps do: a time in the
// spring-forward gap, which never happens on the clock, moves forward by the
// length of the gap, and a time in the autumn overlap, which happens twice,
// is the first of the two.
func Instant(stored time.Time, zone string) (time.Time, bool) {
	loc, ok := Location(zone)
	if !ok {
		return time.Time{}, false
	}
	return InstantIn(stored, loc), true
}

// InstantIn is Instant for a zone that is already loaded.
func InstantIn(stored time.Time, loc *time.Location) time.Time {
	wall := Wall(stored)
	// time.Date picks either side of a change without saying which, so try
	// the offsets in force a day either side of the wall time, which are the
	// offsets before and after any change near it.
	before := offsetAt(wall.Add(-24*time.Hour), loc)
	after := offsetAt(wall.Add(24*time.Hour), loc)

	early := wall.Add(-time.Duration(before) * time.Second)
	late := wall.Add(-time.Duration(after) * time.Second)
	earlyFits := Stored(early.In(loc)).Equal(wall)
	lateFits := Stored(late.In(loc)).Equal(wall)

	switch {
	case earlyFits && lateFits:
		// The overlap, or no change at all: the first occurrence.
		if late.Before(early) {
			return late.In(loc)
		}
		return early.In(loc)
	case earlyFits:
		return early.In(loc)
	case lateFits:
		return late.In(loc)
	default:
		// The gap: read the wall time with the offset from before the change,
		// which lands as far after the change as the time was into the gap.
		return early.In(loc)
	}
}

// offsetAt gives the UTC offset in loc, in seconds, at about the instant whose
// UTC fields are those of wall. A day away from a change, being out by the
// offset itself does not matter.
func offsetAt(wall time.Time, loc *time.Location) int {
	_, offset := wall.In(loc).Zone()
	return offset
}

// Duration gives the time between two stored local times in their zones, as
// for a flight that leaves in one zone and lands in another. It reports false
// when either zone is unknown, rather than guessing.
func Duration(start time.Time, startZone string, end time.Time, endZone string) (time.Duration, bool) {
	from, ok := Instant(start, startZone)
	if !ok {
		return 0, false
	}
	to, ok := Instant(end, endZone)
	if !ok {
		return 0, false
	}
	return to.Sub(from), true
}
