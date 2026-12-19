package hooks_test

import (
	"backend/testutil"
	"fmt"
	"net/http"
	"strings"
	"testing"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tests"
)

// inviteBody is what the UI sends: only the recipient, message and trip. The
// sender, status, expiry and metadata are filled in by the hook.
func inviteBody(email, tripId string) string {
	return fmt.Sprintf(`{"recipientEmail":%q,"message":"Join my trip","trip":%q}`, email, tripId)
}

func invitationFor(t testing.TB, app *tests.TestApp, email string) *core.Record {
	t.Helper()

	record, err := app.FindFirstRecordByData("invitations", "recipientEmail", email)
	if err != nil {
		t.Fatalf("no invitation for %s: %v", email, err)
	}
	return record
}

func TestCreateTripCollaborationInvitation(t *testing.T) {
	app := testutil.NewApp(t)
	owner := testutil.CreateUser(t, app, "owner@example.com")
	invitee := testutil.CreateUser(t, app, "invitee@example.com")
	trip := testutil.CreateTrip(t, app, owner, map[string]any{"name": "Paris in June"})

	client := testutil.NewClient(t, app)
	recorder := client.Request(http.MethodPost, "/api/collections/invitations/records",
		inviteBody("invitee@example.com", trip.Id), owner)

	if recorder.Code != http.StatusOK {
		t.Fatalf("status = %d: %s", recorder.Code, testutil.Body(t, recorder))
	}

	invitation := invitationFor(t, app, "invitee@example.com")
	if got := invitation.GetString("from"); got != owner.Id {
		t.Errorf("from = %q, want the sender %q", got, owner.Id)
	}
	if got := invitation.GetString("status"); got != "open" {
		t.Errorf("status = %q, want open", got)
	}
	if invitation.GetDateTime("expiresOn").IsZero() {
		t.Error("expiresOn was not set")
	}
	// the cleanup job compares this against a types.DateTime, so it has to be
	// stored in the canonical format rather than Go's default time layout
	if raw := invitation.GetString("expiresOn"); !strings.HasSuffix(raw, "Z") || strings.Contains(raw, "+") {
		t.Errorf("expiresOn = %q, want the canonical stored format", raw)
	}

	// the metadata lets the recipient see what they were invited to without
	// being able to read the trip yet
	var metadata struct {
		Trip struct {
			Name      string `json:"name"`
			StartDate string `json:"startDate"`
		} `json:"trip"`
		Sender struct {
			Name string `json:"name"`
		} `json:"sender"`
	}
	if err := invitation.UnmarshalJSONField("metadata", &metadata); err != nil {
		t.Fatal(err)
	}
	if metadata.Trip.Name != "Paris in June" {
		t.Errorf("metadata trip name = %q, want Paris in June", metadata.Trip.Name)
	}
	if metadata.Trip.StartDate == "" {
		t.Error("metadata does not carry the trip dates")
	}
	if metadata.Sender.Name != owner.GetString("name") {
		t.Errorf("metadata sender = %q, want %q", metadata.Sender.Name, owner.GetString("name"))
	}

	if len(app.TestMailer.Messages()) != 1 {
		t.Fatalf("sent %d emails, want 1", len(app.TestMailer.Messages()))
	}
	sent := app.TestMailer.LastMessage()
	if len(sent.To) != 1 || sent.To[0].Address != invitee.Email() {
		t.Errorf("email went to %v, want the invitee", sent.To)
	}
}

func TestCreateTripCollaborationInvitationRequiresEditAccess(t *testing.T) {
	app := testutil.NewApp(t)
	owner := testutil.CreateUser(t, app, "owner@example.com")
	stranger := testutil.CreateUser(t, app, "stranger@example.com")
	trip := testutil.CreateTrip(t, app, owner, nil)

	client := testutil.NewClient(t, app)

	for name, actor := range map[string]*core.Record{"a stranger": stranger, "anonymous": nil} {
		t.Run(name, func(t *testing.T) {
			recorder := client.Request(http.MethodPost, "/api/collections/invitations/records",
				inviteBody("invitee@example.com", trip.Id), actor)

			if recorder.Code == http.StatusOK {
				t.Errorf("status = %d, want the request to be refused", recorder.Code)
			}
			count, _ := app.CountRecords("invitations")
			if count != 0 {
				t.Errorf("stored %d invitations, want none", count)
			}
			if len(app.TestMailer.Messages()) != 0 {
				t.Errorf("sent %d emails, want none", len(app.TestMailer.Messages()))
			}
		})
	}
}

// Inviting the same person twice must not pile up invitations or emails.
func TestCreateTripCollaborationInvitationIgnoresDuplicates(t *testing.T) {
	app := testutil.NewApp(t)
	owner := testutil.CreateUser(t, app, "owner@example.com")
	testutil.CreateUser(t, app, "invitee@example.com")
	trip := testutil.CreateTrip(t, app, owner, nil)

	client := testutil.NewClient(t, app)
	body := inviteBody("invitee@example.com", trip.Id)

	for i := 0; i < 2; i++ {
		if recorder := client.Request(http.MethodPost, "/api/collections/invitations/records", body, owner); recorder.Code != http.StatusOK {
			t.Fatalf("invitation %d returned %d: %s", i+1, recorder.Code, testutil.Body(t, recorder))
		}
	}

	count, _ := app.CountRecords("invitations")
	if count != 1 {
		t.Errorf("stored %d invitations, want 1", count)
	}
	if got := len(app.TestMailer.Messages()); got != 1 {
		t.Errorf("sent %d emails, want 1", got)
	}
}

func TestAcceptingAnInvitationAddsTheCollaborator(t *testing.T) {
	app := testutil.NewApp(t)
	owner := testutil.CreateUser(t, app, "owner@example.com")
	invitee := testutil.CreateUser(t, app, "invitee@example.com")
	trip := testutil.CreateTrip(t, app, owner, nil)

	client := testutil.NewClient(t, app)
	if recorder := client.Request(http.MethodPost, "/api/collections/invitations/records",
		inviteBody("invitee@example.com", trip.Id), owner); recorder.Code != http.StatusOK {
		t.Fatalf("could not create the invitation: %s", testutil.Body(t, recorder))
	}
	invitation := invitationFor(t, app, "invitee@example.com")

	recorder := client.Request(http.MethodPatch, "/api/collections/invitations/records/"+invitation.Id,
		`{"status":"accepted"}`, invitee)
	if recorder.Code != http.StatusOK {
		t.Fatalf("accepting returned %d: %s", recorder.Code, testutil.Body(t, recorder))
	}

	reloaded, err := app.FindRecordById("trips", trip.Id)
	if err != nil {
		t.Fatal(err)
	}
	collaborators := reloaded.GetStringSlice("collaborators")
	if len(collaborators) != 1 || collaborators[0] != invitee.Id {
		t.Errorf("collaborators = %v, want [%s]", collaborators, invitee.Id)
	}
}

func TestRejectingAnInvitationLeavesTheTripAlone(t *testing.T) {
	app := testutil.NewApp(t)
	owner := testutil.CreateUser(t, app, "owner@example.com")
	invitee := testutil.CreateUser(t, app, "invitee@example.com")
	trip := testutil.CreateTrip(t, app, owner, nil)

	client := testutil.NewClient(t, app)
	client.Request(http.MethodPost, "/api/collections/invitations/records", inviteBody("invitee@example.com", trip.Id), owner)
	invitation := invitationFor(t, app, "invitee@example.com")

	recorder := client.Request(http.MethodPatch, "/api/collections/invitations/records/"+invitation.Id,
		`{"status":"rejected"}`, invitee)
	if recorder.Code != http.StatusOK {
		t.Fatalf("rejecting returned %d: %s", recorder.Code, testutil.Body(t, recorder))
	}

	reloaded, _ := app.FindRecordById("trips", trip.Id)
	if collaborators := reloaded.GetStringSlice("collaborators"); len(collaborators) != 0 {
		t.Errorf("collaborators = %v, want none", collaborators)
	}
}

// Only the person an invitation was sent to may act on it.
func TestOnlyTheRecipientCanAnswerAnInvitation(t *testing.T) {
	app := testutil.NewApp(t)
	owner := testutil.CreateUser(t, app, "owner@example.com")
	testutil.CreateUser(t, app, "invitee@example.com")
	stranger := testutil.CreateUser(t, app, "stranger@example.com")
	trip := testutil.CreateTrip(t, app, owner, nil)

	client := testutil.NewClient(t, app)
	client.Request(http.MethodPost, "/api/collections/invitations/records", inviteBody("invitee@example.com", trip.Id), owner)
	invitation := invitationFor(t, app, "invitee@example.com")

	for name, actor := range map[string]*core.Record{"the sender": owner, "a stranger": stranger, "anonymous": nil} {
		t.Run(name, func(t *testing.T) {
			recorder := client.Request(http.MethodPatch, "/api/collections/invitations/records/"+invitation.Id,
				`{"status":"accepted"}`, actor)
			if recorder.Code == http.StatusOK {
				t.Errorf("status = %d, want the request to be refused", recorder.Code)
			}

			reloaded, _ := app.FindRecordById("trips", trip.Id)
			if collaborators := reloaded.GetStringSlice("collaborators"); len(collaborators) != 0 {
				t.Errorf("collaborators = %v, want none", collaborators)
			}
		})
	}
}

// invite sends an invitation from the owner and returns the stored record.
func invite(t testing.TB, app *tests.TestApp, owner *core.Record, email, tripId string) *core.Record {
	t.Helper()

	recorder := testutil.NewClient(t, app).Request(http.MethodPost, "/api/collections/invitations/records",
		inviteBody(email, tripId), owner)
	if recorder.Code != http.StatusOK {
		t.Fatalf("could not create the invitation: %s", testutil.Body(t, recorder))
	}
	return invitationFor(t, app, email)
}

func answer(t testing.TB, app *tests.TestApp, invitation, actor *core.Record, body string) int {
	t.Helper()

	return testutil.NewClient(t, app).Request(http.MethodPatch,
		"/api/collections/invitations/records/"+invitation.Id, body, actor).Code
}

func collaboratorsOf(t testing.TB, app *tests.TestApp, trip *core.Record) []string {
	t.Helper()

	reloaded, err := app.FindRecordById("trips", trip.Id)
	if err != nil {
		t.Fatal(err)
	}
	return reloaded.GetStringSlice("collaborators")
}

// GHSA-rjmm-488v-g6fj: anybody can invite themselves to a trip of their own, so
// an invitation that can be pointed elsewhere gives access to any trip.
func TestAnInvitationCannotBeMovedToAnotherTrip(t *testing.T) {
	app := testutil.NewApp(t)
	victim := testutil.CreateUser(t, app, "victim@example.com")
	attacker := testutil.CreateUser(t, app, "attacker@example.com")
	private := testutil.CreateTrip(t, app, victim, nil)
	own := testutil.CreateTrip(t, app, attacker, nil)
	invitation := invite(t, app, attacker, "attacker@example.com", own.Id)

	assertUntouched := func(t *testing.T) {
		t.Helper()
		if got := collaboratorsOf(t, app, private); len(got) != 0 {
			t.Errorf("collaborators of the private trip = %v, want none", got)
		}
		if got := invitationFor(t, app, "attacker@example.com").GetString("trip"); got != own.Id {
			t.Errorf("invitation trip = %q, want %q", got, own.Id)
		}
	}

	for name, body := range map[string]string{
		"while accepting":  fmt.Sprintf(`{"status":"accepted","trip":%q}`, private.Id),
		"before accepting": fmt.Sprintf(`{"trip":%q}`, private.Id),
	} {
		t.Run(name, func(t *testing.T) {
			if code := answer(t, app, invitation, attacker, body); code != http.StatusBadRequest {
				t.Errorf("status = %d, want 400", code)
			}
			assertUntouched(t)
		})
	}

	t.Run("in a batch request", func(t *testing.T) {
		body := fmt.Sprintf(`{"requests":[{"method":"PATCH","url":"/api/collections/invitations/records/%s",`+
			`"body":{"status":"accepted","trip":%q}}]}`, invitation.Id, private.Id)
		recorder := testutil.NewClient(t, app).Request(http.MethodPost, "/api/batch", body, attacker)
		if recorder.Code != http.StatusBadRequest {
			t.Errorf("status = %d, want 400", recorder.Code)
		}
		assertUntouched(t)
	})
}

func TestOnlyTheStatusOfAnInvitationCanBeChanged(t *testing.T) {
	app := testutil.NewApp(t)
	owner := testutil.CreateUser(t, app, "owner@example.com")
	invitee := testutil.CreateUser(t, app, "invitee@example.com")
	trip := testutil.CreateTrip(t, app, owner, nil)
	invitation := invite(t, app, owner, "invitee@example.com", trip.Id)

	for name, body := range map[string]string{
		"recipient": `{"status":"accepted","recipientEmail":"other@example.com"}`,
		"sender":    fmt.Sprintf(`{"status":"accepted","from":%q}`, invitee.Id),
		"expiry":    `{"status":"accepted","expiresOn":"2999-01-01 00:00:00.000Z"}`,
		"metadata":  `{"status":"accepted","metadata":{"trip":{"name":"x"}}}`,
		"message":   `{"status":"accepted","message":"x"}`,
	} {
		t.Run(name, func(t *testing.T) {
			if code := answer(t, app, invitation, invitee, body); code != http.StatusBadRequest {
				t.Errorf("status = %d, want 400", code)
			}
			if got := collaboratorsOf(t, app, trip); len(got) != 0 {
				t.Errorf("collaborators = %v, want none", got)
			}
		})
	}
}

func TestARemovedCollaboratorCannotAcceptTheSameInvitationAgain(t *testing.T) {
	app := testutil.NewApp(t)
	owner := testutil.CreateUser(t, app, "owner@example.com")
	invitee := testutil.CreateUser(t, app, "invitee@example.com")
	trip := testutil.CreateTrip(t, app, owner, nil)
	invitation := invite(t, app, owner, "invitee@example.com", trip.Id)

	if code := answer(t, app, invitation, invitee, `{"status":"accepted"}`); code != http.StatusOK {
		t.Fatalf("accepting returned %d", code)
	}
	reloaded, err := app.FindRecordById("trips", trip.Id)
	if err != nil {
		t.Fatal(err)
	}
	reloaded.Set("collaborators", []string{})
	if err := app.Save(reloaded); err != nil {
		t.Fatal(err)
	}

	if code := answer(t, app, invitation, invitee, `{"status":"accepted"}`); code != http.StatusBadRequest {
		t.Errorf("status = %d, want 400", code)
	}
	if got := collaboratorsOf(t, app, trip); len(got) != 0 {
		t.Errorf("collaborators = %v, want none", got)
	}
}

func TestOnlyAnOpenAndCurrentInvitationCanBeAnswered(t *testing.T) {
	for name, fields := range map[string]map[string]any{
		"rejected":       {"status": "rejected"},
		"marked expired": {"status": "expired"},
		// the cleanup job only runs hourly
		"past its expiry": {"expiresOn": testutil.Ago(time.Minute)},
	} {
		t.Run(name, func(t *testing.T) {
			app := testutil.NewApp(t)
			owner := testutil.CreateUser(t, app, "owner@example.com")
			invitee := testutil.CreateUser(t, app, "invitee@example.com")
			trip := testutil.CreateTrip(t, app, owner, nil)
			invitation := invite(t, app, owner, "invitee@example.com", trip.Id)
			for field, value := range fields {
				invitation.Set(field, value)
			}
			if err := app.Save(invitation); err != nil {
				t.Fatal(err)
			}

			if code := answer(t, app, invitation, invitee, `{"status":"accepted"}`); code != http.StatusBadRequest {
				t.Errorf("status = %d, want 400", code)
			}
			if got := collaboratorsOf(t, app, trip); len(got) != 0 {
				t.Errorf("collaborators = %v, want none", got)
			}
		})
	}
}
