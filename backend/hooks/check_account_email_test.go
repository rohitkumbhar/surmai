package hooks_test

import (
	"backend/testutil"
	"net/http"
	"testing"
)

func TestAnAddressBelongsToOneAccountWhateverItsCapitals(t *testing.T) {
	app := testutil.NewApp(t)
	user := testutil.CreateUser(t, app, "Victim@example.com")
	other := testutil.CreateUser(t, app, "other@example.com")

	for _, email := range []string{"Victim@example.com", "victim@example.com", "VICTIM@Example.com"} {
		if _, status := signUp(t, app, email, ""); status != http.StatusBadRequest {
			t.Errorf("signing up as %s answered %d, want 400", email, status)
		}
	}
	other.SetEmail("victim@EXAMPLE.com")
	if err := app.Save(other); err == nil {
		t.Error("an account took over the address of another one")
	}

	// Signing in works however the address is typed
	if status := signInStatus(t, app, "victim@example.com", testutil.DefaultPassword); status != http.StatusOK {
		t.Errorf("signing in with other capitals answered %d, want 200", status)
	}
	user.SetEmail("victim@example.com")
	if err := app.Save(user); err != nil {
		t.Errorf("could not change the capitals of one's own address: %v", err)
	}
}
