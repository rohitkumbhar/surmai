package assistant

import (
	"backend/assistant/email"
	"backend/notices"
	bt "backend/types"
	"fmt"
	"strings"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// failingFor is how long an email has to have been unreadable before its
// sender is told. The import tries again every 15 minutes, and most failures,
// such as a model that is busy, are over by the next one.
const failingFor = time.Hour

// importOutcome is what came of the bookings in one email.
type importOutcome struct {
	trips     []*importedTrip
	unmatched []*BookingPlan
	unsaved   int
}

type importedTrip struct {
	id, name string
	count    int
}

func (outcome *importOutcome) imported(id, name string) {
	for _, trip := range outcome.trips {
		if trip.id == id {
			trip.count++
			return
		}
	}
	outcome.trips = append(outcome.trips, &importedTrip{id: id, name: name, count: 1})
}

// notify tells the sender what came of their email. The sender's address can
// be forged, but what is said goes to the user it belongs to, who then learns
// of an import they did not ask for.
func (outcome *importOutcome) notify(app core.App, msg *bt.Email, user *core.Record, dedicated bool) {
	for _, trip := range outcome.trips {
		notices.Tell(app, user.Id, notices.Notice{
			Kind:    notices.BookingsImported,
			Subject: fmt.Sprintf("%s added to %s", bookings(trip.count), trip.name),
			Text:    "From an email you sent to Surmai.",
			Data:    map[string]any{"count": trip.count, "trip": trip.name, notices.EmailSubject: msg.Subject},
			Link:    "/trips/" + trip.id,
		})
	}
	if count := len(outcome.unmatched); count > 0 {
		data := map[string]any{"count": count, notices.EmailSubject: msg.Subject}
		text := "None of your trips covers their dates. Add the trip, then send the email again."
		if start, end := daysOf(outcome.unmatched); start != "" {
			data["start"], data["end"] = start, end
			text = fmt.Sprintf("None of your trips covers %s to %s. Add the trip, then send the email again.", start, end)
		}
		notices.Tell(app, user.Id, notices.Notice{
			Kind:    notices.BookingsUnmatched,
			Subject: fmt.Sprintf("No trip found for %s", bookings(count)),
			Text:    text,
			Data:    data,
		})
	}
	if outcome.unsaved > 0 {
		notices.Tell(app, user.Id, notices.Notice{
			Kind:    notices.BookingsUnsaved,
			Subject: fmt.Sprintf("%s could not be saved", bookings(outcome.unsaved)),
			Text:    "Something went wrong with an email you sent to Surmai. Add them by hand.",
			Data:    map[string]any{"count": outcome.unsaved, notices.EmailSubject: msg.Subject},
		})
	}
	if len(outcome.trips) == 0 && len(outcome.unmatched) == 0 && outcome.unsaved == 0 && dedicated {
		notices.Tell(app, user.Id, notices.Notice{
			Kind:    notices.ImportEmpty,
			Subject: "No booking found in your email",
			Text:    "Nothing was added to your trips.",
			Data:    map[string]any{notices.EmailSubject: msg.Subject},
		})
	}
}

// notifyFailure tells the sender, once, about an email that cannot be read.
func notifyFailure(app core.App, msg *bt.Email, user *core.Record, now time.Time) {
	if !msg.Date.IsZero() && now.Sub(msg.Date) < failingFor {
		return
	}
	id := msg.MessageId
	if id == "" {
		id = fmt.Sprint(msg.Uid)
	}
	key := []rune("import-failed-" + id)
	notices.Tell(app, user.Id, notices.Notice{
		Kind:    notices.ImportFailed,
		Subject: "An email could not be read",
		Text:    "Its bookings are not on your trips yet. Surmai keeps trying.",
		Data:    map[string]any{notices.EmailSubject: msg.Subject},
		Key:     string(key[:min(len(key), 200)]),
	})
}

func bookings(count int) string {
	if count == 1 {
		return "1 booking"
	}
	return fmt.Sprintf("%d bookings", count)
}

// daysOf returns the first and the last day of the bookings, or nothing when
// none of them has a day that could be read.
func daysOf(plans []*BookingPlan) (string, string) {
	start, end := "", ""
	for _, plan := range plans {
		for _, trace := range plan.Timestamps {
			if len(trace.Stored) < len(time.DateOnly) {
				continue
			}
			day := trace.Stored[:len(time.DateOnly)]
			if start == "" || day < start {
				start = day
			}
			if day > end {
				end = day
			}
		}
	}
	return start, end
}

// dedicatedMailbox reports whether the mailbox is there for bookings. In
// someone's own inbox most emails between the people here are no bookings,
// and telling them so for each one would be a nuisance.
func dedicatedMailbox(app core.App, config *bt.EmailSyncConfig) bool {
	if strings.TrimSpace(config.FilterEmailAddress) != "" {
		return true
	}
	_, err := app.FindAuthRecordByEmail("users", config.ImapUser)
	return err != nil
}

// importEmail imports the bookings of one email and reports whether it is
// dealt with. An email that could not be read is tried again.
func importEmail(app core.App, msg *bt.Email, user *core.Record, dedicated bool, now time.Time) bool {
	emailInfo, err := email.ExtractEmailInfo(app, msg)
	if err != nil {
		app.Logger().Error(fmt.Sprintf("Could not extract info from email: %v", err))
		if dedicated {
			notifyFailure(app, msg, user, now)
		}
		return false
	}

	if emailInfo.Category == email.ExpenseReceipt {
		app.Logger().Debug("Processing expense receipt")
	}
	outcome := &importOutcome{}
	for _, plan := range PlanEmailBookings(app, msg, user, emailInfo) {
		switch {
		case plan.trip == nil:
			outcome.unmatched = append(outcome.unmatched, plan)
		case outcome.unsaved > 0:
			// a failed save stops the rest, as the importers always have
			outcome.unsaved++
		default:
			if err := SaveBookingPlan(app, plan); err != nil {
				app.Logger().Error("Could not save a booking from an email", "kind", plan.Kind, "error", err)
				outcome.unsaved++
				continue
			}
			outcome.imported(plan.trip.Id, plan.trip.Name)
		}
	}
	outcome.notify(app, msg, user, dedicated)
	return true
}
