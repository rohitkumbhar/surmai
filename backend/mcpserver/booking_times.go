package mcpserver

import (
	"backend/tripdates"
	"errors"
	"fmt"
	"regexp"
	"strconv"
	"strings"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// The times of a booking. The assistant gives one as a day and a time in one
// text, and a form has a field for each, with the time as people write it.

const (
	dayInWords = "January 2, 2006"
	timeHint   = "Such as 6:30 pm or 18:30. Leave it empty if you do not know it"
)

// moment is one of the times of a booking, as far as it is known.
type moment struct {
	field string // what its fields are named after, such as departure
	title string // Leaves
	asks  string // does it leave
	means string // it leaves

	day, clock string    // as they were given
	current    time.Time // of the booking that is changed
	suggested  string    // a usual time, for the form to fill in
	// an optional one can be left out, and is on the day of another
	optional bool
	otherDay string
	answered bool // the user saw the form
}

// give takes a time as an assistant gives it: a day, a time or both.
func (m moment) give(value string) *moment {
	value = strings.TrimSpace(value)
	if _, isClock := readClock(value); isClock {
		m.clock = value
		return &m
	}
	m.day = value
	if day, clock, both := strings.Cut(value, " "); both {
		m.day, m.clock = day, strings.TrimSpace(clock)
	} else if len(value) > len(dateLayout) && strings.EqualFold(value[len(dateLayout):len(dateLayout)+1], "T") {
		m.day, m.clock = value[:len(dateLayout)], value[len(dateLayout)+1:]
	}
	return &m
}

// answer takes over what the user filled in. Without the day in the form, it
// stays what it was.
func (m *moment) answer(content formContent) {
	m.answered = true
	m.clock = content.text(m.field + "Time")
	if _, shown := content[m.field+"Day"]; shown || !m.optional {
		m.day = content.text(m.field + "Day")
	}
}

func (m *moment) dayText() string {
	if m.day == "" && !m.current.IsZero() {
		return m.current.Format(dateLayout)
	}
	return firstOf(m.day, m.otherDay)
}

func (m *moment) clockText() string {
	if m.clock == "" && !m.current.IsZero() {
		return m.current.Format(clock24)
	}
	return m.clock
}

// onDay gives the day, when it is known.
func (m *moment) onDay() (time.Time, bool) {
	day, err := time.Parse(dateLayout, m.dayText())
	return day, err == nil
}

// exactly gives the day and the time, when both are known.
func (m *moment) exactly() (time.Time, bool) {
	day, dayKnown := m.onDay()
	clock, clockKnown := readClock(m.clockText())
	return day.Add(time.Duration(clock.Hour())*time.Hour + time.Duration(clock.Minute())*time.Minute), dayKnown && clockKnown
}

const (
	clock24 = "15:04"
	clock12 = "3:04 pm"
)

// clockLayout is how the user likes to read times.
func (c *caller) clockLayout() string {
	if c.user.GetString("timeFormat") == "12" {
		return clock12
	}
	return clock24
}

// fields are the day and the time in a form.
func (m *moment) fields(layout string) []formField {
	day := formField{name: m.field + "Day", title: m.title + " on", format: "date", required: !m.optional}
	if known, ok := m.onDay(); ok {
		day.value = known.Format(dateLayout)
	}
	clock := formField{name: m.field + "Time", title: m.title + " at", description: timeHint, value: firstOf(m.clockText(), m.suggested)}
	if known, ok := readClock(clock.value); ok {
		clock.value = known.Format(layout)
	}
	if m.optional && (m.day == "" || m.day == m.otherDay) {
		return []formField{clock}
	}
	return []formField{day, clock}
}

var clockText = regexp.MustCompile(`^(\d{1,2})[:.h]?(\d{2})?(?::\d{2}(?:\.\d+)?)?\s*(?:([ap])\.?\s?m?\.?)?$`)

// readClock reads a time of the day as people write it: 6:30 pm, 6pm, 18:30
// or 1830. A lone 6 can be either half of the day, so that is not one.
func readClock(text string) (time.Time, bool) {
	parts := clockText.FindStringSubmatch(strings.ToLower(strings.TrimSpace(text)))
	if parts == nil || parts[2] == "" && parts[3] == "" {
		return time.Time{}, false
	}
	hour, _ := strconv.Atoi(parts[1])
	minute, _ := strconv.Atoi(parts[2])
	if parts[3] != "" {
		if hour < 1 || hour > 12 {
			return time.Time{}, false
		}
		hour %= 12
		if parts[3] == "p" {
			hour += 12
		}
	}
	if hour > 23 || minute > 59 {
		return time.Time{}, false
	}
	return time.Date(0, 1, 1, hour, minute, 0, 0, time.UTC), true
}

// bookingTimes reads the times of a booking and keeps them to the trip's days,
// as the web app's forms do. That also catches a wrong year.
type bookingTimes struct {
	first, last time.Time
	questions   *[]string
	unknown     []string // the times that the user left empty
}

func (c *caller) bookingTimes(trip *core.Record, questions *[]string) *bookingTimes {
	first, last, _ := tripdates.Days(trip, zone(c.user))
	return &bookingTimes{first: first, last: last, questions: questions}
}

// read gives a time, or adds a question about it and gives none.
func (t *bookingTimes) read(m *moment) time.Time {
	ask := func(format string, args ...any) time.Time {
		*t.questions = append(*t.questions, fmt.Sprintf(format, args...))
		return time.Time{}
	}
	dayText, clockText := m.dayText(), m.clockText()
	if m.optional && clockText == "" && (m.answered || m.day == "" || m.day == m.otherDay) {
		return time.Time{}
	}
	day, dayKnown := m.onDay()
	at, atKnown := m.exactly()
	switch {
	case clockText == "" && m.answered:
		t.unknown = append(t.unknown, m.means)
		return time.Time{}
	case dayText == "" && clockText == "":
		return ask("What day and time %s?", m.asks)
	case dayText == "":
		return ask("What day %s?", m.asks)
	case !dayKnown:
		return ask("Surmai could not read the day %q. What day %s?", dayText, m.asks)
	case clockText == "":
		return ask("What time %s on %s?", m.asks, day.Format(dayInWords))
	case !atKnown:
		return ask("Surmai could not read the time %q. What time %s? Try one like 6:30 pm.", clockText, m.asks)
	}

	if at.Equal(m.current) {
		return at // the user has seen it, wherever it is
	}
	if !t.first.IsZero() && at.Before(tripdates.Day(t.first)) || !t.last.IsZero() && !at.Before(tripdates.Day(t.last).AddDate(0, 0, 1)) {
		return ask("%s is not within the trip, which is from %s to %s. Is the day right? The trip's dates can be changed in Surmai.",
			day.Format(dayInWords), t.first.Format(dayInWords), t.last.Format(dayInWords))
	}
	return at
}

// missing is the error for a time the user does not know, or nil. A booking
// cannot be saved without its times, and one that is made up would look real.
func (t *bookingTimes) missing(outcome string) error {
	if len(t.unknown) == 0 {
		return nil
	}
	return errors.New(outcome + ": the user does not know when " + strings.Join(t.unknown, " and when ") + ", and Surmai cannot save it without. " +
		"Do not make up a time. Offer to write what is known in the trip's notes with add_trip_note, and add it once they know the time")
}

// askForTimes is for an assistant that asks for a time itself.
const askForTimes = "If the user does not know a time, do not make one up: offer to write what is known in the trip's notes with add_trip_note instead."

// inWords gives a length of time as people say it.
func inWords(length time.Duration) string {
	count := func(n int, unit string) string {
		if n == 1 {
			return "1 " + unit
		}
		return fmt.Sprintf("%d %ss", n, unit)
	}
	hours, minutes := int(length.Hours()), int(length.Minutes())%60
	switch {
	case hours == 0:
		return count(minutes, "minute")
	case minutes == 0:
		return count(hours, "hour")
	}
	return count(hours, "hour") + " and " + count(minutes, "minute")
}
