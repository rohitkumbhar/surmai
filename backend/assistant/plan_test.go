package assistant_test

import (
	"backend/assistant"
	"backend/testutil"
	bt "backend/types"
	"testing"
)

// How each kind of timestamp the model might return is parsed and stored.
// Surmai stores local times as if they were UTC, so only a value without an
// offset, or with Z, keeps the time the email gave.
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
		{"2026-06-02T14:30:00+02:00", "2026-06-02 12:30:00.000Z", "2026-06-02 12:30", "+02:00", assistant.FlagOffset},
		{"2026-06-02T14:30:00-0600", "2026-06-02 20:30:00.000Z", "2026-06-02 20:30", "-06:00", assistant.FlagOffset},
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
		if (c.flag == "" || c.flag == assistant.FlagDateOnly || c.flag == assistant.FlagOffset) != plan.WouldSave {
			t.Errorf("%q: wouldSave = %v", c.model, plan.WouldSave)
		}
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
	if !plan.WouldSave || plan.Trip.TripId != trip.Id || len(plan.Records) != 3 {
		t.Fatalf("plan = %+v", plan)
	}
	if place := plan.Records[2].Fields["metadata"]; place == nil {
		t.Error("the stay's metadata is missing")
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
