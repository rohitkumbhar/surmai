package migrations_test

import (
	"backend/testutil"
	"slices"
	"strings"
	"testing"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

const cruiseMigration = "1799600000_add_cruise_transportation_type.go"

func transportationTypes(t *testing.T, app core.App) []string {
	t.Helper()
	collection, err := app.FindCollectionByNameOrId("transportations")
	if err != nil {
		t.Fatal(err)
	}
	return collection.Fields.GetByName("type").(*core.SelectField).Values
}

func TestCruiseIsATransportationType(t *testing.T) {
	app := testutil.NewApp(t)
	count := func() int {
		return len(slices.DeleteFunc(slices.Clone(transportationTypes(t, app)), func(v string) bool { return v != "cruise" }))
	}
	if count() != 1 {
		t.Fatalf("a new database has the types %v", transportationTypes(t, app))
	}

	// Running it on a database that has the type already changes nothing
	for _, migration := range core.AppMigrations.Items() {
		if migration.File == cruiseMigration {
			if err := migration.Up(app); err != nil {
				t.Fatalf("running it again failed: %v", err)
			}
		}
	}
	if count() != 1 {
		t.Errorf("running it again gives the types %v", transportationTypes(t, app))
	}
}

func TestRevertingTheCruiseTypeMakesCruisesBoats(t *testing.T) {
	app := testutil.NewApp(t)
	owner := testutil.CreateUser(t, app, "owner@example.com")
	trip := testutil.CreateTrip(t, app, owner, nil)
	metadata := map[string]any{"ship": "Aurora", "portCalls": []map[string]any{{"place": map[string]any{"name": "Cozumel"}}}}
	cruise := testutil.CreateRecord(t, app, "transportations", map[string]any{
		"trip": trip.Id, "type": "cruise", "origin": "Tampa", "destination": "Tampa", "metadata": metadata,
		"departureTime": "2026-06-01 16:00:00.000Z", "arrivalTime": "2026-06-08 07:00:00.000Z",
	})
	train := testutil.CreateRecord(t, app, "transportations", map[string]any{
		"trip": trip.Id, "type": "train", "origin": "Paris", "destination": "Lyon",
		"departureTime": "2026-06-09 08:00:00.000Z", "arrivalTime": "2026-06-09 10:00:00.000Z",
	})

	runner := core.NewMigrationsRunner(app, core.AppMigrations)
	if reverted, err := runner.Down(1); err != nil || !slices.Equal(reverted, []string{cruiseMigration}) {
		t.Fatalf("reverted %v, error %v", reverted, err)
	}
	if slices.Contains(transportationTypes(t, app), "cruise") {
		t.Error("reverting left the type")
	}
	reverted, err := app.FindRecordById("transportations", cruise.Id)
	if err != nil {
		t.Fatal(err)
	}
	if reverted.GetString("type") != "boat" || !strings.Contains(reverted.GetString("metadata"), "Cozumel") {
		t.Errorf("the cruise became %s with %s", reverted.GetString("type"), reverted.GetString("metadata"))
	}
	if reverted.GetString("updated") != cruise.GetString("updated") {
		t.Error("reverting changed when the cruise was updated")
	}
	if other, _ := app.FindRecordById("transportations", train.Id); other.GetString("type") != "train" {
		t.Errorf("the train became %s", other.GetString("type"))
	}

	if _, err := runner.Up(); err != nil {
		t.Fatalf("the server would not start again: %v", err)
	}
	if !slices.Contains(transportationTypes(t, app), "cruise") {
		t.Error("migrating up again did not add the type back")
	}
}
