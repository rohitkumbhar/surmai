package assistant

import (
	bt "backend/types"
	"fmt"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

func ProcessActivities(app core.App, msg *bt.Email, user *core.Record, activities []*bt.EmailActivityInfo) {
	importPlans(app, activities, func(activity *bt.EmailActivityInfo) *BookingPlan {
		return PlanActivity(app, msg, user, activity)
	})
}

// PlanActivity works out what importing one activity would save, without saving it.
func PlanActivity(app Reader, msg *bt.Email, user *core.Record, activity *bt.EmailActivityInfo) *BookingPlan {
	startTrace, start := traceTimestamp("start_date", "startDate", activity.StartDate)
	endTrace, end := traceTimestamp("end_date", "endDate", activity.EndDate)
	plan := newPlan(app, "activity", user, startTrace, endTrace, start, end)

	planAttachments(app, plan, msg.Attachments)
	if activity.Cost.Value != 0 {
		planExpense(app, plan, "activity", fmt.Sprintf("Activity: %s", activity.Name), activity.Cost)
	}

	planEntity(app, plan, "activities", map[string]any{
		"name":             activity.Name,
		"description":      "",
		"address":          activity.Address,
		"confirmationCode": activity.ConfirmationCode,
		"startDate":        start,
		"endDate":          end,
		"metadata":         buildActivityMetadata(plan.destinationsTrip(), activity),
		"link":             activity.Link,
	})

	return plan
}

func buildActivityMetadata(trip *bt.Trip, activity *bt.EmailActivityInfo) map[string]interface{} {
	metadata := map[string]interface{}{}

	if place := FuzzyMatchDestination(trip.Destinations, activity.Address); place != nil {
		metadata["place"] = placeMetadata(place)
	}

	if len(activity.Participants) > 0 {
		participants := make([]map[string]string, 0, len(activity.Participants))
		for _, p := range activity.Participants {
			participants = append(participants, map[string]string{
				"name":  p.Name,
				"email": p.Email,
			})
		}
		metadata["participants"] = participants
	}

	return metadata
}
