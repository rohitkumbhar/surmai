package flightwatch_test

import (
	"backend/flightwatch"
	"backend/settings"
	"backend/testutil"
	"crypto/ecdh"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tests"
)

func TestMain(m *testing.M) {
	flightwatch.SetBetween(0)
	testutil.Main(m)
}

// A day at the airport, with a FlightAware and a push service of its own. The
// flight leaves New York at 13:20 local time and lands in London at 01:20.
type day struct {
	t      testing.TB
	app    *tests.TestApp
	now    time.Time
	leaves time.Time

	lock    sync.Mutex
	flight  map[string]any
	fails   bool
	lookups atomic.Int32
	pushes  atomic.Int32

	provider, service *httptest.Server
}

func newDay(t testing.TB, limit int) *day {
	t.Helper()
	// Days from now, as the records' own dates are the real ones
	date := time.Now().UTC().AddDate(0, 0, 2)
	zone, _ := time.LoadLocation("America/New_York")
	leaves := time.Date(date.Year(), date.Month(), date.Day(), 13, 20, 0, 0, zone).UTC()
	d := &day{t: t, app: testutil.NewApp(t), leaves: leaves, now: leaves.Add(-30 * time.Hour)}
	d.flight = map[string]any{
		"scheduled_out": leaves.Format(time.RFC3339), "estimated_out": leaves.Format(time.RFC3339),
		"scheduled_in": leaves.Add(7 * time.Hour).Format(time.RFC3339),
		"origin":       map[string]any{"code_iata": "JFK", "timezone": "America/New_York"},
		"destination":  map[string]any{"code_iata": "LHR", "timezone": "Europe/London"},
	}
	d.provider = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		d.lookups.Add(1)
		d.lock.Lock()
		defer d.lock.Unlock()
		if d.fails {
			w.WriteHeader(http.StatusBadGateway)
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"flights": []any{d.flight}})
	}))
	t.Cleanup(d.provider.Close)
	d.service = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.Copy(io.Discard, r.Body)
		if r.Header.Get("Urgency") != "high" || len(r.Header.Get("Topic")) != 32 {
			t.Errorf("headers = %v", r.Header)
		}
		d.pushes.Add(1)
		w.WriteHeader(http.StatusCreated)
	}))
	t.Cleanup(d.service.Close)
	testutil.SetSetting(t, d.app, "push_notifications", map[string]any{"enabled": true, "extraServices": []string{d.service.URL}})
	d.follow(true, limit)
	return d
}

func (d *day) follow(on bool, limit int) {
	testutil.SetSetting(d.t, d.app, "flight_info_provider", map[string]any{"enabled": true, "provider": "flightaware",
		"apiKey": "k", "baseUrl": d.provider.URL, "alerts": on, "monthlyLookups": limit})
}

// set changes what FlightAware says from now on.
func (d *day) set(values map[string]any) {
	d.lock.Lock()
	defer d.lock.Unlock()
	for name, value := range values {
		if at, ok := value.(time.Time); ok {
			value = at.Format(time.RFC3339)
		}
		d.flight[name] = value
	}
}

// until lets time go by, with the job running every 5 minutes, up to this long
// before the flight should leave.
func (d *day) until(before time.Duration) {
	for end := d.leaves.Add(-before); d.now.Before(end); {
		d.now = d.now.Add(flightwatch.Every)
		flightwatch.Run(d.app, func() time.Time { return d.now })
	}
}

func (d *day) phone(user *core.Record, muted ...string) {
	d.t.Helper()
	private, err := ecdh.P256().GenerateKey(rand.Reader)
	if err != nil {
		d.t.Fatal(err)
	}
	secret := make([]byte, 16)
	_, _ = rand.Read(secret)
	encode := base64.RawURLEncoding.EncodeToString
	testutil.CreateRecord(d.t, d.app, "push_devices", map[string]any{
		"user": user.Id, "endpoint": d.service.URL + "/" + user.Id, "muted": append([]string{}, muted...),
		"p256dh": encode(private.PublicKey().Bytes()), "auth": encode(secret),
	})
}

func (d *day) book(trip *core.Record, number string, travellers ...string) *core.Record {
	d.t.Helper()
	zone, _ := time.LoadLocation("America/New_York")
	local := d.leaves.In(zone).Format("2006-01-02 15:04")
	metadata, _ := json.Marshal(map[string]any{"flightNumber": number,
		"origin": map[string]any{"iataCode": "JFK"}, "destination": map[string]any{"iataCode": "LHR"}})
	return testutil.CreateRecord(d.t, d.app, "transportations", map[string]any{
		"trip": trip.Id, "type": "flight", "origin": "JFK", "destination": "LHR", "travellers": travellers,
		"departureTime": local + ":00.000Z", "arrivalTime": d.leaves.Add(7*time.Hour).Format("2006-01-02 15:04") + ":00.000Z",
		"departureTimezone": "America/New_York", "arrivalTimezone": "Europe/London", "metadata": string(metadata),
	})
}

// told lists the notifications of a user, the newest first.
func (d *day) told(user *core.Record) []string {
	d.t.Helper()
	records, err := d.app.FindRecordsByFilter("notifications", "userId = {:id}", "-@rowid", 0, 0, map[string]any{"id": user.Id})
	if err != nil {
		d.t.Fatal(err)
	}
	subjects := []string{}
	for _, record := range records {
		subjects = append(subjects, record.GetString("subject")+" | "+record.GetString("text"))
	}
	return subjects
}

func (d *day) expect(user *core.Record, want ...string) {
	d.t.Helper()
	if got := d.told(user); !slices.Equal(got, want) {
		d.t.Errorf("at %v before leaving: %q, want %q", d.leaves.Sub(d.now), got, want)
	}
}

// pushed waits for the messages on their way, which also outlast no test.
func (d *day) pushed(want int32) {
	d.t.Helper()
	for deadline := time.Now().Add(5 * time.Second); d.pushes.Load() < want && time.Now().Before(deadline); {
		time.Sleep(5 * time.Millisecond)
	}
	time.Sleep(50 * time.Millisecond)
	if got := d.pushes.Load(); got != want {
		d.t.Errorf("%d messages were sent to phones, want %d", got, want)
	}
}

func TestADayAtTheAirport(t *testing.T) {
	d := newDay(t, 0)
	ada := testutil.CreateUser(t, d.app, "ada@example.com")
	d.phone(ada)
	trip := testutil.CreateTrip(t, d.app, ada, nil)
	flight := d.book(trip, "FW100")

	d.until(25 * time.Hour)
	if got := d.lookups.Load(); got != 0 {
		t.Errorf("%d lookups more than a day ahead", got)
	}
	d.set(map[string]any{"gate_origin": "B1", "terminal_origin": "4"})
	d.until(5 * time.Hour)
	d.expect(ada) // the gate is not worth telling yet
	if got := d.lookups.Load(); got < 18 || got > 21 {
		t.Errorf("%d lookups on the day before, want one an hour", got)
	}

	d.until(3 * time.Hour)
	d.expect(ada, "FW100 JFK → LHR: gate B1 | Leaves 13:20 · Terminal 4")

	// Newer news takes the place of the old
	d.set(map[string]any{"gate_origin": "C2", "departure_delay": 45 * 60, "estimated_out": d.leaves.Add(45 * time.Minute)})
	d.until(2 * time.Hour)
	d.expect(ada, "FW100 JFK → LHR is delayed | Leaves 14:05 instead of 13:20 · Gate C2 · Terminal 4")
	record, _ := d.app.FindFirstRecordByData("notifications", "userId", ada.Id)
	if got := record.GetDateTime("expiry").Time(); !got.Equal(d.leaves.Add(105 * time.Minute)) {
		t.Errorf("it expires at %v", got)
	}
	if got := record.GetString("link"); got != "/trips/"+trip.Id {
		t.Errorf("it links to %s", got)
	}

	d.set(map[string]any{"departure_delay": 0, "estimated_out": d.leaves})
	d.until(time.Hour)
	d.expect(ada, "FW100 JFK → LHR is back on time | Leaves 13:20 · Gate C2 · Terminal 4")

	before := d.lookups.Load()
	d.set(map[string]any{"actual_out": d.leaves, "gate_origin": "C3"})
	d.until(-6 * time.Hour)
	if got := d.lookups.Load() - before; got > 10 {
		t.Errorf("%d lookups in the last hour and the air", got)
	}
	d.set(map[string]any{"actual_in": d.leaves.Add(7 * time.Hour), "baggage_claim": "6", "terminal_destination": "5"})
	d.until(-8 * time.Hour)
	d.expect(ada, "FW100 JFK → LHR: bags at 6 | Terminal 5")
	d.pushed(4)

	total := d.lookups.Load()
	t.Logf("%d lookups for one flight", total)
	d.until(-24 * time.Hour)
	if got := d.lookups.Load(); got != total {
		t.Errorf("%d more lookups after it was over", got-total)
	}
	if got := settings.FlightLookups(d.app, d.now); got > int(total) || got == 0 {
		t.Errorf("%d lookups were counted, want up to %d", got, total)
	}

	if err := d.app.Delete(flight); err != nil {
		t.Fatal(err)
	}
	if count, _ := d.app.CountRecords("flight_checks"); count != 0 {
		t.Error("the state of a deleted flight is still there")
	}
}

func TestWhoHearsAboutAFlight(t *testing.T) {
	d := newDay(t, 0)
	user := func(name string) *core.Record { return testutil.CreateUser(t, d.app, name+"@example.com") }
	ada, bea, cleo, dan, stranger := user("ada"), user("bea"), user("cleo"), user("dan"), user("stranger")
	profile := func(email string) string {
		return testutil.CreateRecord(t, d.app, "traveller_profiles", map[string]any{
			"email": email, "legalName": email, "ownerId": ada.Id}).Id
	}
	cleos, dans, kids, strangers := profile("cleo@example.com"), profile("dan@example.com"), profile("kid@example.com"), profile("stranger@example.com")
	trip := testutil.CreateTrip(t, d.app, ada, map[string]any{
		"collaborators": []string{bea.Id}, "travellers": []string{cleos, dans, kids}})
	for _, each := range []*core.Record{ada, bea, cleo, dan, stranger} {
		d.phone(each)
	}
	d.set(map[string]any{"cancelled": true})
	hears := func(want ...*core.Record) {
		t.Helper()
		for _, each := range []*core.Record{ada, bea, cleo, dan, stranger} {
			expected := 0
			if slices.ContainsFunc(want, func(other *core.Record) bool { return other.Id == each.Id }) {
				expected = 1
			}
			if got := d.told(each); len(got) != expected {
				t.Errorf("%s has %q, want %d", each.Email(), got, expected)
			}
		}
		if _, err := d.app.DB().NewQuery("DELETE FROM notifications").Execute(); err != nil {
			t.Fatal(err)
		}
		if _, err := d.app.DB().NewQuery("DELETE FROM transportations").Execute(); err != nil {
			t.Fatal(err)
		}
	}
	run := func() {
		d.now = d.leaves.Add(-3 * time.Hour)
		flightwatch.Run(d.app, func() time.Time { return d.now })
	}

	// The travelers on the flight who have an account
	d.book(trip, "FW201", cleos, kids)
	run()
	hears(cleo)
	// Nobody is chosen, or nobody with an account
	d.book(trip, "FW202")
	run()
	hears(ada, bea, cleo, dan)
	d.book(trip, "FW203", kids)
	run()
	hears(ada, bea, cleo, dan)
	// Someone who is not on the trip and may not see it
	d.book(trip, "FW204", cleos, strangers)
	run()
	hears(cleo)
	d.pushed(1 + 4 + 4 + 1)
}

func TestLookupsAreNotWasted(t *testing.T) {
	d := newDay(t, 3)
	ada, bea := testutil.CreateUser(t, d.app, "ada@example.com"), testutil.CreateUser(t, d.app, "bea@example.com")
	trip := testutil.CreateTrip(t, d.app, ada, nil)
	d.set(map[string]any{"gate_origin": "B1"})
	expect := func(what string, want int32) {
		t.Helper()
		if got := d.lookups.Load(); got != want {
			t.Errorf("%s: %d lookups, want %d", what, got, want)
		}
	}

	d.book(trip, "FW300")
	d.until(23 * time.Hour)
	expect("nobody has a phone", 0)
	d.phone(ada, "flights")
	d.until(22 * time.Hour)
	expect("the phone is not for flights", 0)
	d.phone(bea)
	d.follow(false, 3)
	d.book(testutil.CreateTrip(t, d.app, bea, nil), "FW300")
	d.until(21 * time.Hour)
	expect("it is turned off", 0)

	// Two people on one flight share a lookup, whatever trips it is on
	d.follow(true, 3)
	if _, err := d.app.DB().NewQuery("UPDATE push_devices SET muted = '[]'").Execute(); err != nil {
		t.Fatal(err)
	}
	d.now = d.leaves.Add(-3 * time.Hour)
	d.until(3*time.Hour - flightwatch.Every)
	expect("two on one flight", 1)
	for _, user := range []*core.Record{ada, bea} {
		if got := d.told(user); len(got) != 1 {
			t.Errorf("%s has %q", user.Email(), got)
		}
	}
	d.pushed(2)

	d.until(time.Hour)
	expect("the limit is reached", 3)
}

func TestAChangedBookingStartsOver(t *testing.T) {
	d := newDay(t, 0)
	ada := testutil.CreateUser(t, d.app, "ada@example.com")
	d.phone(ada)
	flight := d.book(testutil.CreateTrip(t, d.app, ada, nil), "FW400")
	d.set(map[string]any{"cancelled": true})
	d.until(5 * time.Hour)
	d.expect(ada, "FW400 JFK → LHR is cancelled | Ask the airline about another flight.")

	// On another flight now
	d.set(map[string]any{"cancelled": false, "gate_origin": "B1"})
	metadata := strings.Replace(flight.GetString("metadata"), "FW400", "FW401", 1)
	flight, _ = d.app.FindRecordById("transportations", flight.Id)
	flight.Set("metadata", metadata)
	if err := d.app.Save(flight); err != nil {
		t.Fatal(err)
	}
	d.until(3*time.Hour + 50*time.Minute)
	d.expect(ada, "FW401 JFK → LHR: gate B1 | Leaves 13:20")
	d.pushed(2)
}

func TestAProviderThatIsDownIsAskedLess(t *testing.T) {
	d := newDay(t, 0)
	ada := testutil.CreateUser(t, d.app, "ada@example.com")
	d.phone(ada)
	d.book(testutil.CreateTrip(t, d.app, ada, nil), "FW500")
	d.now = d.leaves.Add(-4 * time.Hour)
	d.fails = true
	d.until(time.Hour)
	if got := d.lookups.Load(); got < 4 || got > 6 {
		t.Errorf("%d lookups in three hours, want about 5", got)
	}
	d.expect(ada)

	d.lock.Lock()
	d.fails = false
	d.lock.Unlock()
	d.set(map[string]any{"gate_origin": "B1"})
	d.until(0)
	d.expect(ada, "FW500 JFK → LHR: gate B1 | Leaves 13:20")
	d.pushed(1)
}

func TestLookupsAreCountedByMonth(t *testing.T) {
	app := testutil.NewApp(t)
	january := time.Date(2027, 1, 31, 23, 0, 0, 0, time.UTC)
	for range 3 {
		if err := settings.CountFlightLookup(app, january); err != nil {
			t.Fatal(err)
		}
	}
	if err := settings.CountFlightLookup(app, january.Add(2*time.Hour)); err != nil {
		t.Fatal(err)
	}
	if got := fmt.Sprint(settings.FlightLookups(app, january), settings.FlightLookups(app, january.Add(2*time.Hour))); got != "0 1" {
		t.Errorf("counts = %s", got)
	}
}
