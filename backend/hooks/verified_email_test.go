package hooks_test

import (
	"backend/testutil"
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
	"testing"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tests"
)

const signupPassword = "signup-password-123"

// requireVerifiedEmail turns the setting on the way the admin screen does.
func requireVerifiedEmail(t testing.TB, app *tests.TestApp) {
	t.Helper()

	app.Settings().SMTP.Enabled = true
	response := testutil.NewClient(t, app).Request(http.MethodPost, "/api/surmai/settings/email-verification",
		`{"required":true}`, testutil.Superuser(t, app))
	if response.Code != http.StatusNoContent {
		t.Fatalf("could not require verified emails: %d %s", response.Code, testutil.Body(t, response))
	}
}

func signUp(t testing.TB, app *tests.TestApp, email, extra string) (*core.Record, int) {
	t.Helper()

	response := testutil.NewClient(t, app).Request(http.MethodPost, "/api/collections/users/records",
		fmt.Sprintf(`{"email":%q,"password":%q,"passwordConfirm":%q%s}`, email, signupPassword, signupPassword, extra), nil)
	user, _ := app.FindAuthRecordByEmail("users", email)

	return user, response.Code
}

func signInStatus(t testing.TB, app *tests.TestApp, email, password string) int {
	t.Helper()

	return testutil.NewClient(t, app).Request(http.MethodPost, "/api/collections/users/auth-with-password",
		fmt.Sprintf(`{"identity":%q,"password":%q}`, email, password), nil).Code
}

// verify follows the link in the verification email.
func verify(t testing.TB, app *tests.TestApp, user *core.Record) {
	t.Helper()

	token, err := user.NewVerificationToken()
	if err != nil {
		t.Fatal(err)
	}
	response := testutil.NewClient(t, app).Request(http.MethodPost, "/api/collections/users/confirm-verification",
		fmt.Sprintf(`{"token":%q}`, token), nil)
	if response.Code != http.StatusNoContent {
		t.Fatalf("verification failed: %d %s", response.Code, testutil.Body(t, response))
	}
}

// unverifiedUser is an account that never confirmed its email, as every account
// made through the sign up form has been until now.
func unverifiedUser(t testing.TB, app *tests.TestApp, email string) *core.Record {
	t.Helper()

	return testutil.CreateRecord(t, app, "users", map[string]any{"email": email, "password": signupPassword})
}

func profileFor(t testing.TB, app *tests.TestApp, owner *core.Record, email string) *core.Record {
	t.Helper()

	return testutil.CreateRecord(t, app, "traveller_profiles",
		map[string]any{"email": email, "legalName": "Traveller", "ownerId": owner.Id})
}

func ownerOf(t testing.TB, app *tests.TestApp, profile *core.Record) (string, []string) {
	t.Helper()

	stored, err := app.FindRecordById("traveller_profiles", profile.Id)
	if err != nil {
		t.Fatal(err)
	}
	return stored.GetString("ownerId"), stored.GetStringSlice("managers")
}

func TestUnverifiedSignUpGetsNothing(t *testing.T) {
	app := testutil.NewApp(t)
	alice := testutil.CreateUser(t, app, "alice@example.com")
	profile := profileFor(t, app, alice, "bob@example.com")
	requireVerifiedEmail(t, app)

	bob, status := signUp(t, app, "bob@example.com", "")
	if status != http.StatusOK {
		t.Fatalf("sign up = %d", status)
	}

	if got := signInStatus(t, app, "bob@example.com", signupPassword); got != http.StatusForbidden {
		t.Errorf("unverified sign in = %d, want 403", got)
	}
	if owner, _ := ownerOf(t, app, profile); owner != alice.Id {
		t.Errorf("the profile moved to an unverified account")
	}

	verify(t, app, bob)

	if got := signInStatus(t, app, "bob@example.com", signupPassword); got != http.StatusOK {
		t.Errorf("verified sign in = %d, want 200", got)
	}
	owner, managers := ownerOf(t, app, profile)
	if owner != bob.Id || !slices.Contains(managers, alice.Id) {
		t.Errorf("owner = %q, managers = %v; want bob as owner and alice as manager", owner, managers)
	}
}

func TestSignUpCannotMarkItselfVerified(t *testing.T) {
	app := testutil.NewApp(t)
	requireVerifiedEmail(t, app)

	user, _ := signUp(t, app, "bob@example.com", `,"verified":true`)
	if user != nil && user.Verified() {
		t.Fatal("a sign up marked its own email as verified")
	}
}

func TestVerifyingLeavesLaterProfilesAlone(t *testing.T) {
	app := testutil.NewApp(t)
	alice := testutil.CreateUser(t, app, "alice@example.com")
	bob := unverifiedUser(t, app, "bob@example.com")
	// creation times are compared to the millisecond
	time.Sleep(5 * time.Millisecond)
	profile := profileFor(t, app, alice, "bob@example.com")
	requireVerifiedEmail(t, app)

	// reloaded because turning the setting on changes the token secrets
	bob, _ = app.FindAuthRecordByEmail("users", "bob@example.com")
	verify(t, app, bob)

	if owner, _ := ownerOf(t, app, profile); owner != alice.Id {
		t.Errorf("a profile added after bob's account moved to bob")
	}
}

func TestInvitedUserIsVerified(t *testing.T) {
	app := testutil.NewApp(t)
	alice := testutil.CreateUser(t, app, "alice@example.com")
	profile := profileFor(t, app, alice, "bob@example.com")
	requireVerifiedEmail(t, app)
	testutil.CreateRecord(t, app, "account_invitations",
		map[string]any{"recipientEmail": "bob@example.com", "fromId": alice.Id, "invitationCode": "code123456", "message": "hi"})

	response := testutil.NewClient(t, app).Request(http.MethodPost, "/api/surmai/create-user",
		fmt.Sprintf(`{"invitationCode":"code123456","email":"bob@example.com","password":%q}`, signupPassword), nil)
	if response.Code != http.StatusOK {
		t.Fatalf("create invited user = %d %s", response.Code, testutil.Body(t, response))
	}

	if got := signInStatus(t, app, "bob@example.com", signupPassword); got != http.StatusOK {
		t.Errorf("sign in = %d, want 200", got)
	}
	bob, _ := app.FindAuthRecordByEmail("users", "bob@example.com")
	if owner, _ := ownerOf(t, app, profile); owner != bob.Id {
		t.Errorf("the invited user did not get their profile")
	}
}

func TestRequiringVerificationSignsEveryoneOut(t *testing.T) {
	app := testutil.NewApp(t)
	client := testutil.NewClient(t, app)
	unverifiedUser(t, app, "other@example.com")

	refresh := func(token string) int {
		request := httptest.NewRequest(http.MethodPost, "/api/collections/users/auth-refresh", nil)
		request.Header.Set("Authorization", token)
		return client.Serve(request).Code
	}
	tokenFor := func(email string) string {
		user, err := app.FindAuthRecordByEmail("users", email)
		if err != nil {
			t.Fatal(err)
		}
		return testutil.AuthToken(t, user)
	}

	before := tokenFor("other@example.com")
	requireVerifiedEmail(t, app)

	// PocketBase replaces the token secret when the sign-in rule changes
	if got := refresh(before); got != http.StatusUnauthorized {
		t.Errorf("session from before the change = %d, want 401", got)
	}
	if got := refresh(tokenFor("other@example.com")); got != http.StatusForbidden {
		t.Errorf("unverified account = %d, want 403", got)
	}
	// the administrator's own account can sign in and stay signed in
	if got := refresh(tokenFor(testutil.AdminEmail)); got != http.StatusOK {
		t.Errorf("administrator = %d, want 200", got)
	}
}
