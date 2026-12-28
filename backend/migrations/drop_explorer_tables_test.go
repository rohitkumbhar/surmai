package migrations_test

import (
	"backend/testutil"
	"testing"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

func TestExplorerTablesLeaveNothingInTheDatabase(t *testing.T) {
	app := testutil.NewApp(t)
	// As on a server that had them
	for _, statement := range []string{
		"CREATE TABLE explorer_pois (id INTEGER PRIMARY KEY)",
		"CREATE VIRTUAL TABLE explorer_pois_area USING rtree(id, south, north, west, east)",
		"INSERT INTO _migrations (file, applied) VALUES ('1798700000_create_explorer_tables.go', 1), ('1798900000_add_explorer_details.go', 2)",
		"DELETE FROM _migrations WHERE file = '1799000000_drop_explorer_tables.go'",
	} {
		if _, err := app.DB().NewQuery(statement).Execute(); err != nil {
			t.Fatal(err)
		}
	}
	applied, err := core.NewMigrationsRunner(app, core.AppMigrations).Up()
	if err != nil || len(applied) != 1 {
		t.Fatalf("applied %v, error %v", applied, err)
	}

	var tables, history int
	if err := app.DB().Select("count(*)").From("sqlite_master").Where(dbx.Like("name", "explorer_")).Row(&tables); err != nil {
		t.Fatal(err)
	}
	// A version that still has the migrations has to run them again
	if err := app.DB().Select("count(*)").From("_migrations").Where(dbx.HashExp{"file": []any{
		"1798700000_create_explorer_tables.go", "1798900000_add_explorer_details.go",
	}}).Row(&history); err != nil {
		t.Fatal(err)
	}
	if tables != 0 || history != 0 {
		t.Errorf("%d tables and %d entries of the history are left", tables, history)
	}
}
