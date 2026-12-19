package assistant

import (
	bt "backend/types"
	"fmt"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

func ProcessCarRentals(app core.App, msg *bt.Email, user *core.Record, rentals []*bt.EmailCarRentalInfo) {
	importPlans(app, rentals, func(rental *bt.EmailCarRentalInfo) *BookingPlan {
		return PlanCarRental(app, msg, user, rental)
	})
}

// PlanCarRental works out what importing one car rental would save, without saving it.
func PlanCarRental(app Reader, msg *bt.Email, user *core.Record, rental *bt.EmailCarRentalInfo) *BookingPlan {
	pickupTrace, pickup := traceTimestamp("pickupDateTime", "departureTime", rental.PickupDateTime)
	dropoffTrace, dropoff := traceTimestamp("dropoffDateTime", "arrivalTime", rental.DropoffDateTime)
	plan := newPlan(app, "car_rental", user, pickupTrace, dropoffTrace, pickup, dropoff)

	planAttachments(app, plan, msg.Attachments)
	if rental.Cost.Value != 0 {
		planExpense(app, plan, "transportation", fmt.Sprintf("Car Rental: %s", rental.RentalCompany), rental.Cost)
	}

	planEntity(app, plan, "transportations", map[string]any{
		"type":          "rental_car",
		"origin":        rental.PickupLocation,
		"destination":   rental.DropoffLocation,
		"departureTime": pickup,
		"arrivalTime":   dropoff,
		"metadata":      buildCarRentalMetadata(plan.destinationsTrip(), rental),
		"link":          rental.Link,
	})

	return plan
}

func buildCarRentalMetadata(trip *bt.Trip, rental *bt.EmailCarRentalInfo) map[string]interface{} {

	metadata := map[string]interface{}{
		"rentalCompany":    rental.RentalCompany,
		"confirmationCode": rental.ReservationID,
	}

	if place := FuzzyMatchDestination(trip.Destinations, rental.PickupLocation); place != nil {
		metadata["place"] = placeMetadata(place)
	}

	return metadata
}
