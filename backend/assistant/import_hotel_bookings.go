package assistant

import (
	bt "backend/types"
	"fmt"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

func ProcessAccommodations(app core.App, msg *bt.Email, user *core.Record, accommodations []*bt.EmailHotelInfo) {
	importPlans(app, accommodations, func(accommodation *bt.EmailHotelInfo) *BookingPlan {
		return PlanAccommodation(app, msg, user, accommodation)
	})
}

// PlanAccommodation works out what importing one stay would save, without saving it.
func PlanAccommodation(app Reader, msg *bt.Email, user *core.Record, accommodation *bt.EmailHotelInfo) *BookingPlan {
	checkInTrace, checkIn := traceTimestamp("check_in_date", "startDate", accommodation.CheckInDate)
	checkOutTrace, checkOut := traceTimestamp("check_out_date", "endDate", accommodation.CheckOutDate)
	plan := newPlan(app, "lodging", user, checkInTrace, checkOutTrace, checkIn, checkOut)

	planAttachments(app, plan, msg.Attachments)
	if accommodation.Cost.Value != 0 {
		planExpense(app, plan, "accommodation", fmt.Sprintf("Accommodation: %s", accommodation.Name), accommodation.Cost)
	}

	planEntity(app, plan, "lodgings", map[string]any{
		"name":             accommodation.Name,
		"type":             accommodation.Type,
		"address":          accommodation.Address,
		"confirmationCode": accommodation.ConfirmationCode,
		"startDate":        checkIn,
		"endDate":          checkOut,
		"metadata":         buildAccommodationMetadata(accommodation, plan.destinationsTrip()),
		"link":             accommodation.Link,
	})

	return plan
}

func buildAccommodationMetadata(accommodation *bt.EmailHotelInfo, trip *bt.Trip) map[string]interface{} {
	metadata := map[string]interface{}{}

	if place := FuzzyMatchDestination(trip.Destinations, accommodation.Address); place != nil {
		metadata["place"] = placeMetadata(place)
	}

	if len(accommodation.Guests) > 0 {
		guests := make([]map[string]string, 0, len(accommodation.Guests))
		for _, g := range accommodation.Guests {
			guests = append(guests, map[string]string{
				"name":  g.Name,
				"email": g.Email,
			})
		}
		metadata["guests"] = guests

	}

	return metadata
}
