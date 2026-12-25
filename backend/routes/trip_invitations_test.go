package routes_test

import (
	"backend/testutil"
	"encoding/json"
	"net/http"
	"testing"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// An invitation gives access to a trip, so the people planning it have to see
// the open ones and be able to withdraw them.
func TestPendingInvitationsOfATrip(t *testing.T) {
	app := testutil.NewApp(t)
	owner := testutil.CreateUser(t, app, "owner@example.com")
	collaborator := testutil.CreateUser(t, app, "collaborator@example.com")
	traveller := testutil.CreateUser(t, app, "traveller@example.com")
	invited := testutil.CreateUser(t, app, "invited@example.com")
	stranger := testutil.CreateUser(t, app, "stranger@example.com")
	profile := testutil.CreateRecord(t, app, "traveller_profiles", map[string]any{
		"email": "traveller@example.com", "legalName": "Traveller", "ownerId": owner.Id,
	})
	trip := testutil.CreateTrip(t, app, owner, map[string]any{
		"collaborators": []string{collaborator.Id}, "travellers": []string{profile.Id},
	})
	strangerTrip := testutil.CreateTrip(t, app, stranger, nil)
	client := testutil.NewClient(t, app)
	base := "/api/surmai/trip/" + trip.Id + "/invitations"

	invite := func() string {
		t.Helper()
		body := `{"recipientEmail":"invited@example.com","message":"Just for you","trip":"` + trip.Id + `"}`
		if got := client.Request(http.MethodPost, "/api/collections/invitations/records", body, collaborator); got.Code != http.StatusOK {
			t.Fatalf("inviting: %d", got.Code)
		}
		record, err := app.FindFirstRecordByFilter("invitations", "trip = {:trip} && status = 'open' && recipientEmail = 'invited@example.com'",
			map[string]any{"trip": trip.Id})
		if err != nil {
			t.Fatal(err)
		}
		return record.Id
	}
	id := invite()
	testutil.CreateRecord(t, app, "invitations", map[string]any{
		"from": owner.Id, "recipientEmail": "late@example.com", "trip": trip.Id, "status": "open", "expiresOn": "2020-01-01 00:00:00.000Z",
	})
	testutil.CreateRecord(t, app, "invitations", map[string]any{
		"from": owner.Id, "recipientEmail": "no@example.com", "trip": trip.Id, "status": "rejected",
	})

	for name, who := range map[string]*core.Record{"owner": owner, "collaborator": collaborator} {
		response := client.Request(http.MethodGet, base, "", who)
		var got []map[string]any
		if err := json.Unmarshal(response.Body.Bytes(), &got); err != nil {
			t.Fatalf("%s: %d %v", name, response.Code, err)
		}
		if len(got) != 1 || got[0]["id"] != id || got[0]["recipientEmail"] != "invited@example.com" || got[0]["expiresOn"] == "" {
			t.Errorf("%s sees %v, want only the open invitation", name, got)
		}
		if _, there := got[0]["message"]; there {
			t.Errorf("%s sees the message to the person invited", name)
		}
	}

	refused := map[string]struct {
		who    *core.Record
		status int
	}{
		"traveller": {traveller, http.StatusForbidden}, "invited": {invited, http.StatusForbidden},
		"stranger": {stranger, http.StatusForbidden}, "anonymous": {nil, http.StatusUnauthorized},
	}
	for name, want := range refused {
		if got := client.Request(http.MethodGet, base, "", want.who); got.Code != want.status {
			t.Errorf("%s lists: %d, want %d", name, got.Code, want.status)
		}
		if got := client.Request(http.MethodDelete, base+"/"+id, "", want.who); got.Code != want.status {
			t.Errorf("%s cancels: %d, want %d", name, got.Code, want.status)
		}
	}
	// Through a trip of their own, someone reaches only its invitations
	if got := client.Request(http.MethodDelete, "/api/surmai/trip/"+strangerTrip.Id+"/invitations/"+id, "", stranger); got.Code != http.StatusNotFound {
		t.Errorf("cancelling through another trip: %d, want 404", got.Code)
	}

	if got := client.Request(http.MethodDelete, base+"/"+id, "", owner); got.Code != http.StatusNoContent {
		t.Fatalf("cancelling: %d", got.Code)
	}
	notice, err := app.FindFirstRecordByFilter("notifications", "userId = {:user} && kind = 'invitation'", map[string]any{"user": invited.Id})
	if err != nil || !notice.GetBool("read") {
		t.Errorf("the notice about a cancelled invitation still counts as new (%v)", err)
	}
	accept := func(id string) int {
		return client.Request(http.MethodPatch, "/api/collections/invitations/records/"+id, `{"status":"accepted"}`, invited).Code
	}
	if got := accept(id); got != http.StatusNotFound {
		t.Errorf("accepting a cancelled invitation: %d, want 404", got)
	}

	// The same person can be invited again. Once they accept, there is nothing to cancel.
	again := invite()
	if got := accept(again); got != http.StatusOK {
		t.Fatalf("accepting: %d", got)
	}
	if got := client.Request(http.MethodDelete, base+"/"+again, "", owner); got.Code != http.StatusNotFound {
		t.Errorf("cancelling an accepted invitation: %d, want 404", got.Code)
	}
}
