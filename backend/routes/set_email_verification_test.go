package routes_test

import (
	"backend/testutil"
	"net/http"
	"strings"
	"testing"
)

func TestSetEmailVerification(t *testing.T) {
	app := testutil.NewApp(t)
	client := testutil.NewClient(t, app)
	admin := testutil.Superuser(t, app)
	user := testutil.CreateUser(t, app, "user@example.com")

	const url = "/api/surmai/settings/email-verification"
	required := func() bool {
		body := testutil.Body(t, client.Request(http.MethodGet, "/site-settings.json", "", nil))
		return strings.Contains(body, `"emailVerificationRequired":true`)
	}

	if got := client.Request(http.MethodPost, url, `{"required":true}`, user).Code; got != http.StatusForbidden {
		t.Errorf("a user changing the setting = %d, want 403", got)
	}
	if got := client.Request(http.MethodPost, url, `{"required":true}`, admin).Code; got != http.StatusBadRequest {
		t.Errorf("requiring verification without mail = %d, want 400", got)
	}
	if required() {
		t.Fatal("the setting changed after refused requests")
	}

	app.Settings().SMTP.Enabled = true
	if got := client.Request(http.MethodPost, url, `{}`, admin).Code; got != http.StatusBadRequest {
		t.Errorf("empty request = %d, want 400", got)
	}
	if got := client.Request(http.MethodPost, url, `{"required":true}`, admin).Code; got != http.StatusNoContent {
		t.Fatalf("turning it on = %d, want 204", got)
	}
	if !required() {
		t.Error("site settings do not report the requirement")
	}

	// turning it off must work even if mail has been switched off since
	app.Settings().SMTP.Enabled = false
	if got := client.Request(http.MethodPost, url, `{"required":false}`, admin).Code; got != http.StatusNoContent {
		t.Fatalf("turning it off = %d, want 204", got)
	}
	if required() {
		t.Error("the setting stayed on")
	}
}
