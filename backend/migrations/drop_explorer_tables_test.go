package migrations_test

import (
	"backend/testutil"
	"fmt"
	"slices"
	"strings"
	"testing"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// explorerTables describes the tables of the explorer in the database: each
// column of each table, and the indexes.
func explorerTables(t *testing.T, app core.App) []string {
	t.Helper()
	var found []struct{ Type, Name string }
	err := app.DB().NewQuery("SELECT type, name FROM sqlite_master WHERE name LIKE 'explorer\\_%' ESCAPE '\\' ORDER BY name").All(&found)
	if err != nil {
		t.Fatal(err)
	}
	var described []string
	for _, each := range found {
		described = append(described, each.Type+" "+each.Name)
		info := "table_info"
		if each.Type == "index" {
			info = "index_info"
		}
		rows, err := app.DB().NewQuery(fmt.Sprintf("SELECT * FROM pragma_%s('%s')", info, each.Name)).Rows()
		if err != nil {
			t.Fatal(err)
		}
		for rows.Next() {
			column := map[string]any{}
			values := make([]any, 0)
			names, _ := rows.Columns()
			for range names {
				values = append(values, new(any))
			}
			if err := rows.Scan(values...); err != nil {
				t.Fatal(err)
			}
			for i, name := range names {
				column[name] = *(values[i].(*any))
			}
			described = append(described, fmt.Sprintf("%s %v", each.Name, column))
		}
		_ = rows.Close()
	}
	return described
}

func TestDroppingTheExplorerTablesCanBeReverted(t *testing.T) {
	app := testutil.NewApp(t)
	runner := core.NewMigrationsRunner(app, core.AppMigrations)
	if left := explorerTables(t, app); len(left) != 0 {
		t.Errorf("a new database has %v", left)
	}

	down := func(name string) {
		t.Helper()
		if reverted, err := runner.Down(1); err != nil || !slices.Equal(reverted, []string{name}) {
			t.Fatalf("reverted %v, error %v, want %s", reverted, err, name)
		}
	}
	down("1799600000_add_cruise_transportation_type.go")
	down("1799550000_create_airtrail_accounts.go")
	down("1799500000_add_until_to_airlines.go")
	down("1799200000_add_booked_by_and_paid_by.go")
	down("1799100000_ignore_capitals_in_account_emails.go")
	down("1799000000_drop_explorer_tables.go")
	reverted := explorerTables(t, app)

	// The migrations before it can be reverted then, and make the same tables
	down("1798900000_add_explorer_details.go")
	if _, err := app.DB().NewQuery("DROP TABLE explorer_pois_area; DROP TABLE explorer_pois; DROP TABLE explorer_squares; DROP TABLE explorer_meta").Execute(); err != nil {
		t.Fatal(err)
	}
	for _, migration := range core.AppMigrations.Items() {
		if strings.Contains(migration.File, "_create_explorer_tables") || strings.Contains(migration.File, "_add_explorer_details") {
			if err := migration.Up(app); err != nil {
				t.Fatal(err)
			}
		}
	}
	if made := explorerTables(t, app); len(made) == 0 || !slices.Equal(made, reverted) {
		t.Errorf("reverting makes\n%s\nand there were\n%s", strings.Join(reverted, "\n"), strings.Join(made, "\n"))
	}
}
