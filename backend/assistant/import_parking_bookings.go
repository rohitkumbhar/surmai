package assistant

import (
	bt "backend/types"
	"fmt"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

func ProcessParkings(app core.App, msg *bt.Email, user *core.Record, parkings []*bt.EmailParkingInfo) {
	importPlans(app, parkings, func(parking *bt.EmailParkingInfo) *BookingPlan {
		return PlanParking(app, msg, user, parking)
	})
}

// PlanParking works out what importing one parking booking would save, without saving it.
func PlanParking(app Reader, msg *bt.Email, user *core.Record, parking *bt.EmailParkingInfo) *BookingPlan {
	startTrace, start := traceTimestamp("startTime", "departureTime", parking.StartTime)
	endTrace, end := traceTimestamp("endTime", "arrivalTime", parking.EndTime)
	plan := newPlan(app, "parking", user, startTrace, endTrace, start, end)

	planAttachments(app, plan, msg.Attachments)
	if parking.Cost.Value != 0 {
		planExpense(app, plan, "transportation", fmt.Sprintf("Parking: %s", parking.CompanyName), parking.Cost)
	}

	planEntity(app, plan, "transportations", map[string]any{
		"type":          "parking",
		"origin":        parking.Address,
		"destination":   parking.Address,
		"departureTime": start,
		"arrivalTime":   end,
		"metadata":      buildParkingMetadata(plan.destinationsTrip(), parking),
		"link":          parking.Link,
	})

	return plan
}

func buildParkingMetadata(trip *bt.Trip, parking *bt.EmailParkingInfo) map[string]interface{} {

	metadata := map[string]interface{}{
		"provider":         parking.CompanyName,
		"confirmationCode": parking.ConfirmationCode,
		"spotNumber":       parking.SpotNumber,
	}

	if place := FuzzyMatchDestination(trip.Destinations, parking.Address); place != nil {
		metadata["place"] = placeMetadata(place)
	}

	return metadata
}
