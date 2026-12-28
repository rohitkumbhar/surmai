package jobs_test

import (
	"backend/jobs"
	"backend/passports"
	"backend/testutil"
	"encoding/json"
	"os"
	"sync"
	"testing"
	"time"

	"ganigeorgiev.com/pocketbase/dbx"
)

func TestImportDemoDataReplacesEverything(t *testing.T) {
	app := testutil.NewApp(t)

	// data from a previous run of the demo instance
	previous := testutil.CreateUser(t, app, "previous@example.com")
	oldTrip := testutil.CreateTrip(t, app, previous, map[string]any{"name": "Yesterday's demo"})
	oldProfile := testutil.CreateRecord(t, app, "traveller_profiles", map[string]any{
		"email": "someone@example.com", "legalName": "Someone", "ownerId": previous.Id,
	})

	job := &jobs.ImportDemoDataJob{
		App:          app,
		AdminEmail:   testutil.AdminEmail,
		DemoEmail:    "demo@surmai.app",
		DemoPassword: "demo-password-123",
		DemoTripsDir: "../datasets",
	}
	job.Execute()

	// the previous run's data is gone
	if _, err := app.FindRecordById("trips", oldTrip.Id); err == nil {
		t.Error("the previous trip was kept")
	}
	if _, err := app.FindRecordById("traveller_profiles", oldProfile.Id); err == nil {
		t.Error("the previous traveller profile was kept")
	}
	if _, err := app.FindRecordById("users", previous.Id); err == nil {
		t.Error("the previous user was kept")
	}

	// a fresh demo user exists and can sign in
	demoUser, err := app.FindAuthRecordByEmail("users", "demo@surmai.app")
	if err != nil {
		t.Fatalf("the demo user was not created: %v", err)
	}
	if !demoUser.ValidatePassword("demo-password-123") {
		t.Error("the demo user cannot sign in with the configured password")
	}

	// and the demo trip was imported for them
	trips, err := app.FindAllRecords("trips")
	if err != nil {
		t.Fatal(err)
	}
	if len(trips) == 0 {
		t.Fatal("the demo trip was not imported")
	}
	for _, trip := range trips {
		if got := trip.GetString("ownerId"); got != demoUser.Id {
			t.Errorf("trip %s is owned by %q, want the demo user", trip.Id, got)
		}
	}
}

// The job runs from the cron, so a missing archive must be logged and skipped
// rather than panicking the goroutine and taking the process down.
func TestImportDemoDataWithoutTheArchive(t *testing.T) {
	app := testutil.NewApp(t)

	job := &jobs.ImportDemoDataJob{
		App:          app,
		AdminEmail:   testutil.AdminEmail,
		DemoEmail:    "demo@surmai.app",
		DemoPassword: "demo-password-123",
		DemoTripsDir: t.TempDir(),
	}
	job.Execute() // must not panic

	// the demo user is still set up, just without a trip
	if _, err := app.FindAuthRecordByEmail("users", "demo@surmai.app"); err != nil {
		t.Errorf("the demo user was not created: %v", err)
	}
	count, _ := app.CountRecords("trips")
	if count != 0 {
		t.Errorf("imported %d trips, want none", count)
	}
}

// The admin account has to survive, otherwise the demo instance locks itself out.
func TestImportDemoDataKeepsTheAdminUser(t *testing.T) {
	app := testutil.NewApp(t)

	// the migrations create this account from SURMAI_ADMIN_EMAIL
	admin, err := app.FindAuthRecordByEmail("users", testutil.AdminEmail)
	if err != nil {
		t.Fatalf("the admin user is missing: %v", err)
	}

	job := &jobs.ImportDemoDataJob{
		App:          app,
		AdminEmail:   testutil.AdminEmail,
		DemoEmail:    "demo@surmai.app",
		DemoPassword: "demo-password-123",
		DemoTripsDir: "../datasets",
	}
	job.Execute()

	if _, err := app.FindRecordById("users", admin.Id); err != nil {
		t.Errorf("the admin user was deleted: %v", err)
	}
}

// The demo has trips behind it and ahead of it whenever it is reset, with
// everything on each trip moved along with the trip.
func TestImportDemoDataKeepsTripsAroundToday(t *testing.T) {
	app := testutil.NewApp(t)
	now := time.Date(2031, 3, 14, 15, 0, 0, 0, time.UTC)

	job := &jobs.ImportDemoDataJob{
		App:          app,
		AdminEmail:   testutil.AdminEmail,
		DemoEmail:    "demo@surmai.app",
		DemoPassword: "demo-password-123",
		DemoTripsDir: "../datasets",
		Now:          func() time.Time { return now },
	}
	job.Execute()

	trips, err := app.FindAllRecords("trips")
	if err != nil {
		t.Fatal(err)
	}
	if len(trips) != len(jobs.DemoTrips) {
		t.Fatalf("imported %d trips, want %d", len(trips), len(jobs.DemoTrips))
	}

	today := time.Date(2031, 3, 14, 0, 0, 0, 0, time.UTC)
	var past, upcoming int
	starts := map[string]bool{}
	for _, trip := range trips {
		start := trip.GetDateTime("startDate").Time().UTC()
		end := trip.GetDateTime("endDate").Time().UTC()
		if end.Before(today) {
			past++
		} else if start.After(today) {
			upcoming++
		}
		starts[start.Format("2006-01-02")] = true

		// the trip's days, which the app reads, move with its dates
		if day := trip.GetDateTime("startDay").Time().Format("2006-01-02"); day != start.Format("2006-01-02") {
			t.Errorf("%q starts on %s but its startDay is %s", trip.GetString("name"), start.Format("2006-01-02"), day)
		}

		// every entry stays within a day of its trip
		for collection, field := range map[string]string{
			"transportations": "departureTime",
			"lodgings":        "startDate",
			"activities":      "startDate",
			"trip_expenses":   "occurredOn",
		} {
			records, err := app.FindAllRecords(collection, dbx.HashExp{"trip": trip.Id})
			if err != nil {
				t.Fatal(err)
			}
			for _, record := range records {
				when := record.GetDateTime(field).Time()
				if when.Before(start.Add(-24*time.Hour)) || when.After(end.Add(24*time.Hour)) {
					t.Errorf("%s %s on %q is %s, outside the trip's %s to %s",
						collection, record.Id, trip.GetString("name"), when, start, end)
				}
			}
		}
	}
	// The two past trips have a journal, by the demo user and by a friend. Its
	// notes are on days of the trip, and none is about a day to come.
	journals := map[string]int{}
	authors := map[string]bool{}
	demoUser, err := app.FindAuthRecordByEmail("users", "demo@surmai.app")
	if err != nil {
		t.Fatal(err)
	}
	notes, err := app.FindAllRecords("trip_journal")
	if err != nil {
		t.Fatal(err)
	}
	for _, note := range notes {
		trip, err := app.FindRecordById("trips", note.GetString("trip"))
		if err != nil {
			t.Fatal(err)
		}
		day := note.GetDateTime("day").Time()
		if day.Before(trip.GetDateTime("startDay").Time()) || day.After(trip.GetDateTime("endDay").Time()) || !day.Before(today) {
			t.Errorf("a note on %q is about %s", trip.GetString("name"), day)
		}
		journals[trip.GetString("name")]++
		authors[note.GetString("authorName")] = true
		if mine := note.GetString("author") == demoUser.Id; mine != (note.GetString("authorName") == demoUser.GetString("name")) {
			t.Errorf("the note by %q belongs to %q", note.GetString("authorName"), note.GetString("author"))
		}
	}
	if len(journals) != 2 || len(authors) != 2 {
		t.Errorf("journals = %v by %v, want two trips and two authors", journals, authors)
	}
	if past != 2 || upcoming != 2 {
		t.Errorf("got %d past and %d upcoming trips, want 2 and 2", past, upcoming)
	}
	for _, demoTrip := range jobs.DemoTrips {
		day := today.AddDate(0, 0, demoTrip.StartsInDays).Format("2006-01-02")
		if !starts[day] {
			t.Errorf("no trip starts on %s (%s)", day, demoTrip.File)
		}
	}
}

// The bundled archives come from before passports had their own list: their
// passportId and passport dates become a passport on import.
func TestImportDemoDataTurnsOldPassportFieldsIntoAPassport(t *testing.T) {
	app := testutil.NewApp(t)
	job := &jobs.ImportDemoDataJob{
		App:          app,
		AdminEmail:   testutil.AdminEmail,
		DemoEmail:    "demo@surmai.app",
		DemoPassword: "demo-password-123",
		DemoTripsDir: "../datasets",
		DemoTrips:    []jobs.DemoTrip{{File: "demo_trip.zip", StartsInDays: 30}},
	}
	job.Execute()

	profile, err := app.FindFirstRecordByData("traveller_profiles", "email", "demo@surmai.app")
	if err != nil {
		t.Fatal(err)
	}
	var passportList []passports.Passport
	if err := json.Unmarshal([]byte(profile.GetString("passports")), &passportList); err != nil {
		t.Fatal(err)
	}
	if len(passportList) != 1 {
		t.Fatalf("passports = %+v, want one", passportList)
	}
	got := passportList[0]
	if got.Id == "" || got.Number != "A6534IIRUGERIO" || got.IssueDate != "2024-12-13" || got.ExpiryDate != "2034-12-12" {
		t.Errorf("passport = %+v", got)
	}
	var additional []map[string]any
	_ = profile.UnmarshalJSONField("additionalFields", &additional)
	for _, field := range additional {
		if key := field["key"]; key == "passport_issue_date" || key == "passport_expiry_date" {
			t.Errorf("%v stayed among the additional fields", key)
		}
	}
}

// The run at start-up and the hourly one can meet; each deletes everything
// first, so a second run while one is going does nothing.
func TestImportDemoDataRunsOnceAtATime(t *testing.T) {
	app := testutil.NewApp(t)
	job := &jobs.ImportDemoDataJob{
		App:          app,
		AdminEmail:   testutil.AdminEmail,
		DemoEmail:    "demo@surmai.app",
		DemoPassword: "demo-password-123",
		DemoTripsDir: "../datasets",
	}

	var wg sync.WaitGroup
	for range 3 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			job.Execute()
		}()
	}
	wg.Wait()

	count, err := app.CountRecords("trips")
	if err != nil {
		t.Fatal(err)
	}
	if count != int64(len(jobs.DemoTrips)) {
		t.Errorf("got %d trips, want %d: the runs overlapped", count, len(jobs.DemoTrips))
	}
	users, _ := app.FindAllRecords("users", dbx.HashExp{"email": "demo@surmai.app"})
	if len(users) != 1 {
		t.Errorf("got %d demo users, want 1", len(users))
	}

	// and it can run again once the first is done
	job.Execute()
	if count, _ := app.CountRecords("trips"); count != int64(len(jobs.DemoTrips)) {
		t.Errorf("after a second run, got %d trips", count)
	}
}

func TestFindDemoTripsDir(t *testing.T) {
	t.Setenv("SURMAI_DEMO_TRIPS_DIR", "/somewhere/else")
	if got := jobs.FindDemoTripsDir(); got != "/somewhere/else" {
		t.Errorf("with SURMAI_DEMO_TRIPS_DIR set, got %q", got)
	}

	// outside the image there is no /datasets, so the working directory's datasets
	t.Setenv("SURMAI_DEMO_TRIPS_DIR", "")
	if _, err := os.Stat("/datasets/demo_trip.zip"); err == nil {
		t.Skip("this machine has the image's /datasets")
	}
	if got := jobs.FindDemoTripsDir(); got != "datasets" {
		t.Errorf("without /datasets, got %q, want datasets", got)
	}
}
