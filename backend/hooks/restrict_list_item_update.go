package hooks

import (
	"backend/access"
	"reflect"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// RestrictListItemUpdate lets someone who may not edit the trip change only
// whether an entry is done. The collection's rule has already checked that the
// entry is theirs. Any field but that one is refused, including fields added
// later, so that a new field is not open to them by accident.
func RestrictListItemUpdate(e *core.RecordRequestEvent) error {
	stored := e.Record.Original()
	trip, err := e.App.FindRecordById("trips", stored.GetString("trip"))
	if err != nil {
		return err
	}
	canEdit, err := access.CanEditTrip(e.App, e.Auth, trip)
	if err != nil {
		return err
	}
	if canEdit {
		return e.Next()
	}

	for _, field := range e.Record.Collection().Fields {
		name := field.GetName()
		if name != "done" && !reflect.DeepEqual(e.Record.Get(name), stored.Get(name)) {
			return e.ForbiddenError("You can only tick this entry", nil)
		}
	}
	return e.Next()
}
