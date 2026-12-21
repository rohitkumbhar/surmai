package assistant_test

import (
	"backend/assistant"
	"backend/testutil"
	bt "backend/types"
	"strings"
	"testing"
)

// How each kind of timestamp the model might return is parsed and stored.
// Surmai stores local times as if they were UTC, so every value keeps the
// clock time the email gave, offset or not. The trip is in Paris, at +02:00
// in June, which a -06:00 offset contradicts.
func TestPlanTracesEachTimestamp(t *testing.T) {
	app := testutil.NewApp(t)
	user := testutil.CreateUser(t, app, "traveller@example.com")
	tripForBookings(t, app, user)

	cases := []struct {
		model, stored, shownAs, offset, flag string
	}{
		{"2026-06-02T14:30:00", "2026-06-02 14:30:00.000Z", "2026-06-02 14:30", "", ""},
		{"2026-06-02T14:30:00Z", "2026-06-02 14:30:00.000Z", "2026-06-02 14:30", "Z", ""},
		{"2026-06-02T14:30:00+00:00", "2026-06-02 14:30:00.000Z", "2026-06-02 14:30", "Z", ""},
		{"2026-06-02T14:30:00+02:00", "2026-06-02 14:30:00.000Z", "2026-06-02 14:30", "+02:00", assistant.FlagOffset},
		{"2026-06-02T14:30:00-0600", "2026-06-02 14:30:00.000Z", "2026-06-02 14:30", "-06:00", assistant.FlagZoneMismatch},
		{"2026-06-02", "2026-06-02 00:00:00.000Z", "2026-06-02 00:00", "", assistant.FlagDateOnly},
		{"2 June 2026 14:30", "", "", "", assistant.FlagUnparseable},
		{"", "", "", "", assistant.FlagMissing},
	}

	for _, c := range cases {
		plan := assistant.PlanActivity(assistant.ReadOnly(app), bookingEmail(), user, &bt.EmailActivityInfo{
			Name: "Louvre", StartDate: c.model, EndDate: "2026-06-03T10:00:00Z",
		})
		trace := plan.Timestamps[0]
		if trace.Stored != c.stored || trace.ShownAs != c.shownAs || trace.Offset != c.offset || trace.Flag != c.flag {
			t.Errorf("%q: stored %q shown %q offset %q flag %q, want %q %q %q %q",
				c.model, trace.Stored, trace.ShownAs, trace.Offset, trace.Flag, c.stored, c.shownAs, c.offset, c.flag)
		}
		if (c.flag == "" || c.flag == assistant.FlagDateOnly || c.flag == assistant.FlagOffset ||
			c.flag == assistant.FlagZoneMismatch) != plan.WouldSave {
			t.Errorf("%q: wouldSave = %v", c.model, plan.WouldSave)
		}
	}
}

// An offset that matches the booking's zone is confirmed, one that does not
// is pointed out, and both keep the clock time.
func TestPlanChecksOffsetsAgainstTheBookingsZone(t *testing.T) {
	app := testutil.NewApp(t)
	user := testutil.CreateUser(t, app, "traveller@example.com")
	tripForBookings(t, app, user)

	plan := assistant.PlanActivity(assistant.ReadOnly(app), bookingEmail(), user, &bt.EmailActivityInfo{
		Name: "Louvre", StartDate: "2026-06-02T14:30:00+02:00", EndDate: "2026-06-02T16:30:00-06:00",
	})
	start, end := plan.Timestamps[0], plan.Timestamps[1]
	if !strings.Contains(start.Message, "matches Europe/Paris") {
		t.Errorf("start message = %q", start.Message)
	}
	if end.Flag != assistant.FlagZoneMismatch || !strings.Contains(end.Message, "Europe/Paris is at +02:00") {
		t.Errorf("end = %s: %q", end.Flag, end.Message)
	}
}

// Issue 347: a booking imported with an offset keeps the time in the email,
// and gets its place's time zone.
func TestAnImportedTimeWithAnOffsetKeepsItsClockTime(t *testing.T) {
	app := testutil.NewApp(t)
	user := testutil.CreateUser(t, app, "traveller@example.com")
	tripForBookings(t, app, user)

	plan := assistant.PlanActivity(assistant.ReadOnly(app), bookingEmail(), user, &bt.EmailActivityInfo{
		Name: "Louvre", StartDate: "2026-06-02T14:30:00+02:00", EndDate: "2026-06-02T16:30:00+02:00",
	})
	if err := assistant.SaveBookingPlan(app, plan); err != nil {
		t.Fatal(err)
	}
	activity := onlyRecord(t, app, "activities")
	if got := activity.GetString("startDate"); got != "2026-06-02 14:30:00.000Z" {
		t.Errorf("startDate = %q, want the 14:30 in the email", got)
	}
	if got := activity.GetString("timezone"); got != "Europe/Paris" {
		t.Errorf("timezone = %q", got)
	}
}

// A plan is only built: nothing exists until it is saved.
func TestPlanSavesNothingUntilSaved(t *testing.T) {
	app := testutil.NewApp(t)
	user := testutil.CreateUser(t, app, "traveller@example.com")
	trip := tripForBookings(t, app, user)
	msg := bookingEmail()
	msg.Attachments = []bt.EmailAttachment{{Name: "ticket.pdf", FileType: "application/pdf", Content: []byte("%PDF")}}

	plan := assistant.PlanAccommodation(assistant.ReadOnly(app), msg, user, &bt.EmailHotelInfo{
		Name: "Hotel Rivoli", Type: "hotel", Address: "Paris, France",
		CheckInDate: "2026-06-02T15:00:00Z", CheckOutDate: "2026-06-05T11:00:00Z",
		Cost: bt.Cost{Value: 800, Currency: "EUR"},
	})
	if !plan.WouldSave || plan.Trip.TripId != trip.Id {
		t.Fatalf("plan = %+v", plan)
	}
	for _, collection := range []string{"lodgings", "trip_expenses", "trip_attachments"} {
		if count, _ := app.CountRecords(collection); count != 0 {
			t.Errorf("planning created %d %s", count, collection)
		}
	}

	if err := assistant.SaveBookingPlan(app, plan); err != nil {
		t.Fatal(err)
	}
	lodging := onlyRecord(t, app, "lodgings")
	attachment := onlyRecord(t, app, "trip_attachments")
	expense := onlyRecord(t, app, "trip_expenses")
	if lodging.GetString("expenseId") != expense.Id {
		t.Errorf("expenseId = %q, want %q", lodging.GetString("expenseId"), expense.Id)
	}
	if refs := lodging.GetStringSlice("attachmentReferences"); len(refs) != 1 || refs[0] != attachment.Id {
		t.Errorf("attachmentReferences = %v, want [%s]", refs, attachment.Id)
	}
	if lodging.GetString("metadata") == "" || lodging.GetString("metadata") == "null" {
		t.Error("the stay's metadata is missing")
	}
}

func TestSavingAPlanWithoutATripFails(t *testing.T) {
	app := testutil.NewApp(t)
	user := testutil.CreateUser(t, app, "traveller@example.com")

	plan := assistant.PlanParking(assistant.ReadOnly(app), bookingEmail(), user, &bt.EmailParkingInfo{
		StartTime: "2026-06-02T15:00:00Z", EndTime: "2026-06-05T11:00:00Z",
	})
	if plan.WouldSave || plan.Trip.Found {
		t.Fatalf("a booking outside any trip would be saved: %+v", plan.Trip)
	}
	if err := assistant.SaveBookingPlan(app, plan); err == nil {
		t.Error("saving a plan with no trip did not fail")
	}
	if count, _ := app.CountRecords("transportations"); count != 0 {
		t.Errorf("saved %d transportations", count)
	}
}
