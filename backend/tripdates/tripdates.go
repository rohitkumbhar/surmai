// Package tripdates holds how Surmai stores a trip's start and end dates.
//
// A trip's dates are calendar days. They are stored like every other date
// and time in Surmai, as the local wall-clock time written as if it were UTC
// (see src/lib/time.ts), so a trip reads the same wherever it is opened:
//
//	start: the first day at midnight,   2027-04-10 00:00:00Z
//	end:   the last day at 23:59:59,    2027-04-14 23:59:59Z
//
// Before that, the web app saved the browser's local midnight and end of day as
// real instants, so a trip created in Paris began a day early for a
// collaborator in New York. Normalize converts such legacy dates.
package tripdates

import (
	"time"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// Start is the stored start of a trip that begins on the day of t.
func Start(t time.Time) time.Time {
	return time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, time.UTC)
}

// End is the stored end of a trip whose last day is the day of t.
func End(t time.Time) time.Time {
	return time.Date(t.Year(), t.Month(), t.Day(), 23, 59, 59, 0, time.UTC)
}

// IsStart reports whether t is stored the current way for a start.
func IsStart(t time.Time) bool {
	u := t.UTC()
	return u.Hour() == 0 && u.Minute() == 0 && u.Second() == 0 && u.Nanosecond() == 0
}

// IsEnd reports whether t is stored the current way for an end. The web app
// used to save the last millisecond of the day, which still counts.
func IsEnd(t time.Time) bool {
	u := t.UTC()
	return u.Hour() == 23 && u.Minute() == 59 && u.Second() == 59
}

// Normalize returns a trip's dates stored the current way. Dates that already
// are, are returned unchanged, so it is safe to run on any trip. owner is the
// trip owner's profile time zone, or nil.
func Normalize(start, end time.Time, owner *time.Location) (time.Time, time.Time) {
	newStart, newEnd := start, end
	if !start.IsZero() && !IsStart(start) {
		newStart = Start(legacyDay(start, owner))
	}
	if !end.IsZero() && !IsEnd(end) {
		newEnd = End(legacyLastDay(end, owner))
	}
	if !newStart.IsZero() && !newEnd.IsZero() && newEnd.Before(newStart) {
		newEnd = End(newStart)
	}
	return newStart, newEnd
}

// legacyDay finds the calendar day a legacy start was picked for.
func legacyDay(t time.Time, owner *time.Location) time.Time {
	// The owner's own zone, when t is midnight there: exact, wherever they live.
	if owner != nil && isMidnight(t.In(owner)) {
		return t.In(owner)
	}
	// Otherwise t is midnight in whatever zone the browser was in. Local
	// midnight falls on a quarter hour in UTC, and adding 13 hours lands on the
	// picked day for every offset from UTC-10 to UTC+13: everywhere people live
	// except Samoa's neighbours at UTC-11 and the Line Islands at UTC+14, which
	// the owner's zone above covers when it is set.
	if onQuarterHour(t) {
		return t.UTC().Add(13 * time.Hour)
	}
	// A time of day that is midnight nowhere came from somewhere other than the
	// trip form, such as an import: take its day where the owner lives.
	if owner != nil {
		return t.In(owner)
	}
	return t.UTC()
}

// legacyLastDay finds the last day of a legacy end. The form saved the last
// millisecond of that day; older data may hold midnight of the last day.
func legacyLastDay(t time.Time, owner *time.Location) time.Time {
	next := t.Add(time.Millisecond)
	if (owner != nil && isMidnight(next.In(owner))) || onQuarterHour(next) {
		return legacyDay(next, owner).AddDate(0, 0, -1)
	}
	return legacyDay(t, owner)
}

func isMidnight(t time.Time) bool {
	return t.Hour() == 0 && t.Minute() == 0 && t.Second() == 0 && t.Nanosecond() == 0
}

func onQuarterHour(t time.Time) bool {
	u := t.UTC()
	return u.Second() == 0 && u.Nanosecond() == 0 && u.Minute()%15 == 0
}

// OwnerZone is the time zone in a user's profile, or nil.
func OwnerZone(user *core.Record) *time.Location {
	if user == nil {
		return nil
	}
	if name := user.GetString("timezone"); name != "" {
		if loc, err := time.LoadLocation(name); err == nil {
			return loc
		}
	}
	return nil
}

// MigrateLegacy converts the dates of every trip still stored the legacy way.
// It writes to the database directly, so record hooks such as notifications
// do not run, and returns how many trips it changed.
func MigrateLegacy(app core.App) (int, error) {
	trips, err := app.FindAllRecords("trips")
	if err != nil {
		return 0, err
	}

	owners := map[string]*time.Location{}
	changed := 0
	for _, trip := range trips {
		start, end := trip.GetDateTime("startDate").Time(), trip.GetDateTime("endDate").Time()
		if (start.IsZero() || IsStart(start)) && (end.IsZero() || IsEnd(end)) {
			continue
		}

		ownerId := trip.GetString("ownerId")
		zone, ok := owners[ownerId]
		if !ok {
			owner, _ := app.FindRecordById("users", ownerId)
			zone = OwnerZone(owner)
			owners[ownerId] = zone
		}

		newStart, newEnd := Normalize(start, end, zone)
		params := dbx.Params{}
		if !newStart.IsZero() {
			params["startDate"] = newStart.Format("2006-01-02 15:04:05.000Z")
		}
		if !newEnd.IsZero() {
			params["endDate"] = newEnd.Format("2006-01-02 15:04:05.000Z")
		}
		if _, err := app.DB().Update("trips", params, dbx.HashExp{"id": trip.Id}).Execute(); err != nil {
			return changed, err
		}
		changed++
	}
	return changed, nil
}
