package hooks_test

import (
	"backend/testutil"
	"net/http"
	"testing"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tests"
)

func noticesOf(t testing.TB, app *tests.TestApp, user *core.Record) []*core.Record {
	t.Helper()
	records, err := app.FindRecordsByFilter("notifications", "userId = {:user}", "created", 0, 0, map[string]any{"user": user.Id})
	if err != nil {
		t.Fatal(err)
	}
	return records
}

func TestInvitationsNotifyBothSides(t *testing.T) {
	for answer, want := range map[string]struct{ kind, subject string }{
		"accepted": {"invitation_accepted", "Bea joined Paris in June"},
		"rejected": {"invitation_declined", "Bea declined your invitation"},
	} {
		t.Run(answer, func(t *testing.T) {
			app := testutil.NewApp(t)
			owner, invitee := testutil.CreateUser(t, app, "owner@example.com"), testutil.CreateUser(t, app, "invitee@example.com")
			owner.Set("name", "Ada")
			invitee.Set("name", "Bea")
			for _, user := range []*core.Record{owner, invitee} {
				if err := app.Save(user); err != nil {
					t.Fatal(err)
				}
			}
			trip := testutil.CreateTrip(t, app, owner, map[string]any{"name": "Paris in June"})
			client := testutil.NewClient(t, app)
			client.Request(http.MethodPost, "/api/collections/invitations/records", inviteBody("invitee@example.com", trip.Id), owner)
			invitation := invitationFor(t, app, "invitee@example.com")

			got := noticesOf(t, app, invitee)
			if len(got) != 1 || got[0].GetString("kind") != "invitation" || got[0].GetString("subject") != "Ada invited you to a trip" ||
				got[0].GetString("link") != "/invitations" || got[0].GetBool("read") {
				t.Fatalf("the invitee has %d notifications, %v", len(got), got)
			}
			// It goes when the invitation does
			if got[0].GetString("expiry") != invitation.GetString("expiresOn") {
				t.Errorf("expiry = %q, want %q", got[0].GetString("expiry"), invitation.GetString("expiresOn"))
			}
			if len(noticesOf(t, app, owner)) != 0 {
				t.Error("the sender is notified of their own invitation")
			}

			response := client.Request(http.MethodPatch, "/api/collections/invitations/records/"+invitation.Id, `{"status":"`+answer+`"}`, invitee)
			if response.Code != http.StatusOK {
				t.Fatalf("answering: %d", response.Code)
			}
			back := noticesOf(t, app, owner)
			if len(back) != 1 || back[0].GetString("kind") != want.kind || back[0].GetString("subject") != want.subject ||
				back[0].GetString("link") != "/trips/"+trip.Id {
				t.Errorf("the sender has %d notifications, %v", len(back), back)
			}
			if got := noticesOf(t, app, invitee); len(got) != 1 || !got[0].GetBool("read") {
				t.Error("the invitation still counts as new after it was answered")
			}
		})
	}
}

func TestInvitingSomeoneWithoutAnAccountStillWorks(t *testing.T) {
	app := testutil.NewApp(t)
	owner := testutil.CreateUser(t, app, "owner@example.com")
	trip := testutil.CreateTrip(t, app, owner, nil)
	response := testutil.NewClient(t, app).Request(http.MethodPost, "/api/collections/invitations/records", inviteBody("new@example.com", trip.Id), owner)
	if response.Code != http.StatusOK || len(app.TestMailer.Messages()) != 1 {
		t.Errorf("status %d, %d emails", response.Code, len(app.TestMailer.Messages()))
	}
	if count, _ := app.CountRecords("notifications"); count != 0 {
		t.Errorf("%d notifications, want none", count)
	}
}

// The app sends invitations in lower case, whatever the account has.
func TestAnEmailWithCapitalsIsInvitedAndCanAnswer(t *testing.T) {
	app := testutil.NewApp(t)
	owner, invitee := testutil.CreateUser(t, app, "owner@example.com"), testutil.CreateUser(t, app, "Bea.Smith@Example.com")
	stranger := testutil.CreateUser(t, app, "stranger@example.com")
	trip := testutil.CreateTrip(t, app, owner, nil)
	client := testutil.NewClient(t, app)
	client.Request(http.MethodPost, "/api/collections/invitations/records", inviteBody("bea.smith@example.com", trip.Id), owner)
	if got := noticesOf(t, app, invitee); len(got) != 1 {
		t.Errorf("%d notifications, want 1", len(got))
	}

	answer := func(user *core.Record) int {
		path := "/api/collections/invitations/records/" + invitationFor(t, app, "bea.smith@example.com").Id
		return client.Request(http.MethodPatch, path, `{"status":"accepted"}`, user).Code
	}
	if got := answer(stranger); got == http.StatusOK {
		t.Error("someone else accepted the invitation")
	}
	if got := answer(invitee); got != http.StatusOK {
		t.Errorf("accepting: %d", got)
	}
}
