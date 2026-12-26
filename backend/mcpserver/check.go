package mcpserver

import (
	"backend/localtime"
	"backend/tripdates"
	"context"
	"fmt"
	"slices"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// ---- check_trip
//
// The checks follow the web app's home page (tripTodos in src/lib/agenda.ts),
// with two of their own: bookings at the same time, and bookings outside the
// trip's days. Passports are left out, since the tools share nothing of a
// traveller profile but its name.

const (
	// how long before it is due a to-do is reported, as on the home page
	dueSoonDays = 14
	// Something that lasts a day or longer, such as a cruise or a city pass,
	// is meant to have other things during it
	longestSingleEvent = 24 * time.Hour
	// people who set off later than this after midnight slept somewhere first
	smallHours = 4 * time.Hour
	// so that a trip with hundreds of bookings at one time, such as after a
	// bad import, does not produce an enormous answer
	maxOverlaps = 50
)

// notChecked is said in every answer, so that no findings is not taken for
// more than it is.
var notChecked = []string{"passports", "visas", "opening hours", "whether the bookings themselves are correct"}

type CheckTripOutput struct {
	TripId     string    `json:"tripId"`
	TripName   string    `json:"tripName"`
	Status     string    `json:"status" jsonschema:"upcoming, ongoing or past, relative to today. Only what is still ahead is checked"`
	Findings   []Finding `json:"findings" jsonschema:"empty when nothing was found"`
	NotChecked []string  `json:"notChecked" jsonschema:"what this tool does not look at"`
}

// Finding is something about a trip worth sorting out.
type Finding struct {
	Kind     string   `json:"kind" jsonschema:"nights_without_lodging, no_transportation, flight_without_confirmation, overlap, outside_trip_dates, todo_overdue or todo_due_soon"`
	Message  string   `json:"message"`
	From     string   `json:"from,omitempty" jsonschema:"the day, or the first of the days or nights, it is about"`
	To       string   `json:"to,omitempty" jsonschema:"the last of the days or nights, when there are several"`
	EntryIds []string `json:"entryIds,omitempty" jsonschema:"the ids of the bookings or list entries it is about"`
}

func checkTrip(_ context.Context, c *caller, in TripInput) (CheckTripOutput, error) {
	trip, err := c.trip(in.TripId)
	if err != nil {
		return CheckTripOutput{}, err
	}
	contents, err := c.contents(trip)
	if err != nil {
		return CheckTripOutput{}, err
	}
	items, err := c.tripContents("trip_list_items", trip, "due")
	if err != nil {
		return CheckTripOutput{}, err
	}

	now := time.Now()
	summary := c.summarize(trip, zone(c.user), now)
	out := CheckTripOutput{TripId: trip.Id, TripName: summary.Name, Status: summary.Status, Findings: []Finding{}, NotChecked: notChecked}
	if summary.Status == "past" {
		return out, nil
	}

	local := now.In(zone(c.user))
	check := tripCheck{contents: contents, items: items, today: time.Date(local.Year(), local.Month(), local.Day(), 0, 0, 0, 0, time.UTC)}
	if first, last, ok := tripdates.Days(trip, zone(c.user)); ok {
		check.first, check.last = tripdates.Day(first), tripdates.Day(last)
	}
	for _, find := range []func() []Finding{check.nights, check.transportation, check.overlaps, check.outside, check.todos} {
		out.Findings = append(out.Findings, find()...)
	}
	return out, nil
}

// tripCheck holds what the checks look at. Its days are midnight in UTC, like
// the days of stored local times.
type tripCheck struct {
	contents           *tripContents
	items              []*core.Record
	today, first, last time.Time
}

func dayOf(r *core.Record, field string) time.Time {
	stored := r.GetDateTime(field)
	if stored.IsZero() {
		return time.Time{}
	}
	return localtime.Wall(stored.Time()).Truncate(24 * time.Hour)
}

// isJourney tells a trip from A to B from a car that is rented or parked,
// which lasts for days while other things happen.
func isJourney(r *core.Record) bool {
	return !slices.Contains([]string{"rental_car", "car_rental", "parking"}, r.GetString("type"))
}

// onBoard tells whether the night starting on a day is spent travelling, such
// as on a red-eye, a sleeper train or a ferry, and needs no bed. The home page
// has the same rule (nightOnBoard in src/lib/agenda.ts).
func onBoard(r *core.Record, night time.Time) bool {
	departs, arrives := r.GetDateTime("departureTime"), r.GetDateTime("arrivalTime")
	if !isJourney(r) || departs.IsZero() || arrives.IsZero() {
		return false
	}
	departure, arrival := localtime.Wall(departs.Time()), localtime.Wall(arrives.Time())
	midnight := night.AddDate(0, 0, 1)
	if departure.Before(midnight) {
		// nobody sleeps in a car or on a bike for days: a longer drive has stops
		firstNightOnly := slices.Contains([]string{"car", "bike"}, r.GetString("type"))
		return !arrival.Before(midnight) && (!firstNightOnly || !departure.Before(night))
	}
	// leaving after midnight also takes up the night, unless it is only a short hop
	smallHoursEnd := midnight.Add(smallHours)
	return departure.Before(smallHoursEnd) && arrival.After(smallHoursEnd)
}

func (t *tripCheck) nights() []Finding {
	if t.first.IsZero() || t.last.IsZero() {
		return nil
	}
	covered := func(night time.Time) bool {
		for _, r := range t.contents.lodgings {
			checkIn, checkOut := dayOf(r, "startDate"), dayOf(r, "endDate")
			if !checkIn.IsZero() && !night.Before(checkIn) && night.Before(checkOut) {
				return true
			}
		}
		if slices.ContainsFunc(t.contents.transportations, func(r *core.Record) bool { return onBoard(r, night) }) {
			return true
		}
		return false
	}

	found := []Finding{}
	var from, to time.Time
	nights := 0
	closeGap := func() {
		switch {
		case nights == 1:
			found = append(found, Finding{
				Kind: "nights_without_lodging", From: dayString(from), To: dayString(to),
				Message: fmt.Sprintf("There is no lodging for the night of %s.", dayString(from)),
			})
		case nights > 1:
			found = append(found, Finding{
				Kind: "nights_without_lodging", From: dayString(from), To: dayString(to),
				Message: fmt.Sprintf("There is no lodging for the %d nights from %s to %s.", nights, dayString(from), dayString(to)),
			})
		}
		nights = 0
	}
	night := t.first
	for i := 0; night.Before(t.last) && i < maxItineraryDays; i++ {
		if night.Before(t.today) || covered(night) {
			closeGap()
		} else {
			if nights == 0 {
				from = night
			}
			to = night
			nights++
		}
		night = night.AddDate(0, 0, 1)
	}
	closeGap()
	return found
}

func (t *tripCheck) transportation() []Finding {
	if len(t.contents.transportations) == 0 {
		if t.first.After(t.today) {
			return []Finding{{Kind: "no_transportation", Message: "The trip has no transportation."}}
		}
		return nil
	}
	found := []Finding{}
	for _, r := range t.contents.transportations {
		if r.GetString("type") != "flight" || dayOf(r, "departureTime").Before(t.today) {
			continue
		}
		if _, ok := details(r)["reservation"]; !ok {
			found = append(found, Finding{
				Kind: "flight_without_confirmation", From: localDate(r.GetDateTime("departureTime")), EntryIds: []string{r.Id},
				Message: fmt.Sprintf("%s has no confirmation code.", journeyTitle(r)),
			})
		}
	}
	return found
}

// event is a booking with a time, to compare with the others.
type event struct {
	record     *core.Record
	title      string
	journey    bool
	start, end time.Time // local times, as they are stored
	// the same as moments, when the time zones are known
	startAt, endAt time.Time
	known          bool
}

func newEvent(r *core.Record, title string, journey bool, start, end time.Time, startZone, endZone string) event {
	if end.IsZero() {
		end = start
	}
	e := event{record: r, title: title, journey: journey, start: start, end: end}
	startAt, startKnown := localtime.Instant(start, startZone)
	endAt, endKnown := localtime.Instant(end, endZone)
	e.startAt, e.endAt, e.known = startAt, endAt, startKnown && endKnown
	return e
}

func (e event) length() time.Duration {
	if e.known {
		return e.endAt.Sub(e.startAt)
	}
	return e.end.Sub(e.start)
}

func (e event) overlaps(other event) bool {
	if e.known && other.known {
		return e.startAt.Before(other.endAt) && other.startAt.Before(e.endAt)
	}
	// The two ends of a journey can be in different time zones, so without
	// them its local times say too little
	if e.journey || other.journey {
		return false
	}
	return e.start.Before(other.end) && other.start.Before(e.end)
}

// sharesTraveller reports whether someone could be on both bookings. One that
// names nobody is for everyone.
func sharesTraveller(a, b *core.Record) bool {
	first, second := a.GetStringSlice("travellers"), b.GetStringSlice("travellers")
	if len(first) == 0 || len(second) == 0 {
		return true
	}
	return slices.ContainsFunc(first, func(id string) bool { return slices.Contains(second, id) })
}

func (t *tripCheck) overlaps() []Finding {
	found := []Finding{}
	add := func(a, b *core.Record, aTitle, bTitle string, from, to time.Time, how string) {
		if len(found) < maxOverlaps {
			found = append(found, Finding{
				Kind: "overlap", From: dayString(from), To: dayString(to), EntryIds: []string{a.Id, b.Id},
				Message: fmt.Sprintf("%s and %s %s.", aTitle, bTitle, how),
			})
		}
	}

	stays := t.contents.lodgings
	for i, a := range stays {
		for _, b := range stays[i+1:] {
			from, to := later(dayOf(a, "startDate"), dayOf(b, "startDate")), earlier(dayOf(a, "endDate"), dayOf(b, "endDate"))
			// the nights from the later check-in to the earlier check-out
			if dayOf(a, "startDate").IsZero() || dayOf(b, "startDate").IsZero() || !from.Before(to) || to.Before(t.today) || !sharesTraveller(a, b) {
				continue
			}
			add(a, b, a.GetString("name"), b.GetString("name"), from, to.AddDate(0, 0, -1), "are booked for the same night")
		}
	}

	events := []event{}
	for _, r := range t.contents.transportations {
		if departure, arrival := r.GetDateTime("departureTime"), r.GetDateTime("arrivalTime"); isJourney(r) && !departure.IsZero() && !arrival.IsZero() {
			events = append(events, newEvent(r, journeyTitle(r), true, departure.Time(), arrival.Time(),
				r.GetString("departureTimezone"), r.GetString("arrivalTimezone")))
		}
	}
	for _, r := range t.contents.activities {
		// A place added from the explorer has the trip's first day until someone plans it
		if draft, _ := details(r)["isDraft"].(bool); !draft && !r.GetDateTime("startDate").IsZero() {
			events = append(events, newEvent(r, r.GetString("name"), false, r.GetDateTime("startDate").Time(), r.GetDateTime("endDate").Time(),
				r.GetString("timezone"), r.GetString("timezone")))
		}
	}
	events = slices.DeleteFunc(events, func(e event) bool {
		return e.length() < 0 || e.length() >= longestSingleEvent || e.end.Before(t.today)
	})
	for i, a := range events {
		for _, b := range events[i+1:] {
			if a.overlaps(b) && sharesTraveller(a.record, b.record) {
				day := later(a.start, b.start)
				add(a.record, b.record, a.title, b.title, day, time.Time{}, "are at the same time")
			}
		}
	}
	return found
}

func (t *tripCheck) outside() []Finding {
	if t.first.IsZero() || t.last.IsZero() {
		return nil
	}
	found := []Finding{}
	add := func(r *core.Record, title, field string) {
		day := dayOf(r, field)
		if day.IsZero() || day.Before(t.today) || (!day.Before(t.first) && !day.After(t.last)) {
			return
		}
		found = append(found, Finding{
			Kind: "outside_trip_dates", From: dayString(day), EntryIds: []string{r.Id},
			Message: fmt.Sprintf("%s starts on %s, but the trip is from %s to %s.", title, dayString(day), dayString(t.first), dayString(t.last)),
		})
	}
	for _, r := range t.contents.transportations {
		add(r, journeyTitle(r), "departureTime")
	}
	for _, r := range t.contents.lodgings {
		add(r, r.GetString("name"), "startDate")
	}
	for _, r := range t.contents.activities {
		add(r, r.GetString("name"), "startDate")
	}
	return found
}

func (t *tripCheck) todos() []Finding {
	found := []Finding{}
	for _, r := range t.items {
		due := dayOf(r, "due")
		if r.GetString("kind") != "todo" || r.GetBool("done") || due.IsZero() || due.After(t.today.AddDate(0, 0, dueSoonDays)) {
			continue
		}
		finding := Finding{Kind: "todo_due_soon", From: dayString(due), EntryIds: []string{r.Id}, Message: fmt.Sprintf("%s is due on %s.", r.GetString("name"), dayString(due))}
		if due.Before(t.today) {
			finding.Kind, finding.Message = "todo_overdue", fmt.Sprintf("%s was due on %s.", r.GetString("name"), dayString(due))
		}
		found = append(found, finding)
	}
	return found
}

func journeyTitle(r *core.Record) string {
	return fmt.Sprintf("%s from %s to %s", capitalize(r.GetString("type")), r.GetString("origin"), r.GetString("destination"))
}

func later(a, b time.Time) time.Time {
	if a.After(b) {
		return a
	}
	return b
}

func earlier(a, b time.Time) time.Time {
	if a.Before(b) {
		return a
	}
	return b
}
