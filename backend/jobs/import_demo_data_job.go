package jobs

import (
	_import "backend/trips/import"
	"os"
	"path/filepath"
	"sync"
	"time"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/types"
)

// DefaultDemoTripsDir is where the image keeps the bundled demo archives.
const DefaultDemoTripsDir = "/datasets"

// FindDemoTripsDir says where the demo archives are: SURMAI_DEMO_TRIPS_DIR
// when set, the image's /datasets when it has the archives, and otherwise
// datasets in the working directory, as when the server runs from backend/.
func FindDemoTripsDir() string {
	if dir := os.Getenv("SURMAI_DEMO_TRIPS_DIR"); dir != "" {
		return dir
	}
	if _, err := os.Stat(filepath.Join(DefaultDemoTripsDir, DemoTrips[0].File)); err == nil {
		return DefaultDemoTripsDir
	}
	return "datasets"
}

// DemoTrip is one bundled trip archive and when, counted from the day the
// demo is reset, it starts. Its dates move with it, so the demo always has
// trips behind it and ahead of it however long ago the archive was made.
type DemoTrip struct {
	File         string
	StartsInDays int
}

// DemoTrips are the trips the demo user starts with: two coming up and two
// in the past, so the home page, Travel Board and past trips have something
// to show.
var DemoTrips = []DemoTrip{
	{File: "demo_trip.zip", StartsInDays: 45},
	{File: "demo_trip_iceland.zip", StartsInDays: 130},
	{File: "demo_trip_lisbon.zip", StartsInDays: -40},
	{File: "demo_trip_kyoto.zip", StartsInDays: -200},
}

// The fields that hold a date, by collection, that move with their trip.
var demoTripDateFields = map[string][]string{
	"transportations": {"departureTime", "arrivalTime"},
	"lodgings":        {"startDate", "endDate"},
	"activities":      {"startDate", "endDate"},
	"trip_expenses":   {"occurredOn"},
	"trip_list_items": {"due"},
	"trip_journal":    {"day"},
}

type ImportDemoDataJob struct {
	App          core.App
	DemoTripsDir string
	// DemoTrips overrides the bundled list, for tests
	DemoTrips    []DemoTrip
	AdminEmail   string
	DemoEmail    string
	DemoPassword string
	// Now overrides the clock, for tests
	Now func() time.Time

	// running keeps a run at start-up and the hourly one from overlapping:
	// each deletes everything before it imports
	running sync.Mutex
}

func (job *ImportDemoDataJob) Execute() {
	if !job.running.TryLock() {
		job.App.Logger().Info("The demo data is already being reset")
		return
	}
	defer job.running.Unlock()

	job.deleteAllTrips()
	job.deleteAllTravellerProfiles()
	job.deleteAllUsersExceptAdmin()
	job.createDemoUser()
	job.importDemoTrips()
}

func (job *ImportDemoDataJob) deleteAllTravellerProfiles() {
	pbApp := job.App
	logger := pbApp.Logger()

	records, err := pbApp.FindAllRecords("traveller_profiles")
	if err != nil {
		logger.Error("ImportDemoDataJob.Execute (traveller_profiles) FindAllRecords error", "error", err)
		return
	}

	for _, profile := range records {
		logger.Debug("Deleting traveller profile", "id", profile.Id)

		err := pbApp.Delete(profile)
		if err != nil {
			logger.Error("Could not delete traveller profile", "id", profile.Id, "error", err)
		}
	}
}

func (job *ImportDemoDataJob) deleteAllTrips() {

	pbApp := job.App
	logger := pbApp.Logger()

	records, err := pbApp.FindAllRecords("trips")
	if err != nil {
		logger.Error("ImportDemoDataJob.Execute FindAllRecords error", "error", err)
		return
	}

	for _, trip := range records {
		logger.Debug("Deleting trip", "id", trip.Id)

		err := pbApp.Delete(trip)
		if err != nil {
			logger.Error("Could not delete trip", "id", trip.Id, "error", err)
		}
	}
}

func (job *ImportDemoDataJob) deleteAllUsersExceptAdmin() {
	pbApp := job.App
	logger := pbApp.Logger()
	adminEmail := os.Getenv("SURMAI_ADMIN_EMAIL")
	records, err := pbApp.FindAllRecords("users",
		dbx.NewExp("email != {:adminEmail}", dbx.Params{"adminEmail": adminEmail}))

	if err != nil {
		logger.Error("ImportDemoDataJob.Execute FindAllRecords error", "error", err)
		return
	}

	for _, user := range records {
		logger.Debug("Deleting user", "id", user.Id)

		err := pbApp.Delete(user)
		if err != nil {
			logger.Error("Could not delete user", "id", user.Id, "error", err)
		}
	}
}

func (job *ImportDemoDataJob) createDemoUser() {
	pbApp := job.App
	logger := pbApp.Logger()

	collection, _ := pbApp.FindCollectionByNameOrId("users")
	record := core.NewRecord(collection)

	record.Set("name", "Demo User")
	record.Set("email", job.DemoEmail)
	record.Set("emailVisibility", true)
	record.Set("verified", true)
	record.Set("password", job.DemoPassword)
	err := pbApp.Save(record)
	if err != nil {
		logger.Error("Could not create Demo User", "error", err)
	}
}

func (job *ImportDemoDataJob) importDemoTrips() {
	pbApp := job.App
	logger := pbApp.Logger()

	demoUser, err := pbApp.FindAuthRecordByEmail("users", job.DemoEmail)
	if err != nil {
		logger.Error("Could not find the demo user", "email", job.DemoEmail, "error", err)
		return
	}

	dir := job.DemoTripsDir
	if dir == "" {
		dir = DefaultDemoTripsDir
	}
	trips := job.DemoTrips
	if trips == nil {
		trips = DemoTrips
	}
	now := time.Now
	if job.Now != nil {
		now = job.Now
	}

	for _, demoTrip := range trips {
		job.importDemoTrip(filepath.Join(dir, demoTrip.File), demoUser.Id, demoTrip.StartsInDays, now())
	}
}

func (job *ImportDemoDataJob) importDemoTrip(path string, ownerId string, startsInDays int, now time.Time) {
	pbApp := job.App
	logger := pbApp.Logger()

	// The deferred close has to come after the error check: os.Open returns a
	// nil file on failure, and this job runs from the cron, where a panic in
	// the goroutine would take the process down.
	archive, err := os.Open(path)
	if err != nil {
		logger.Error("Could not open the demo trip archive", "path", path, "error", err)
		return
	}
	defer archive.Close()

	tripId, err := _import.Import(pbApp, archive, ownerId)
	if err != nil {
		logger.Error("Could not import the demo trip", "path", path, "error", err)
		return
	}

	if err := signJournalNotes(pbApp, tripId, ownerId); err != nil {
		logger.Error("Could not sign the demo trip's journal", "path", path, "error", err)
	}

	if err := shiftTripDates(pbApp, tripId, startsInDays, now); err != nil {
		logger.Error("Could not move the demo trip's dates", "path", path, "error", err)
	}
}

// signJournalNotes makes the notes written in the demo user's name theirs, as if
// they had written them here. An import leaves notes without an account.
func signJournalNotes(app core.App, tripId string, userId string) error {
	user, err := app.FindRecordById("users", userId)
	if err != nil {
		return err
	}
	notes, err := app.FindAllRecords("trip_journal",
		dbx.HashExp{"trip": tripId, "authorName": user.GetString("name")})
	if err != nil {
		return err
	}
	for _, note := range notes {
		note.Set("author", userId)
		if err := app.Save(note); err != nil {
			return err
		}
	}
	return nil
}

// shiftTripDates moves a trip and everything on it by whole days, so that it
// starts startsInDays from now. Times of day stay as they were.
func shiftTripDates(app core.App, tripId string, startsInDays int, now time.Time) error {
	trip, err := app.FindRecordById("trips", tripId)
	if err != nil {
		return err
	}

	start := trip.GetDateTime("startDate").Time().UTC()
	startDay := time.Date(start.Year(), start.Month(), start.Day(), 0, 0, 0, 0, time.UTC)
	today := time.Date(now.UTC().Year(), now.UTC().Month(), now.UTC().Day(), 0, 0, 0, 0, time.UTC)
	targetDay := today.AddDate(0, 0, startsInDays)
	days := int(targetDay.Sub(startDay).Hours() / 24)
	if days == 0 {
		return nil
	}

	shift := func(record *core.Record, fields ...string) {
		for _, field := range fields {
			value := record.GetDateTime(field)
			if value.IsZero() {
				continue
			}
			moved, _ := types.ParseDateTime(value.Time().AddDate(0, 0, days))
			record.Set(field, moved)
		}
	}

	return app.RunInTransaction(func(txApp core.App) error {
		shift(trip, "startDate", "endDate")
		if err := txApp.Save(trip); err != nil {
			return err
		}
		for collection, fields := range demoTripDateFields {
			records, err := txApp.FindAllRecords(collection, dbx.HashExp{"trip": tripId})
			if err != nil {
				return err
			}
			for _, record := range records {
				shift(record, fields...)
				if err := txApp.Save(record); err != nil {
					return err
				}
			}
		}
		return nil
	})
}
