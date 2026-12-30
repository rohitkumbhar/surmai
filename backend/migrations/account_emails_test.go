package migrations_test

import (
	"backend/testutil"
	"slices"
	"strings"
	"testing"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

func ignoresCapitals(t *testing.T, app core.App) bool {
	t.Helper()
	users, err := app.FindCollectionByNameOrId("users")
	if err != nil {
		t.Fatal(err)
	}
	return slices.ContainsFunc(users.Indexes, func(index string) bool {
		return strings.Contains(index, "`email` COLLATE NOCASE")
	})
}

func TestAccountEmailsIgnoreCapitals(t *testing.T) {
	const name = "1799100000_ignore_capitals_in_account_emails.go"
	app := testutil.NewApp(t)
	if !ignoresCapitals(t, app) {
		t.Fatal("a new database compares capitals")
	}
	runner := core.NewMigrationsRunner(app, core.AppMigrations)
	if _, err := runner.Down(4); err != nil { // the ones after it
		t.Fatal(err)
	}
	if reverted, err := runner.Down(1); err != nil || !slices.Equal(reverted, []string{name}) {
		t.Fatalf("reverted %v, error %v", reverted, err)
	}
	if ignoresCapitals(t, app) {
		t.Error("reverting left the index as it was")
	}

	// Two such accounts, from before they were refused
	one := testutil.CreateUser(t, app, "same@example.com")
	two := testutil.CreateUser(t, app, "two@example.com")
	setEmail := func(email string) {
		t.Helper()
		if _, err := app.DB().NewQuery("UPDATE users SET email = '" + email + "' WHERE id = '" + two.Id + "'").Execute(); err != nil {
			t.Fatal(err)
		}
	}
	setEmail("Same@example.com")
	if _, err := runner.Up(); err != nil {
		t.Fatalf("the server would not start: %v", err)
	}
	if ignoresCapitals(t, app) {
		t.Error("the index changed although two accounts have the same address")
	}
	for _, id := range []string{one.Id, two.Id} {
		user, err := app.FindRecordById("users", id)
		if err != nil {
			t.Fatal(err)
		}
		user.Set("name", "Still works")
		if err := app.Save(user); err != nil {
			t.Errorf("an account that shares its address can no longer be saved: %v", err)
		}
	}
	third := testutil.CreateUser(t, app, "third@example.com")
	third.SetEmail("SAME@example.com")
	if err := app.Save(third); err == nil {
		t.Error("another account could take the address")
	}

	if _, err := runner.Down(5); err != nil { // it and the ones after it
		t.Fatal(err)
	}
	setEmail("two@example.com")
	if _, err := runner.Up(); err != nil || !ignoresCapitals(t, app) {
		t.Errorf("the index did not change, error %v", err)
	}
}
