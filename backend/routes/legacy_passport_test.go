package routes_test

import (
	"backend/passports"
	"backend/testutil"
	"encoding/json"
	"fmt"
	"net/http"
	"testing"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// The web app from before passports had their own list may still be open in a
// tab when the server is upgraded.
func TestOlderWebAppKeepsPassportNumbers(t *testing.T) {
	app := testutil.NewApp(t)
	user := testutil.CreateUser(t, app, "owner@example.com")
	client := testutil.NewClient(t, app)
	const records = "/api/collections/traveller_profiles/records"

	type profile struct {
		Id               string
		PassportId       string
		Passports        []passports.Passport
		AdditionalFields []map[string]any
	}
	send := func(method, url, body string, as *core.Record) profile {
		t.Helper()
		recorder := client.Request(method, url, body, as)
		text := testutil.Body(t, recorder)
		if recorder.Code != http.StatusOK {
			t.Fatalf("%s %s = %d: %s", method, url, recorder.Code, text)
		}
		var saved profile
		if err := json.Unmarshal([]byte(text), &saved); err != nil {
			t.Fatal(err)
		}
		return saved
	}

	created := send(http.MethodPost, records, fmt.Sprintf(`{
		"legalName": "A B", "email": "traveller@example.com", "ownerId": %q, "passportId": "X1234567",
		"additionalFields": [{"key": "passport_expiry_date", "label": "Passport Expiry Date", "value": "2030-01-02"},
		                     {"key": "nexus", "label": "NEXUS ID", "value": "N1"}]}`, user.Id), user)
	if len(created.Passports) != 1 || created.Passports[0].Number != "X1234567" || created.Passports[0].ExpiryDate != "2030-01-02" {
		t.Fatalf("passports after creating = %+v", created.Passports)
	}
	if created.PassportId != "X1234567" {
		t.Errorf("the older app is shown passport %q", created.PassportId)
	}
	if len(created.AdditionalFields) != 1 || created.AdditionalFields[0]["key"] != "nexus" {
		t.Errorf("additional fields = %v", created.AdditionalFields)
	}

	// Saving the profile again with something else changed
	url := records + "/" + created.Id
	saved := send(http.MethodPatch, url, `{"legalName": "A C", "passportId": "X1234567", "additionalFields": []}`, user)
	if len(saved.Passports) != 1 || saved.Passports[0].ExpiryDate != "2030-01-02" {
		t.Errorf("passports after an edit = %+v", saved.Passports)
	}

	// The current app sends the list, which is taken as it is
	saved = send(http.MethodPatch, url, `{"passports": [], "passportId": "X1234567"}`, user)
	if len(saved.Passports) != 0 || saved.PassportId != "" {
		t.Errorf("passports after removing them = %+v, passportId = %q", saved.Passports, saved.PassportId)
	}
}
