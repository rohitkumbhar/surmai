package app_test

import (
	"backend/testutil"
	"net/http"
	"testing"
)

// The signup and sign-in method settings update the users collection over the
// API. PocketBase before 0.40 recursed until the process died when built with
// Go's json v2.
func TestUsersCollectionCanBeUpdatedOverTheAPI(t *testing.T) {
	app := testutil.NewApp(t)
	client := testutil.NewClient(t, app)

	recorder := client.Request(http.MethodPatch, "/api/collections/users",
		`{"createRule":null}`, testutil.Superuser(t, app))
	if recorder.Code != http.StatusOK {
		t.Fatalf("status = %d: %s", recorder.Code, testutil.Body(t, recorder))
	}

	users, err := app.FindCollectionByNameOrId("users")
	if err != nil {
		t.Fatal(err)
	}
	if users.CreateRule != nil {
		t.Errorf("createRule = %q, want signups turned off", *users.CreateRule)
	}
}
