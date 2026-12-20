package tripdates_test

import (
	"backend/testutil"
	"backend/tripdates"
	"testing"
	"time"
)

func TestMain(m *testing.M) { testutil.Main(m) }

func zone(t *testing.T, name string) *time.Location {
	t.Helper()
	loc, err := time.LoadLocation(name)
	if err != nil {
		t.Fatal(err)
	}
	return loc
}

// legacy returns what the old trip form saved for a trip from 10 to 14 April
// 2027 picked in a browser in loc: local midnight and the last millisecond of
// the last day, as instants.
func legacy(loc *time.Location) (time.Time, time.Time) {
	start := time.Date(2027, 4, 10, 0, 0, 0, 0, loc)
	end := time.Date(2027, 4, 14, 23, 59, 59, int(999*time.Millisecond), loc)
	return start.UTC(), end.UTC()
}

var (
	wantStart = time.Date(2027, 4, 10, 0, 0, 0, 0, time.UTC)
	wantEnd   = time.Date(2027, 4, 14, 23, 59, 59, 0, time.UTC)
)

func TestNormalizeRecoversThePickedDaysFromAnyBrowser(t *testing.T) {
	for _, browser := range []string{
		"UTC", "Europe/London", "Europe/Paris", "Asia/Kolkata", "Asia/Kathmandu", "Australia/Adelaide",
		"Pacific/Auckland", "Pacific/Tongatapu", "America/New_York", "America/Los_Angeles", "America/St_Johns",
		"Pacific/Honolulu",
	} {
		t.Run(browser, func(t *testing.T) {
			start, end := legacy(zone(t, browser))
			// without the owner's zone, and with one that is not the browser's
			for _, owner := range []*time.Location{nil, zone(t, "Asia/Tokyo")} {
				gotStart, gotEnd := tripdates.Normalize(start, end, owner)
				// a UTC browser's end is already the current form, to the millisecond
				if !gotStart.Equal(wantStart) || !gotEnd.Truncate(time.Second).Equal(wantEnd) {
					t.Fatalf("owner %v: got %s to %s", owner, gotStart, gotEnd)
				}
			}
		})
	}
}

// Beyond UTC-10 and UTC+13 the day can only be told from the owner's zone.
func TestNormalizeUsesTheOwnersZoneAtTheEdgesOfTheWorld(t *testing.T) {
	for _, name := range []string{"Pacific/Kiritimati", "Pacific/Pago_Pago"} {
		loc := zone(t, name)
		start, end := legacy(loc)
		gotStart, gotEnd := tripdates.Normalize(start, end, loc)
		if !gotStart.Equal(wantStart) || !gotEnd.Equal(wantEnd) {
			t.Errorf("%s: got %s to %s", name, gotStart, gotEnd)
		}
	}
}

func TestNormalizeLeavesCurrentDatesAlone(t *testing.T) {
	gotStart, gotEnd := tripdates.Normalize(wantStart, wantEnd, zone(t, "America/New_York"))
	if !gotStart.Equal(wantStart) || !gotEnd.Equal(wantEnd) {
		t.Fatalf("got %s to %s", gotStart, gotEnd)
	}
	// the last millisecond of the day, as the form used to save it in UTC, is an end too
	end := wantEnd.Add(999 * time.Millisecond)
	if _, gotEnd := tripdates.Normalize(wantStart, end, nil); !gotEnd.Equal(end) {
		t.Fatalf("an end at 23:59:59.999 should stay, got %s", gotEnd)
	}
	// and nothing set stays unset
	if s, e := tripdates.Normalize(time.Time{}, time.Time{}, nil); !s.IsZero() || !e.IsZero() {
		t.Fatalf("got %s to %s", s, e)
	}
}

func TestNormalizeOddTimes(t *testing.T) {
	// an end saved as midnight of the last day, as older data may have it
	paris := zone(t, "Europe/Paris")
	start := time.Date(2027, 4, 10, 0, 0, 0, 0, paris)
	end := time.Date(2027, 4, 14, 0, 0, 0, 0, paris)
	if gotStart, gotEnd := tripdates.Normalize(start, end, nil); !gotStart.Equal(wantStart) || !gotEnd.Equal(wantEnd) {
		t.Fatalf("got %s to %s", gotStart, gotEnd)
	}

	// a time of day that is midnight nowhere takes its day where the owner lives
	start = time.Date(2027, 4, 9, 23, 17, 42, 0, time.UTC)
	end = time.Date(2027, 4, 14, 21, 3, 0, 0, time.UTC) // 23:03 in Paris
	if gotStart, gotEnd := tripdates.Normalize(start, end, paris); !gotStart.Equal(wantStart) || !gotEnd.Equal(wantEnd) {
		t.Fatalf("with the owner's zone: got %s to %s", gotStart, gotEnd)
	}
	// or in UTC without one
	if gotStart, _ := tripdates.Normalize(start, end, nil); !gotStart.Equal(time.Date(2027, 4, 9, 0, 0, 0, 0, time.UTC)) {
		t.Fatalf("without a zone: got %s", gotStart)
	}

	// an end before the start is moved to the start's day
	if gotStart, gotEnd := tripdates.Normalize(wantStart, time.Date(2027, 4, 1, 12, 0, 0, 0, time.UTC), nil); !gotEnd.Equal(tripdates.End(gotStart)) {
		t.Fatalf("got %s to %s", gotStart, gotEnd)
	}
}

func TestMigrateLegacy(t *testing.T) {
	app := testutil.NewApp(t)
	parisian := testutil.CreateUser(t, app, "paris@example.com")
	parisian.Set("timezone", "Europe/Paris")
	if err := app.Save(parisian); err != nil {
		t.Fatal(err)
	}
	islander := testutil.CreateUser(t, app, "kiritimati@example.com")
	islander.Set("timezone", "Pacific/Kiritimati")
	if err := app.Save(islander); err != nil {
		t.Fatal(err)
	}

	start, end := legacy(zone(t, "Europe/Paris"))
	fromParis := testutil.CreateTrip(t, app, parisian, map[string]any{"startDate": start, "endDate": end})
	start, end = legacy(zone(t, "Pacific/Kiritimati"))
	fromKiritimati := testutil.CreateTrip(t, app, islander, map[string]any{"startDate": start, "endDate": end})
	current := testutil.CreateTrip(t, app, parisian, map[string]any{"startDate": wantStart, "endDate": wantEnd})
	before := current.GetString("updated")

	changed, err := tripdates.MigrateLegacy(app)
	if err != nil || changed != 2 {
		t.Fatalf("changed %d trips, %v", changed, err)
	}

	for _, id := range []string{fromParis.Id, fromKiritimati.Id, current.Id} {
		trip, _ := app.FindRecordById("trips", id)
		if got := trip.GetDateTime("startDate").Time(); !got.Equal(wantStart) {
			t.Errorf("%s: start %s", id, got)
		}
		if got := trip.GetDateTime("endDate").Time(); !got.Equal(wantEnd) {
			t.Errorf("%s: end %s", id, got)
		}
	}
	if trip, _ := app.FindRecordById("trips", current.Id); trip.GetString("updated") != before {
		t.Error("a trip already stored the current way should not be written")
	}

	// running it again changes nothing
	if changed, err := tripdates.MigrateLegacy(app); err != nil || changed != 0 {
		t.Fatalf("second run changed %d trips, %v", changed, err)
	}
}
