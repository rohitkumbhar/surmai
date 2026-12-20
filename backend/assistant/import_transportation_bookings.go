package assistant

import (
	bt "backend/types"
	"fmt"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

func ProcessTransportations(app core.App, msg *bt.Email, user *core.Record, transportations []*bt.EmailTransportationInfo) {
	importPlans(app, transportations, func(transportation *bt.EmailTransportationInfo) *BookingPlan {
		return PlanTransportation(app, msg, user, transportation)
	})
}

// PlanTransportation works out what importing one bus, train, boat or similar
// booking would save, without saving it.
func PlanTransportation(app Reader, msg *bt.Email, user *core.Record, transportation *bt.EmailTransportationInfo) *BookingPlan {
	startTrace, start := traceTimestamp("startTime", "departureTime", transportation.StartTime)
	endTrace, end := traceTimestamp("endTime", "arrivalTime", transportation.EndTime)
	plan := newPlan(app, "transportation", user, startTrace, endTrace, start, end)

	planAttachments(app, plan, msg.Attachments)
	if transportation.Cost.Value != 0 {
		planExpense(app, plan, "transportation", fmt.Sprintf("Transportation: %s", transportation.TransportationType), transportation.Cost)
	}

	planEntity(app, plan, "transportations", map[string]any{
		"type":          transportation.TransportationType,
		"origin":        transportation.DepartureLocation,
		"destination":   transportation.ArrivalLocation,
		"departureTime": start,
		"arrivalTime":   end,
		"metadata":      buildTransportationMetadata(plan.destinationsTrip(), transportation),
		"link":          transportation.Link,
	})

	return plan
}

func buildTransportationMetadata(trip *bt.Trip, transportation *bt.EmailTransportationInfo) map[string]interface{} {

	metadata := map[string]interface{}{
		"type":             transportation.TransportationType,
		"confirmationCode": transportation.ConfirmationCode,
	}

	if place := FuzzyMatchDestination(trip.Destinations, transportation.DepartureLocation); place != nil {
		metadata["origin"] = placeMetadata(place)
	}

	if destinationPlace := FuzzyMatchDestination(trip.Destinations, transportation.ArrivalLocation); destinationPlace != nil {
		metadata["destination"] = placeMetadata(destinationPlace)
	}

	return metadata
}
