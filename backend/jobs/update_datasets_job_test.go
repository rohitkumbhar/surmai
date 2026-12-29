package jobs_test

import (
	"backend/datasets"
	"backend/jobs"
	"backend/testutil"
	"os"
	"path/filepath"
	"testing"
)

func TestUpdateDatasets(t *testing.T) {
	previous := datasets.Dir
	datasets.Dir = t.TempDir()
	t.Cleanup(func() { datasets.Dir = previous })
	write := func(file, content string) {
		if err := os.WriteFile(filepath.Join(datasets.Dir, file), []byte(content), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	write("airlines.json", `[{"id": "AA", "name": "American Airlines"}, {"id": "ZZ", "name": "Zebra Air"}]`)
	write("airports.json", `[{"iata_code": "JFK", "name": "Kennedy"}]`)

	app := testutil.NewApp(t)
	update := func() { jobs.UpdateDatasets(app, testutil.TimezoneFinder()) }
	count := func(collection string) int {
		t.Helper()
		return len(remaining(t, app, collection))
	}
	name := func(code string) string {
		record, err := app.FindFirstRecordByData("airlines", "code", code)
		if err != nil {
			return ""
		}
		return record.GetString("name")
	}

	// Lists nobody loaded stay empty
	update()
	if count("airlines")+count("airports")+count("places")+count("notifications") > 0 {
		t.Fatal("something was loaded without an administrator asking for it")
	}

	// The others are brought up to date, and an airline somebody added stays
	testutil.CreateRecord(t, app, "airlines", map[string]any{"code": "AA", "name": "An older name"})
	testutil.CreateRecord(t, app, "airlines", map[string]any{"code": "OWN", "name": "Our own"})
	update()
	if name("AA") != "American Airlines" || name("ZZ") != "Zebra Air" || name("OWN") != "Our own" || count("airlines") != 3 || count("airports") > 0 {
		t.Errorf("the airlines are %q, %q and %q", name("AA"), name("ZZ"), name("OWN"))
	}

	// The next start leaves them alone, until a version has another list
	record, _ := app.FindFirstRecordByData("airlines", "code", "ZZ")
	record.Set("name", "Changed by hand")
	if err := app.Save(record); err != nil {
		t.Fatal(err)
	}
	update()
	if got := name("ZZ"); got != "Changed by hand" {
		t.Errorf("a list that did not change was loaded again: %q", got)
	}
	write("airlines.json", `[{"id": "ZZ", "name": "Zebra Airways"}]`)
	update()
	if name("ZZ") != "Zebra Airways" || count("notifications") > 0 {
		t.Errorf("ZZ = %q after a new list", name("ZZ"))
	}

	// The file of the places is missing: administrators hear about it, once
	administrator, err := app.FindAuthRecordByEmail("users", testutil.AdminEmail)
	if err != nil {
		t.Fatal(err)
	}
	testutil.CreateUser(t, app, "somebody@surmai.test")
	testutil.CreateRecord(t, app, "places", map[string]any{"name": "Paris"})
	update()
	update()
	told, err := app.FindAllRecords("notifications")
	if err != nil || len(told) != 1 || told[0].GetString("userId") != administrator.Id || told[0].GetString("kind") != "datasets_failed" {
		t.Errorf("the notices are %v, error %v", told, err)
	}
	if count("places") != 1 {
		t.Error("the places from before are gone")
	}
}
