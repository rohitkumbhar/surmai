package tripdates_test

import (
	"net/http"
	"testing"
	"time"

	"backend/testutil"
	"backend/tripdates"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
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

var (
	firstDay = time.Date(2027, 4, 10, 0, 0, 0, 0, time.UTC)
	lastDay  = time.Date(2027, 4, 14, 0, 0, 0, 0, time.UTC)
)

// What the web app saved for a trip from 10 to 14 April 2027 picked in a
// browser in loc. The create form dropped the milliseconds of the end; the
// edit form kept them.
func createForm(loc *time.Location) (time.Time, time.Time) {
	return time.Date(2027, 4, 10, 0, 0, 0, 0, loc).UTC(), time.Date(2027, 4, 14, 23, 59, 59, 0, loc).UTC()
}

func editForm(loc *time.Location) (time.Time, time.Time) {
	return time.Date(2027, 4, 10, 0, 0, 0, 0, loc).UTC(), time.Date(2027, 4, 14, 23, 59, 59, 999e6, loc).UTC()
}

var browsers = []string{
	"UTC", "Europe/London", "Europe/Paris", "Asia/Kolkata", "Asia/Kathmandu", "Australia/Adelaide",
	"Pacific/Auckland", "Pacific/Tongatapu", "America/New_York", "America/Los_Angeles", "America/Sao_Paulo",
	"America/St_Johns", "Pacific/Honolulu",
}

func TestInferFindsThePickedDaysFromAnyBrowser(t *testing.T) {
	for _, browser := range browsers {
		for form, legacy := range map[string]func(*time.Location) (time.Time, time.Time){"create": createForm, "edit": editForm} {
			t.Run(browser+" "+form, func(t *testing.T) {
				start, end := legacy(zone(t, browser))
				// without a profile zone, and with one that is not the browser's
				for _, profile := range []*time.Location{nil, zone(t, "Asia/Tokyo")} {
					gotFirst, gotLast, _ := tripdates.Infer(start, end, profile)
					if !gotFirst.Equal(firstDay) || !gotLast.Equal(lastDay) {
						t.Fatalf("profile %v: got %s to %s", profile, gotFirst, gotLast)
					}
				}
			})
		}
	}
}

// Beyond UTC-10 and UTC+13 the day can only be told from a profile zone.
func TestInferUsesTheProfileZoneAtTheEdgesOfTheWorld(t *testing.T) {
	for _, name := range []string{"Pacific/Kiritimati", "Pacific/Pago_Pago"} {
		loc := zone(t, name)
		start, end := createForm(loc)
		gotFirst, gotLast, source := tripdates.Infer(start, end, loc)
		if !gotFirst.Equal(firstDay) || !gotLast.Equal(lastDay) || source != tripdates.Zone {
			t.Errorf("%s: got %s to %s from %s", name, gotFirst, gotLast, source)
		}
	}
}

// Where the clocks change at midnight, local midnight does not exist on that
// day and the browser's start of the day is 01:00.
func TestInferWhenTheClocksChangeAtMidnight(t *testing.T) {
	for _, tc := range []struct {
		zone string
		day  time.Time
	}{
		{"America/Havana", time.Date(2027, 3, 14, 0, 0, 0, 0, time.UTC)},
		{"America/Santiago", time.Date(2027, 9, 5, 0, 0, 0, 0, time.UTC)},
		{"Asia/Beirut", time.Date(2027, 3, 28, 0, 0, 0, 0, time.UTC)},
	} {
		loc := zone(t, tc.zone)
		start := time.Date(tc.day.Year(), tc.day.Month(), tc.day.Day(), 0, 0, 0, 0, loc)
		end := time.Date(tc.day.Year(), tc.day.Month(), tc.day.Day()+2, 23, 59, 59, 999e6, loc)
		gotFirst, gotLast, _ := tripdates.Infer(start.UTC(), end.UTC(), loc)
		if !gotFirst.Equal(tc.day) || !gotLast.Equal(tc.day.AddDate(0, 0, 2)) {
			t.Errorf("%s: got %s to %s", tc.zone, gotFirst, gotLast)
		}
	}
}

func TestInferOddTimes(t *testing.T) {
	paris := zone(t, "Europe/Paris")

	// An end saved as midnight of the last day, as older data may have it
	start := time.Date(2027, 4, 10, 0, 0, 0, 0, paris)
	end := time.Date(2027, 4, 14, 0, 0, 0, 0, paris)
	if gotFirst, gotLast, _ := tripdates.Infer(start, end); !gotFirst.Equal(firstDay) || !gotLast.Equal(lastDay) {
		t.Fatalf("got %s to %s", gotFirst, gotLast)
	}

	// A time of day that is midnight nowhere takes its day in the profile zone
	start = time.Date(2027, 4, 9, 23, 17, 42, 0, time.UTC)
	end = time.Date(2027, 4, 14, 21, 3, 0, 0, time.UTC) // 23:03 in Paris
	gotFirst, gotLast, source := tripdates.Infer(start, end, paris)
	if !gotFirst.Equal(firstDay) || !gotLast.Equal(lastDay) || source != tripdates.Fallback {
		t.Fatalf("with a profile zone: got %s to %s from %s", gotFirst, gotLast, source)
	}
	// or in UTC without one
	if gotFirst, _, _ := tripdates.Infer(start, end); !gotFirst.Equal(time.Date(2027, 4, 9, 0, 0, 0, 0, time.UTC)) {
		t.Fatalf("without a zone: got %s", gotFirst)
	}

	// An end before the start is moved to the start's day
	if gotFirst, gotLast, _ := tripdates.Infer(firstDay, time.Date(2027, 4, 1, 12, 0, 0, 0, time.UTC)); !gotLast.Equal(gotFirst) {
		t.Fatalf("got %s to %s", gotFirst, gotLast)
	}

	// Nothing set stays unset
	if s, e, _ := tripdates.Infer(time.Time{}, time.Time{}); !s.IsZero() || !e.IsZero() {
		t.Fatalf("got %s to %s", s, e)
	}
}

func TestInstantsAreWhatTheWebAppSaved(t *testing.T) {
	ny := zone(t, "America/New_York")
	start, end := tripdates.Instants(firstDay, lastDay, ny)
	wantStart, wantEnd := editForm(ny)
	if !start.Equal(wantStart) || !end.Equal(wantEnd) {
		t.Fatalf("got %s to %s", start, end)
	}
	// and they read back as the same days
	if gotFirst, gotLast, _ := tripdates.Infer(start, end); !gotFirst.Equal(firstDay) || !gotLast.Equal(lastDay) {
		t.Fatalf("read back as %s to %s", gotFirst, gotLast)
	}
}

func expectDays(t *testing.T, app core.App, tripId string, first, last time.Time, source tripdates.Source) *core.Record {
	t.Helper()
	trip, err := app.FindRecordById("trips", tripId)
	if err != nil {
		t.Fatal(err)
	}
	if got := trip.GetDateTime("startDay").Time(); !got.Equal(first) {
		t.Errorf("startDay = %s, want %s", got, first)
	}
	if got := trip.GetDateTime("endDay").Time(); !got.Equal(last) {
		t.Errorf("endDay = %s, want %s", got, last)
	}
	if got := tripdates.Source(trip.GetString("daysSource")); got != source {
		t.Errorf("daysSource = %s, want %s", got, source)
	}
	return trip
}

// An older app writes only startDate and endDate. The server works the days
// out, every time, without changing what the app wrote.
func TestDaysFollowWhatAnOlderAppSaves(t *testing.T) {
	app := testutil.NewApp(t)
	user := testutil.CreateUser(t, app, "ny@example.com")
	start, end := createForm(zone(t, "America/New_York"))
	trip := testutil.CreateTrip(t, app, user, map[string]any{"startDate": start, "endDate": end})

	saved := expectDays(t, app, trip.Id, firstDay, lastDay, tripdates.Offset)
	if !saved.GetDateTime("startDate").Time().Equal(start) || !saved.GetDateTime("endDate").Time().Equal(end) {
		t.Error("the dates an older app saved were changed")
	}

	// Later, a collaborator's older app in Paris moves the trip a day on
	start, end = createForm(zone(t, "Europe/Paris"))
	saved.Set("startDate", start.AddDate(0, 0, 1))
	saved.Set("endDate", end.AddDate(0, 0, 1))
	if err := app.Save(saved); err != nil {
		t.Fatal(err)
	}
	expectDays(t, app, trip.Id, firstDay.AddDate(0, 0, 1), lastDay.AddDate(0, 0, 1), tripdates.Offset)

	// Saving something else leaves the days alone
	saved, _ = app.FindRecordById("trips", trip.Id)
	saved.Set("notes", "Pack an umbrella")
	if err := app.Save(saved); err != nil {
		t.Fatal(err)
	}
	expectDays(t, app, trip.Id, firstDay.AddDate(0, 0, 1), lastDay.AddDate(0, 0, 1), tripdates.Offset)
}

// The profile zone of whoever saves the trip is tried first, which reads
// even the edges of the world exactly.
func TestTheEditorsProfileZoneIsTriedFirst(t *testing.T) {
	app := testutil.NewApp(t)
	user := testutil.CreateUser(t, app, "kiritimati@example.com")
	user.Set("timezone", "Pacific/Kiritimati")
	if err := app.Save(user); err != nil {
		t.Fatal(err)
	}
	start, end := createForm(zone(t, "Pacific/Kiritimati"))

	client := testutil.NewClient(t, app)
	body := `{"name":"Islands","ownerId":"` + user.Id + `","startDate":"` + start.Format(time.RFC3339) +
		`","endDate":"` + end.Format(time.RFC3339) + `","participants":[],"destinations":[]}`
	recorder := client.Request(http.MethodPost, "/api/collections/trips/records", body, user)
	if recorder.Code != http.StatusOK {
		t.Fatalf("create returned %d: %s", recorder.Code, testutil.Body(t, recorder))
	}
	trip, err := app.FindFirstRecordByData("trips", "name", "Islands")
	if err != nil {
		t.Fatal(err)
	}
	expectDays(t, app, trip.Id, firstDay, lastDay, tripdates.Zone)
}

// A client that knows about days sends them. An older app still reads the
// legacy dates, so the server fills those in when the client sends only days.
func TestDaysSentByAClientAreKept(t *testing.T) {
	app := testutil.NewApp(t)
	user := testutil.CreateUser(t, app, "paris@example.com")
	user.Set("timezone", "Europe/Paris")
	if err := app.Save(user); err != nil {
		t.Fatal(err)
	}
	trip := testutil.CreateTrip(t, app, user, map[string]any{
		"startDate": "", "endDate": "",
		"startDay": "2027-04-10 00:00:00.000Z", "endDay": "2027-04-14 00:00:00.000Z",
	})

	saved := expectDays(t, app, trip.Id, firstDay, lastDay, tripdates.Picked)
	wantStart, wantEnd := editForm(zone(t, "Europe/Paris"))
	if !saved.GetDateTime("startDate").Time().Equal(wantStart) || !saved.GetDateTime("endDate").Time().Equal(wantEnd) {
		t.Errorf("legacy dates = %s to %s, want %s to %s", saved.GetDateTime("startDate"), saved.GetDateTime("endDate"),
			wantStart, wantEnd)
	}
}

func TestBackfill(t *testing.T) {
	app := testutil.NewApp(t)
	user := testutil.CreateUser(t, app, "ny@example.com")
	start, end := createForm(zone(t, "America/New_York"))
	legacy := testutil.CreateTrip(t, app, user, map[string]any{"startDate": start, "endDate": end})

	// Back to how trips were before Surmai kept days
	if _, err := app.DB().Update("trips", dbx.Params{"startDay": "", "endDay": "", "daysSource": ""},
		dbx.HashExp{"id": legacy.Id}).Execute(); err != nil {
		t.Fatal(err)
	}
	before, _ := app.FindRecordById("trips", legacy.Id)

	counts, err := tripdates.Backfill(app)
	if err != nil {
		t.Fatal(err)
	}
	if counts[tripdates.Offset] != 1 || len(counts) != 1 {
		t.Errorf("counts = %v", counts)
	}
	after := expectDays(t, app, legacy.Id, firstDay, lastDay, tripdates.Offset)
	for _, field := range []string{"startDate", "endDate", "updated"} {
		if after.GetString(field) != before.GetString(field) {
			t.Errorf("backfill changed %s from %q to %q", field, before.GetString(field), after.GetString(field))
		}
	}

	// Running it again changes nothing
	if counts, err := tripdates.Backfill(app); err != nil || len(counts) != 0 {
		t.Fatalf("second run: %v, %v", counts, err)
	}
}

func TestDaysOfATrip(t *testing.T) {
	app := testutil.NewApp(t)
	user := testutil.CreateUser(t, app, "ny@example.com")
	start, end := createForm(zone(t, "America/New_York"))
	trip := testutil.CreateTrip(t, app, user, map[string]any{"startDate": start, "endDate": end})
	trip, _ = app.FindRecordById("trips", trip.Id)

	first, last, ok := tripdates.Days(trip, nil)
	if !ok || !first.Equal(firstDay) || !last.Equal(lastDay) {
		t.Fatalf("got %s to %s, %v", first, last, ok)
	}

	// A trip whose days were never worked out reads its legacy dates
	trip.Set("startDay", "")
	trip.Set("endDay", "")
	first, last, ok = tripdates.Days(trip, zone(t, "America/New_York"))
	if !ok || !first.Equal(firstDay) || !last.Equal(lastDay) {
		t.Fatalf("from legacy dates: got %s to %s, %v", first, last, ok)
	}
}

// Renaming a trip sends its days and the browser's own midnights again. The
// days stay as sent, wherever the browser is and whatever the profile says.
func TestDaysSentAgainAreKept(t *testing.T) {
	for _, tc := range []struct{ profile, browser string }{
		{"", "Pacific/Pago_Pago"}, {"America/New_York", "Pacific/Pago_Pago"}, {"", "Pacific/Kiritimati"},
		{"Europe/Paris", "Pacific/Chatham"}, {"America/New_York", "Asia/Tokyo"},
	} {
		t.Run(tc.profile+" in "+tc.browser, func(t *testing.T) {
			app := testutil.NewApp(t)
			user := testutil.CreateUser(t, app, "user@example.com")
			user.Set("timezone", tc.profile)
			if err := app.Save(user); err != nil {
				t.Fatal(err)
			}
			trip := testutil.CreateTrip(t, app, user, map[string]any{
				"startDay": "2027-04-10 00:00:00.000Z", "endDay": "2027-04-14 00:00:00.000Z",
			})
			client := testutil.NewClient(t, app)
			start, end := editForm(zone(t, tc.browser))
			for _, name := range []string{"One", "Two", "Three"} {
				body := `{"name":"` + name + `","startDay":"2027-04-10T00:00:00Z","endDay":"2027-04-14T00:00:00Z",` +
					`"startDate":"` + start.Format(time.RFC3339Nano) + `","endDate":"` + end.Format(time.RFC3339Nano) + `"}`
				recorder := client.Request(http.MethodPatch, "/api/collections/trips/records/"+trip.Id, body, user)
				if recorder.Code != http.StatusOK {
					t.Fatalf("rename returned %d: %s", recorder.Code, testutil.Body(t, recorder))
				}
				expectDays(t, app, trip.Id, firstDay, lastDay, tripdates.Picked)
			}
		})
	}
}

// How the days were found is the server's to say, and an older app that moves
// a trip is not mistaken for one that picked days.
func TestAClientCannotSetTheDaysSource(t *testing.T) {
	app := testutil.NewApp(t)
	user := testutil.CreateUser(t, app, "paris@example.com")
	user.Set("timezone", "Europe/Paris")
	if err := app.Save(user); err != nil {
		t.Fatal(err)
	}
	start, end := editForm(zone(t, "Europe/Paris"))
	trip := testutil.CreateTrip(t, app, user, map[string]any{"startDate": start, "endDate": end})
	client := testutil.NewClient(t, app)

	for i, source := range []string{`,"daysSource":"zzz"`, `,"daysSource":"picked"`, ""} {
		by := i + 1
		body := `{"startDate":"` + start.AddDate(0, 0, by).Format(time.RFC3339Nano) +
			`","endDate":"` + end.AddDate(0, 0, by).Format(time.RFC3339Nano) + `"` + source + `}`
		recorder := client.Request(http.MethodPatch, "/api/collections/trips/records/"+trip.Id, body, user)
		if recorder.Code != http.StatusOK {
			t.Fatalf("update returned %d: %s", recorder.Code, testutil.Body(t, recorder))
		}
		expectDays(t, app, trip.Id, firstDay.AddDate(0, 0, by), lastDay.AddDate(0, 0, by), tripdates.Zone)
	}
}

// Moving one end of a trip past the other takes the other along, rather than
// saving a trip that ends before it starts.
func TestATripNeverEndsBeforeItStarts(t *testing.T) {
	day := func(d int) time.Time { return time.Date(2027, 4, d, 0, 0, 0, 0, time.UTC) }
	for _, tc := range []struct {
		body               string
		start, end         int
		source             tripdates.Source
		startDate, endDate string
	}{
		{`{"startDay":"2027-04-20T00:00:00Z"}`, 20, 20, tripdates.Picked, "2027-04-20 00:00:00.000Z", "2027-04-20 23:59:59.999Z"},
		{`{"endDay":"2027-04-05T00:00:00Z"}`, 5, 5, tripdates.Picked, "2027-04-05 00:00:00.000Z", "2027-04-05 23:59:59.999Z"},
		{`{"startDate":"2027-04-20T00:00:00Z"}`, 20, 20, tripdates.Offset, "2027-04-20 00:00:00.000Z", "2027-04-20 23:59:59.999Z"},
		{`{"startDay":"2027-04-12T00:00:00Z"}`, 12, 14, tripdates.Picked, "2027-04-12 00:00:00.000Z", "2027-04-14 23:59:59.999Z"},
	} {
		t.Run(tc.body, func(t *testing.T) {
			app := testutil.NewApp(t)
			user := testutil.CreateUser(t, app, "user@example.com")
			trip := testutil.CreateTrip(t, app, user, map[string]any{
				"startDate": "2027-04-10 00:00:00.000Z", "endDate": "2027-04-14 23:59:59.999Z",
			})
			client := testutil.NewClient(t, app)
			recorder := client.Request(http.MethodPatch, "/api/collections/trips/records/"+trip.Id, tc.body, user)
			if recorder.Code != http.StatusOK {
				t.Fatalf("update returned %d: %s", recorder.Code, testutil.Body(t, recorder))
			}
			expectDays(t, app, trip.Id, day(tc.start), day(tc.end), tc.source)
			saved, err := app.FindRecordById("trips", trip.Id)
			if err != nil {
				t.Fatal(err)
			}
			if got := saved.GetString("startDate"); got != tc.startDate {
				t.Errorf("startDate = %s, want %s", got, tc.startDate)
			}
			if got := saved.GetString("endDate"); got != tc.endDate {
				t.Errorf("endDate = %s, want %s", got, tc.endDate)
			}
		})
	}
}

func TestInvalidDaysAreRefused(t *testing.T) {
	app := testutil.NewApp(t)
	user := testutil.CreateUser(t, app, "user@example.com")
	trip := testutil.CreateTrip(t, app, user, map[string]any{
		"startDate": "2027-04-10 00:00:00.000Z", "endDate": "2027-04-14 23:59:59.999Z",
		"startDay": "2027-04-10 00:00:00.000Z", "endDay": "2027-04-14 00:00:00.000Z",
	})
	client := testutil.NewClient(t, app)
	url := "/api/collections/trips/records/" + trip.Id

	for _, body := range []string{
		`{"startDay":"soon"}`,
		`{"endDay":"2027-13-40"}`,
		`{"startDay":"2027-04-20T00:00:00Z","endDay":"2027-04-15T00:00:00Z"}`,
	} {
		if recorder := client.Request(http.MethodPatch, url, body, user); recorder.Code != http.StatusBadRequest {
			t.Errorf("%s returned %d: %s", body, recorder.Code, testutil.Body(t, recorder))
		}
		expectDays(t, app, trip.Id, firstDay, lastDay, tripdates.Picked)
	}

	// An emptied day is worked out again from the dates
	for _, body := range []string{`{"startDay":"","endDay":""}`, `{"startDay":null}`} {
		if recorder := client.Request(http.MethodPatch, url, body, user); recorder.Code != http.StatusOK {
			t.Errorf("%s returned %d: %s", body, recorder.Code, testutil.Body(t, recorder))
		}
		expectDays(t, app, trip.Id, firstDay, lastDay, tripdates.Offset)
	}

	// A trip that was already saved the wrong way round can still be renamed
	if _, err := app.DB().NewQuery("UPDATE trips SET startDay = '2027-04-20 00:00:00.000Z'").Execute(); err != nil {
		t.Fatal(err)
	}
	body := `{"name":"Renamed","startDay":"2027-04-20T00:00:00Z","endDay":"2027-04-14T00:00:00Z"}`
	if recorder := client.Request(http.MethodPatch, url, body, user); recorder.Code != http.StatusOK {
		t.Errorf("rename returned %d: %s", recorder.Code, testutil.Body(t, recorder))
	}
}
