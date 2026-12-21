// Package tripdates holds a trip's first and last days.
//
// A trip's dates are calendar days. The web app has always saved them as the
// browser's local midnight and end of day, as real instants, in startDate and
// endDate, so a trip created in Paris began a day early for a collaborator in
// New York. Those fields stay exactly as they are, for every app and client
// that already reads or writes them. Next to them, startDay and endDay hold
// the days themselves, stored like every other date in Surmai: the day at
// midnight, written as UTC (2027-04-10 00:00:00.000Z), so a trip reads the
// same wherever it is opened. daysSource says how the days were found.
//
// The server keeps the two in step: days from startDate and endDate when an
// older client changes those, and startDate and endDate from the days when a
// client sends only days. See docs/time-zones.md.
package tripdates

import (
	"time"

	"backend/localtime"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// Source says how a trip's days were found.
type Source string

const (
	// Picked days were sent by a client that knows about days.
	Picked Source = "picked"
	// Zone days were read in the profile zone of the person who saved the
	// trip, or of its owner, where the stored instants are exactly midnight
	// and the end of a day: exact.
	Zone Source = "zone"
	// Offset days were read from the instants alone. Local midnight falls on
	// a quarter hour in UTC, which finds the day for every offset from UTC-10
	// to UTC+13.
	Offset Source = "offset"
	// Fallback days came from instants that are midnight nowhere, such as
	// from an import or a script, read in the owner's zone or UTC.
	Fallback Source = "fallback"
)

const (
	StartDayField   = "startDay"
	EndDayField     = "endDay"
	DaysSourceField = "daysSource"
)

// Day gives the stored form of the day of t: midnight, written as UTC.
func Day(t time.Time) time.Time {
	return time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, time.UTC)
}

// Infer finds the days a trip's legacy startDate and endDate were picked for.
// zones are the profile zones to try first, most likely first; nil entries
// are skipped. Either instant may be zero, and its day is then zero.
func Infer(start, end time.Time, zones ...*time.Location) (startDay, endDay time.Time, source Source) {
	source = Zone
	worse := func(s Source) {
		rank := map[Source]int{Picked: 0, Zone: 1, Offset: 2, Fallback: 3}
		if rank[s] > rank[source] {
			source = s
		}
	}

	if !start.IsZero() {
		day, s := firstDay(start, zones)
		startDay = day
		worse(s)
	}
	if !end.IsZero() {
		day, s := lastDay(end, zones)
		endDay = day
		worse(s)
	}
	if !startDay.IsZero() && !endDay.IsZero() && endDay.Before(startDay) {
		endDay = startDay
	}
	return startDay, endDay, source
}

// firstDay finds the day a legacy start is the midnight of.
func firstDay(t time.Time, zones []*time.Location) (time.Time, Source) {
	for _, zone := range zones {
		if zone != nil && isMidnight(t.In(zone)) {
			return Day(t.In(zone)), Zone
		}
	}
	if onQuarterHour(t) {
		// Midnight in the zone the browser was in, which is 13 hours or less
		// behind or ahead of UTC: adding 13 hours lands on that day.
		return Day(t.UTC().Add(13 * time.Hour)), Offset
	}
	return Day(fallbackIn(t, zones)), Fallback
}

// lastDay finds the last day of a legacy end. The create form saved the end
// of the day to the second (23:59:59.000), the edit form to the millisecond
// (23:59:59.999), and older data may hold midnight of the last day.
func lastDay(t time.Time, zones []*time.Location) (time.Time, Source) {
	// Round up to the next whole second, which is midnight after the last
	// day for both forms.
	next := t.Truncate(time.Second).Add(time.Second)
	for _, zone := range zones {
		if zone == nil {
			continue
		}
		if isMidnight(next.In(zone)) {
			return Day(next.In(zone).AddDate(0, 0, -1)), Zone
		}
		if isMidnight(t.In(zone)) {
			return Day(t.In(zone)), Zone
		}
	}
	if onQuarterHour(next) {
		return Day(next.UTC().Add(13*time.Hour).AddDate(0, 0, -1)), Offset
	}
	if onQuarterHour(t) {
		return Day(t.UTC().Add(13 * time.Hour)), Offset
	}
	return Day(fallbackIn(t, zones)), Fallback
}

func fallbackIn(t time.Time, zones []*time.Location) time.Time {
	for _, zone := range zones {
		if zone != nil {
			return t.In(zone)
		}
	}
	return t.UTC()
}

// Instants gives the legacy startDate and endDate for a trip's days, as the
// web app would have saved them in zone: local midnight of the first day and
// the last millisecond of the last day. Older apps read these.
func Instants(startDay, endDay time.Time, zone *time.Location) (start, end time.Time) {
	if zone == nil {
		zone = time.UTC
	}
	if !startDay.IsZero() {
		start = time.Date(startDay.Year(), startDay.Month(), startDay.Day(), 0, 0, 0, 0, zone).UTC()
	}
	if !endDay.IsZero() {
		end = time.Date(endDay.Year(), endDay.Month(), endDay.Day(), 23, 59, 59, int(999*time.Millisecond), zone).UTC()
	}
	return start, end
}

// Days gives a trip's first and last days, from startDay and endDay, or for a
// trip whose days were never worked out, from startDate and endDate read in
// zone. ok is false when the trip has no dates at all.
func Days(trip *core.Record, zone *time.Location) (first, last time.Time, ok bool) {
	first = trip.GetDateTime(StartDayField).Time()
	last = trip.GetDateTime(EndDayField).Time()
	if first.IsZero() || last.IsZero() {
		legacyFirst, legacyLast, _ := Infer(trip.GetDateTime("startDate").Time(), trip.GetDateTime("endDate").Time(), zone)
		if first.IsZero() {
			first = legacyFirst
		}
		if last.IsZero() {
			last = legacyLast
		}
	}
	return localtime.Wall(first), localtime.Wall(last), !first.IsZero() || !last.IsZero()
}

// ProfileZone is the time zone in a user's profile, or nil.
func ProfileZone(user *core.Record) *time.Location {
	if user == nil {
		return nil
	}
	if loc, ok := localtime.Location(user.GetString("timezone")); ok {
		return loc
	}
	return nil
}

func isMidnight(t time.Time) bool {
	return t.Hour() == 0 && t.Minute() == 0 && t.Second() == 0 && t.Nanosecond() == 0
}

func onQuarterHour(t time.Time) bool {
	u := t.UTC()
	return u.Second() == 0 && u.Nanosecond() == 0 && u.Minute()%15 == 0
}
