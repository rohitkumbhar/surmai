package hooks

import (
	validation "ganigeorgiev.com/pocketbase/ozzo-validation/v4"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// CheckListItem refuses an entry of a trip's lists that names an activity of
// another trip.
func CheckListItem(e *core.RecordEvent) error {
	if id := e.Record.GetString("activity"); id != "" {
		activity, err := e.App.FindRecordById("activities", id)
		// The relation field reports an activity that does not exist
		if err == nil && activity.GetString("trip") != e.Record.GetString("trip") {
			return validation.Errors{
				"activity": validation.NewError("validation_activity_of_another_trip", "The activity is not in this trip."),
			}
		}
	}
	return e.Next()
}
