package assistant_test

import (
	"backend/assistant"
	"backend/testutil"
	bt "backend/types"
	"encoding/json"
	"fmt"
	"strings"
	"testing"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

func hotel(name, checkIn, checkOut string) string {
	return fmt.Sprintf(`{"name":%q,"type":"hotel","address":"Paris","check_in_date":%q,"check_out_date":%q}`, name, checkIn, checkOut)
}

func hotels(entries ...string) string {
	return `{"category":"hotel_reservation","hotels":[` + strings.Join(entries, ",") + `]}`
}

// said lists the user's notifications as "kind: subject".
func said(t testing.TB, app core.App, user *core.Record) ([]string, []*core.Record) {
	t.Helper()
	records, err := app.FindRecordsByFilter("notifications", "userId = {:user}", "created", 0, 0, map[string]any{"user": user.Id})
	if err != nil {
		t.Fatal(err)
	}
	lines := []string{}
	for _, record := range records {
		lines = append(lines, record.GetString("kind")+": "+record.GetString("subject"))
	}
	return lines, records
}

func TestImportTellsTheSenderWhatCameOfTheirEmail(t *testing.T) {
	inTrip, outside := hotel("Rivoli", "2026-06-02T15:00:00Z", "2026-06-05T11:00:00Z"), hotel("Tokyo Inn", "2027-02-03T15:00:00Z", "2027-02-05T11:00:00Z")
	cases := map[string]struct {
		answer    string
		dedicated bool
		handled   bool
		want      []string
	}{
		"a booking":                          {hotels(inTrip), false, true, []string{"bookings_imported: 1 booking added to Paris in June"}},
		"two for one trip":                   {hotels(inTrip, inTrip), true, true, []string{"bookings_imported: 2 bookings added to Paris in June"}},
		"one without a trip":                 {hotels(inTrip, outside), true, true, []string{"bookings_imported: 1 booking added to Paris in June", "bookings_unmatched: No trip found for 1 booking"}},
		"no booking":                         {`{"category":"unknown"}`, true, true, []string{"import_empty: No booking found in your email"}},
		"no booking, in someone's own inbox": {`{"category":"unknown"}`, false, true, nil},
		"an answer that cannot be read":      {`nonsense`, true, false, []string{"import_failed: An email could not be read"}},
		"the same in someone's own inbox":    {`nonsense`, false, false, nil},
	}
	for name, tc := range cases {
		t.Run(name, func(t *testing.T) {
			app := testutil.NewApp(t)
			user := testutil.CreateUser(t, app, "traveller@example.com")
			tripForBookings(t, app, user)
			testutil.StubAI(t, app, tc.answer)

			msg := bookingEmail()
			msg.Subject = "Your booking HX7-SECRET"
			if handled := assistant.ImportEmail(app, msg, user, tc.dedicated, time.Now()); handled != tc.handled {
				t.Errorf("handled = %v, want %v", handled, tc.handled)
			}
			lines, records := said(t, app, user)
			if strings.Join(lines, "\n") != strings.Join(tc.want, "\n") {
				t.Fatalf("got  %q\nwant %q", lines, tc.want)
			}
			for _, record := range records {
				// Shown on a locked screen, so the email's subject is only in the data
				if text := record.GetString("subject") + record.GetString("text"); strings.Contains(text, "SECRET") {
					t.Errorf("the text has the email's subject in it: %q", text)
				}
				var data map[string]any
				_ = json.Unmarshal([]byte(record.GetString("data")), &data)
				if data["email"] != msg.Subject {
					t.Errorf("data = %v", data)
				}
				if record.GetString("kind") == "bookings_unmatched" && (data["start"] != "2027-02-03" || data["end"] != "2027-02-05") {
					t.Errorf("the days looked for are %v to %v", data["start"], data["end"])
				}
			}
		})
	}
}

func TestAFailingImportIsMentionedOnceAndNotAtFirst(t *testing.T) {
	app := testutil.NewApp(t)
	user := testutil.CreateUser(t, app, "traveller@example.com")
	testutil.StubAI(t, app, "nonsense")
	msg := &bt.Email{MessageId: "m1", Subject: "Booking", TextBody: "x", Date: time.Date(2026, 6, 1, 9, 0, 0, 0, time.UTC)}

	for _, step := range []struct {
		after time.Duration
		want  int
	}{{time.Minute, 0}, {45 * time.Minute, 0}, {61 * time.Minute, 1}, {76 * time.Minute, 1}, {48 * time.Hour, 1}} {
		assistant.ImportEmail(app, msg, user, true, msg.Date.Add(step.after))
		if lines, _ := said(t, app, user); len(lines) != step.want {
			t.Errorf("%s after it was sent there are %d notifications, want %d", step.after, len(lines), step.want)
		}
	}

	another := *msg
	another.MessageId = "m2"
	assistant.ImportEmail(app, &another, user, true, msg.Date.Add(3*time.Hour))
	if lines, _ := said(t, app, user); len(lines) != 2 {
		t.Errorf("another email that fails is not mentioned: %q", lines)
	}
}

func TestABookingThatCannotBeSavedIsMentioned(t *testing.T) {
	app := testutil.NewApp(t)
	user := testutil.CreateUser(t, app, "traveller@example.com")
	tripForBookings(t, app, user)
	stay := func(name string) string { return hotel(name, "2026-06-02T15:00:00Z", "2026-06-05T11:00:00Z") }
	testutil.StubAI(t, app, hotels(stay("Good"), stay("Broken"), stay("After")))
	app.OnRecordCreate("lodgings").BindFunc(func(e *core.RecordEvent) error {
		if e.Record.GetString("name") == "Broken" {
			return fmt.Errorf("the disk is full")
		}
		return e.Next()
	})

	if !assistant.ImportEmail(app, bookingEmail(), user, true, time.Now()) {
		t.Error("the email would be imported again, and the first booking with it")
	}
	lines, _ := said(t, app, user)
	want := []string{"bookings_imported: 1 booking added to Paris in June", "bookings_unsaved: 2 bookings could not be saved"}
	if strings.Join(lines, "\n") != strings.Join(want, "\n") {
		t.Errorf("got  %q\nwant %q", lines, want)
	}
}

func TestDedicatedMailbox(t *testing.T) {
	app := testutil.NewApp(t)
	testutil.CreateUser(t, app, "owner@example.com")
	for config, want := range map[bt.EmailSyncConfig]bool{
		{ImapUser: "bookings@example.com"}:                                             true,
		{ImapUser: "owner@example.com"}:                                                false,
		{ImapUser: "owner@example.com", FilterEmailAddress: "owner+trips@example.com"}: true,
	} {
		if got := assistant.DedicatedMailbox(app, &config); got != want {
			t.Errorf("%+v: %v, want %v", config, got, want)
		}
	}
}
