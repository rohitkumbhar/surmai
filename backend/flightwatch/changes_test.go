package flightwatch

import (
	"backend/flights"
	"backend/notices"
	"testing"
	"time"
)

var newYork = mustLoad("America/New_York")

func mustLoad(name string) *time.Location {
	zone, err := time.LoadLocation(name)
	if err != nil {
		panic(err)
	}
	return zone
}

// Leaves New York at 13:20, 18:20 UTC, and lands in London at 01:20 the next day.
func booked() Booking {
	return Booking{
		Leg: flights.Leg{FlightNumber: "BA178", Departure: time.Date(2027, 1, 10, 13, 20, 0, 0, time.UTC),
			Origin: "JFK", Destination: "LHR"},
		Arrival:         time.Date(2027, 1, 11, 1, 20, 0, 0, time.UTC),
		OriginZone:      newYork,
		DestinationZone: mustLoad("Europe/London"),
	}
}

var leaves = time.Date(2027, 1, 10, 18, 20, 0, 0, time.UTC)

func waiting(gate, terminal string, delay int) *flights.FlightStatus {
	scheduled, estimated := leaves, leaves.Add(time.Duration(delay)*time.Minute)
	status := &flights.FlightStatus{Status: flights.StatusScheduled, DepartureGate: gate, DepartureTerminal: terminal,
		DepartureDelayMinutes: delay, ScheduledDeparture: &scheduled, EstimatedDeparture: &estimated}
	if delay >= 15 {
		status.Status = flights.StatusDelayed
	}
	return status
}

func in(state string, status *flights.FlightStatus) *flights.FlightStatus {
	status.Status = state
	return status
}

func TestWhatIsNews(t *testing.T) {
	landed := func(claim string) *flights.FlightStatus {
		at := leaves.Add(7 * time.Hour)
		return &flights.FlightStatus{Status: flights.StatusLanded, ActualArrival: &at, BaggageClaim: claim, ArrivalTerminal: "5"}
	}
	hours := func(before float64) time.Time { return leaves.Add(-time.Duration(before * float64(time.Hour))) }

	for name, step := range map[string]struct {
		known  told
		status *flights.FlightStatus
		now    time.Time
		want   string
		after  told
	}{
		"nothing yet": {told{}, waiting("", "", 0), hours(3), "", told{}},
		// A gate given a day ahead often changes, and nobody is on their way
		"a gate long before":  {told{}, waiting("B1", "4", 0), hours(20), "", told{Terminal: "4"}},
		"the gate":            {told{Terminal: "4"}, waiting("B1", "4", 0), hours(3.9), notices.FlightGate, told{Gate: "B1", Terminal: "4"}},
		"the same gate":       {told{Gate: "B1"}, waiting("b1 ", "", 0), hours(3), "", told{Gate: "B1"}},
		"another gate":        {told{Gate: "B1"}, waiting("C2", "", 0), hours(3), notices.FlightGateChanged, told{Gate: "C2"}},
		"no gate for a while": {told{Gate: "B1"}, waiting("", "", 0), hours(3), "", told{Gate: "B1"}},
		"another terminal":    {told{Terminal: "4"}, waiting("", "7", 0), hours(20), notices.FlightTerminalChanged, told{Terminal: "7"}},

		"a small delay":           {told{}, waiting("", "", 14), hours(20), "", told{}},
		"a delay":                 {told{}, waiting("B1", "4", 15), hours(20), notices.FlightDelayed, told{Gate: "B1", Terminal: "4", DelayMinutes: 15}},
		"a bit later still":       {told{DelayMinutes: 15}, waiting("", "", 29), hours(3), "", told{DelayMinutes: 15}},
		"a longer delay":          {told{DelayMinutes: 15}, waiting("", "", 30), hours(3), notices.FlightDelayed, told{DelayMinutes: 30}},
		"a bit earlier":           {told{DelayMinutes: 40}, waiting("", "", 31), hours(3), "", told{DelayMinutes: 40}},
		"a shorter delay":         {told{DelayMinutes: 40}, waiting("", "", 30), hours(3), notices.FlightDelayed, told{DelayMinutes: 30}},
		"no real change":          {told{DelayMinutes: 15}, waiting("", "", 14), hours(3), "", told{DelayMinutes: 15}},
		"back on time":            {told{DelayMinutes: 40}, waiting("", "", 2), hours(3), notices.FlightOnTime, told{DelayMinutes: 2}},
		"late and another gate":   {told{Gate: "B1"}, waiting("C2", "", 50), hours(3), notices.FlightDelayed, told{Gate: "C2", DelayMinutes: 50}},
		"cancelled":               {told{Gate: "B1"}, in(flights.StatusCancelled, waiting("B1", "", 0)), hours(3), notices.FlightCancelled, told{Gate: "B1", Cancelled: true}},
		"still cancelled":         {told{Cancelled: true}, in(flights.StatusCancelled, waiting("B1", "", 0)), hours(3), "", told{Cancelled: true}},
		"flying after all":        {told{Cancelled: true}, waiting("B1", "", 60), hours(3), notices.FlightReinstated, told{Gate: "B1", DelayMinutes: 60}},
		"a gate once it has left": {told{}, in(flights.StatusDeparted, waiting("B1", "", 60)), hours(-1), "", told{}},
		"diverted":                {told{}, in(flights.StatusDiverted, waiting("", "", 0)), hours(-3), notices.FlightDiverted, told{Diverted: true}},
		"landed":                  {told{}, landed(""), hours(-7.1), "", told{}},
		"the bags":                {told{}, landed("6"), hours(-7.1), notices.FlightBaggage, told{BaggageClaim: "6"}},
		"another belt":            {told{BaggageClaim: "6"}, landed("8"), hours(-7.1), notices.FlightBaggage, told{BaggageClaim: "8"}},
		"the bags too late":       {told{}, landed("6"), hours(-9), "", told{}},
	} {
		t.Run(name, func(t *testing.T) {
			got, after := news(step.known, booked(), step.status, step.now)
			if got != step.want || after != step.after {
				t.Errorf("got %q and %+v, want %q and %+v", got, after, step.want, step.after)
			}
		})
	}
}

func TestTheWordsSayWhereTheFlightStands(t *testing.T) {
	landed := &flights.FlightStatus{Status: flights.StatusLanded, BaggageClaim: "6", ArrivalTerminal: "5"}
	for _, each := range []struct {
		kind, subject, text string
		status              *flights.FlightStatus
	}{
		{notices.FlightDelayed, "BA178 JFK → LHR is delayed", "Leaves 14:05 instead of 13:20 · Gate B1 · Terminal 4", waiting("B1", "4", 45)},
		{notices.FlightOnTime, "BA178 JFK → LHR is back on time", "Leaves 13:22", waiting("", "", 2)},
		{notices.FlightGate, "BA178 JFK → LHR: gate B1", "Leaves 13:20 · Terminal 4", waiting("B1", "4", 0)},
		{notices.FlightGateChanged, "BA178 JFK → LHR: gate changed to B1", "Leaves 13:50 instead of 13:20", waiting("B1", "", 30)},
		{notices.FlightTerminalChanged, "BA178 JFK → LHR: now from terminal 4", "Leaves 13:20 · Gate B1", waiting("B1", "4", 0)},
		{notices.FlightReinstated, "BA178 JFK → LHR is flying after all", "Leaves 13:20", waiting("", "", 0)},
		{notices.FlightCancelled, "BA178 JFK → LHR is cancelled", "Ask the airline about another flight.", waiting("B1", "", 0)},
		{notices.FlightDiverted, "BA178 JFK → LHR is diverted", "It is not landing where it was booked to. Ask the airline how to go on.", waiting("", "", 0)},
		{notices.FlightBaggage, "BA178 JFK → LHR: bags at 6", "Terminal 5", landed},
	} {
		if got := noticeOf(each.kind, booked(), each.status); got.Subject != each.subject || got.Text != each.text {
			t.Errorf("%s: %q, %q", each.kind, got.Subject, got.Text)
		}
	}

	// Without the time zone at the origin, the time of the provider cannot be
	// put on the clock there, but the delay can be added to the booked time
	nowhere := booked()
	nowhere.OriginZone, nowhere.Leg.Origin = nil, ""
	if got := noticeOf(notices.FlightDelayed, nowhere, waiting("", "", 45)); got.Subject != "BA178 is delayed" ||
		got.Text != "Leaves 14:05 instead of 13:20" {
		t.Errorf("without a time zone: %q, %q", got.Subject, got.Text)
	}
}

func TestWhenToLookAgain(t *testing.T) {
	arrives := leaves.Add(7 * time.Hour)
	flying := in(flights.StatusDeparted, waiting("", "", 0))
	flying.EstimatedArrival = &arrives
	landed := &flights.FlightStatus{Status: flights.StatusLanded, ActualArrival: &arrives}
	withBags := &flights.FlightStatus{Status: flights.StatusLanded, ActualArrival: &arrives, BaggageClaim: "6"}
	cancelled := in(flights.StatusCancelled, waiting("", "", 0))

	const over = -1
	for name, step := range map[string]struct {
		status   *flights.FlightStatus
		failures int
		now      time.Time
		want     time.Duration // from now
	}{
		"the day before":              {waiting("", "", 0), 0, leaves.Add(-20 * time.Hour), time.Hour},
		"nearly time to go":           {waiting("", "", 0), 0, leaves.Add(-4*time.Hour - 30*time.Minute), 30 * time.Minute},
		"the last hours":              {waiting("", "", 0), 0, leaves.Add(-2 * time.Hour), 10 * time.Minute},
		"very late":                   {waiting("", "", 600), 0, leaves, time.Hour},
		"until tomorrow":              {waiting("", "", 30*60), 0, leaves, 6 * time.Hour},
		"due to have left":            {waiting("", "", 0), 0, leaves.Add(20 * time.Minute), 10 * time.Minute},
		"nobody says it left":         {waiting("", "", 0), 0, leaves.Add(2 * time.Hour), time.Hour},
		"nobody ever says it left":    {waiting("", "", 0), 0, leaves.Add(7 * time.Hour), over},
		"a failure":                   {nil, 1, leaves.Add(-2 * time.Hour), 20 * time.Minute},
		"a wrong number":              {nil, 9, leaves.Add(-2 * time.Hour), time.Hour},
		"in the air":                  {flying, 0, leaves.Add(time.Hour), 6*time.Hour - 15*time.Minute},
		"about to land":               {flying, 0, arrives.Add(-5 * time.Minute), 15 * time.Minute},
		"nobody says it landed":       {flying, 0, arrives.Add(4 * time.Hour), over},
		"waiting for bags":            {landed, 0, arrives.Add(10 * time.Minute), 15 * time.Minute},
		"bags that never get a place": {landed, 0, arrives.Add(time.Hour), over},
		"bags found":                  {withBags, 0, arrives.Add(10 * time.Minute), over},
		"cancelled":                   {cancelled, 0, leaves.Add(-5 * time.Hour), 2 * time.Hour},
		"cancelled for good":          {cancelled, 0, leaves.Add(-time.Hour), over},
		"diverted":                    {in(flights.StatusDiverted, waiting("", "", 0)), 0, leaves.Add(time.Hour), over},
	} {
		t.Run(name, func(t *testing.T) {
			next := again(booked(), step.status, step.failures, step.now)
			if step.want == over {
				if !next.IsZero() {
					t.Errorf("again in %v, want never", next.Sub(step.now))
				}
			} else if got := next.Sub(step.now); got != step.want {
				t.Errorf("again in %v, want %v", got, step.want)
			}
		})
	}
}
