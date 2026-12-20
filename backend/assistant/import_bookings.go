package assistant

import (
	"backend/assistant/email"
	bt "backend/types"
	"fmt"
	"strings"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

func ImportBookingsFromEmails(app core.App) error {

	emails, err := email.FetchUnreadEmails(app)
	if err != nil {
		return err
	}

	for _, msg := range emails {

		user, usrErr := app.FindAuthRecordByEmail("users", msg.From)
		if usrErr != nil {
			app.Logger().Debug(fmt.Sprintf("Cannot lookup user with email %s: %v", msg.From, err))
			continue
		}

		emailInfo, emailErr := email.ExtractEmailInfo(app, &msg)
		if emailErr != nil {
			app.Logger().Error(fmt.Sprintf("Could not extract info from email: %v", emailErr))
			continue
		}

		if emailInfo.Category == email.ExpenseReceipt {
			app.Logger().Debug("Processing expense receipt")
		}
		for _, plan := range PlanEmailBookings(app, &msg, user, emailInfo) {
			if plan.trip == nil {
				continue
			}
			if saveErr := SaveBookingPlan(app, plan); saveErr != nil {
				break
			}
		}

		err = email.MarkEmailAsRead(app, &msg)
		if err != nil {
			app.Logger().Error(fmt.Sprintf("Could not mark email as read: %v", err))
			continue
		}
	}

	return nil
}

// PlanEmailBookings plans the import of the bookings of the email's category.
// Bookings the model listed under another category are not imported.
func PlanEmailBookings(app Reader, msg *bt.Email, user *core.Record, emailInfo *bt.EmailScanResult) []*BookingPlan {
	plans := []*BookingPlan{}
	add := func(plan *BookingPlan) { plans = append(plans, plan) }

	switch emailInfo.Category {
	case email.FlightReservation:
		for _, flight := range emailInfo.Flights {
			add(PlanFlight(app, msg, user, flight))
		}
	case email.GenericTransportation:
		for _, transportation := range emailInfo.Transportations {
			add(PlanTransportation(app, msg, user, transportation))
		}
	case email.CarRentalReservation:
		for _, rental := range emailInfo.Rentals {
			add(PlanCarRental(app, msg, user, rental))
		}
	case email.AccommodationReservation:
		for _, hotel := range emailInfo.Hotels {
			add(PlanAccommodation(app, msg, user, hotel))
		}
	case email.ActivityReservation:
		for _, activity := range emailInfo.Activities {
			add(PlanActivity(app, msg, user, activity))
		}
	case email.ParkingReservation:
		for _, parking := range emailInfo.Parkings {
			add(PlanParking(app, msg, user, parking))
		}
	}

	return plans
}

func FuzzyMatchDestination(destinations []bt.Destination, address string) *bt.Destination {
	if len(destinations) == 0 || address == "" {
		return nil
	}
	addressNormalized := normalizeString(address)
	addressParts := splitAddress(address)

	bestMatch := (*bt.Destination)(nil)
	bestScore := 0

	for i := range destinations {
		dest := &destinations[i]
		score := calculateDestinationScore(dest, addressNormalized, addressParts)
		if score > bestScore {
			bestScore = score
			bestMatch = dest
		}
	}

	if bestScore >= 2 {
		return bestMatch
	}
	return nil
}

func normalizeString(s string) string {
	s = strings.ToLower(s)
	s = strings.ReplaceAll(s, ",", " ")
	s = strings.ReplaceAll(s, "-", " ")
	s = strings.Join(strings.Fields(s), " ")
	return s
}

func splitAddress(address string) []string {
	normalized := normalizeString(address)
	return strings.Fields(normalized)
}

func calculateDestinationScore(dest *bt.Destination, addressNormalized string, addressParts []string) int {
	score := 0

	nameNorm := normalizeString(dest.Name)
	stateNorm := normalizeString(dest.StateName)
	countryNorm := normalizeString(dest.CountryName)

	if addressNormalized == nameNorm || addressNormalized == stateNorm || addressNormalized == countryNorm {
		return 10
	}

	if strings.Contains(addressNormalized, nameNorm) || strings.Contains(nameNorm, addressNormalized) {
		score += 5
	}
	if strings.Contains(addressNormalized, stateNorm) || strings.Contains(stateNorm, addressNormalized) {
		score += 4
	}
	if strings.Contains(addressNormalized, countryNorm) || strings.Contains(countryNorm, addressNormalized) {
		score += 3
	}

	for _, part := range addressParts {
		if len(part) < 3 {
			continue
		}
		if part == nameNorm || strings.Contains(nameNorm, part) {
			score += 2
		}
		if part == stateNorm || strings.Contains(stateNorm, part) {
			score += 2
		}
		if part == countryNorm || strings.Contains(countryNorm, part) {
			score += 2
		}
	}

	return score
}
