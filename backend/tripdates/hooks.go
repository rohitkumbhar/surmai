package tripdates

import (
	"sync"
	"time"

	"ganigeorgiev.com/pocketbase/dbx"
	validation "ganigeorgiev.com/pocketbase/ozzo-validation/v4"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/types"
)

// BindHooks keeps a trip's days and its legacy dates in step however the trip
// is saved: by the app, an older app still open in someone's browser, an
// import, a script or the dashboard. It also fills in the days of trips saved
// before Surmai kept them, when the server starts.
func BindHooks(app core.App) {
	// A request knows who is saving: their profile zone is the most likely
	// zone an older app picked the dates in. It also knows which fields were
	// sent, so days that were sent are kept even when they are not a change.
	request := func(e *core.RecordRequestEvent) error {
		info, err := e.RequestInfo()
		if err != nil {
			return err
		}
		_, startGiven := info.Body[StartDayField]
		_, endGiven := info.Body[EndDayField]
		if _, ok := info.Body[DaysSourceField]; ok {
			// How the days were found is the server's to say
			e.Record.Set(DaysSourceField, e.Record.Original().GetString(DaysSourceField))
		}
		// RequestInfo gives the values as they were read, where a day that is
		// not a date looks just like an emptied one
		sent := map[string]any{}
		if err := e.BindBody(&sent); err != nil {
			return err
		}
		if invalid := checkDays(e.Record, sent); len(invalid) > 0 {
			return e.BadRequestError("The trip's days are not valid.", invalid)
		}
		apply(e.App, e.Record, ProfileZone(e.Auth), startGiven, endGiven)
		inRequest.Store(e.Record, true)
		defer inRequest.Delete(e.Record)
		return e.Next()
	}
	app.OnRecordCreateRequest("trips").BindFunc(request)
	app.OnRecordUpdateRequest("trips").BindFunc(request)

	// Saves outside a request, such as a trip import, or a request hook that
	// found nothing to do.
	model := func(e *core.RecordEvent) error {
		Apply(e.App, e.Record, nil)
		return e.Next()
	}
	app.OnRecordCreate("trips").BindFunc(model)
	app.OnRecordUpdate("trips").BindFunc(model)

	app.OnServe().BindFunc(func(se *core.ServeEvent) error {
		counts, err := Backfill(se.App)
		if err != nil {
			// The legacy dates are untouched, so the app works without days
			se.App.Logger().Error("Could not work out the days of trips", "error", err)
		} else if len(counts) > 0 {
			se.App.Logger().Info("Worked out the days of trips", "trips", counts)
		}
		return se.Next()
	})
}

// checkDays refuses days a client sent that are not dates, or that newly end
// the trip before it starts. An empty day is fine: it is worked out.
func checkDays(trip *core.Record, sent map[string]any) validation.Errors {
	invalid := validation.Errors{}
	for _, field := range []string{StartDayField, EndDayField} {
		value, given := sent[field]
		if given && value != nil && value != "" && trip.GetDateTime(field).IsZero() {
			invalid[field] = validation.NewError("validation_invalid_day", "Must be a day, such as 2027-04-10.")
		}
	}
	_, startGiven := sent[StartDayField]
	_, endGiven := sent[EndDayField]
	start, end := trip.GetDateTime(StartDayField).Time(), trip.GetDateTime(EndDayField).Time()
	original := trip.Original()
	changed := trip.GetString(StartDayField) != original.GetString(StartDayField) ||
		trip.GetString(EndDayField) != original.GetString(EndDayField)
	if changed && startGiven && endGiven && !start.IsZero() && !end.IsZero() && end.Before(start) {
		invalid[EndDayField] = validation.NewError("validation_end_before_start", "Must not be before the first day.")
	}
	return invalid
}

// inRequest holds the trips whose days the request hook has already brought
// into step, for the model hook that runs next in the same save. It is kept
// here because anything put on the record itself is sent to the client.
var inRequest sync.Map

// Apply brings a trip being saved into step. editor is the profile zone of
// whoever is saving it, or nil. It does nothing when the save changes neither
// the days nor the dates, or when the request hook already did this.
func Apply(app core.App, trip *core.Record, editor *time.Location) {
	if _, done := inRequest.Load(trip); done {
		return
	}
	if trip.Collection().Fields.GetByName(DaysSourceField) == nil {
		return
	}
	original := trip.Original()
	if trip.GetString(DaysSourceField) != original.GetString(DaysSourceField) {
		if known(trip.GetString(DaysSourceField)) && !trip.GetDateTime(StartDayField).IsZero() &&
			!trip.GetDateTime(EndDayField).IsZero() {
			// A trip import brings its days along with how they were found
			return
		}
		trip.Set(DaysSourceField, original.GetString(DaysSourceField))
	}
	apply(app, trip, editor,
		trip.GetString(StartDayField) != original.GetString(StartDayField),
		trip.GetString(EndDayField) != original.GetString(EndDayField))
}

// apply does the work of Apply for a save in which the days marked as given
// were set by the client. Given days are kept as they are: an instant can be
// midnight on two different days in zones far enough apart, so days worked
// out from the dates never replace days someone sent.
func apply(app core.App, trip *core.Record, editor *time.Location, startGiven, endGiven bool) {
	if trip.Collection().Fields.GetByName(DaysSourceField) == nil {
		return
	}
	original := trip.Original()
	changed := func(field string) bool {
		return trip.GetString(field) != original.GetString(field)
	}
	// An emptied day is not a day: work it out from the date instead
	startGiven = startGiven && !trip.GetDateTime(StartDayField).IsZero()
	endGiven = endGiven && !trip.GetDateTime(EndDayField).IsZero()

	startChanged, endChanged := changed("startDate"), changed("endDate")
	needStart := !startGiven && (startChanged || changed(StartDayField))
	needEnd := !endGiven && (endChanged || changed(EndDayField))
	if !startGiven && !endGiven && !needStart && !needEnd {
		return
	}
	owner := ownerZone(app, trip)

	if needStart || needEnd {
		startDay, endDay, source := Infer(trip.GetDateTime("startDate").Time(), trip.GetDateTime("endDate").Time(),
			editor, owner)
		if needStart {
			setTime(trip, StartDayField, startDay)
		}
		if needEnd {
			setTime(trip, EndDayField, endDay)
		}
		trip.Set(DaysSourceField, string(source))
	}
	if startGiven || endGiven {
		trip.Set(DaysSourceField, string(Picked))
	}

	// A trip moved by one end only may end before it starts: the other end
	// goes with it. Days that were both sent are left as they are.
	startMoved, endMoved := startGiven, endGiven
	startDay, endDay := trip.GetDateTime(StartDayField).Time(), trip.GetDateTime(EndDayField).Time()
	if !startDay.IsZero() && !endDay.IsZero() && endDay.Before(startDay) {
		switch {
		case !endGiven && (startGiven || needStart):
			setTime(trip, EndDayField, startDay)
			endMoved = true
		case !startGiven:
			setTime(trip, StartDayField, endDay)
			startMoved = true
		}
	}

	// Older apps still read the legacy dates, so a date follows its day unless
	// the client sent the date too.
	zone := editor
	if zone == nil {
		zone = owner
	}
	start, end := Instants(trip.GetDateTime(StartDayField).Time(), trip.GetDateTime(EndDayField).Time(), zone)
	if startMoved && changed(StartDayField) && !startChanged {
		setTime(trip, "startDate", start)
	}
	if endMoved && changed(EndDayField) && !endChanged {
		setTime(trip, "endDate", end)
	}
}

// known reports whether source is one Surmai writes.
func known(source string) bool {
	switch Source(source) {
	case Picked, Zone, Offset, Fallback:
		return true
	}
	return false
}

func setTime(record *core.Record, field string, t time.Time) {
	if t.IsZero() {
		record.Set(field, "")
		return
	}
	value, _ := types.ParseDateTime(t)
	record.Set(field, value)
}

func ownerZone(app core.App, trip *core.Record) *time.Location {
	ownerId := trip.GetString("ownerId")
	if ownerId == "" {
		return nil
	}
	owner, err := app.FindRecordById("users", ownerId)
	if err != nil {
		return nil
	}
	return ProfileZone(owner)
}

// Backfill works out the days of trips that have dates but no days, such as
// every trip saved before Surmai kept them. It only writes the day fields,
// directly, so neither the legacy dates nor the trip's updated time change,
// and it can run any number of times. It gives how many trips it filled in
// from each source.
func Backfill(app core.App) (map[Source]int, error) {
	counts := map[Source]int{}
	collection, err := app.FindCollectionByNameOrId("trips")
	if err != nil {
		return counts, err
	}
	if collection.Fields.GetByName(DaysSourceField) == nil {
		return counts, nil
	}

	trips, err := app.FindAllRecords("trips", dbx.NewExp("daysSource = '' OR daysSource IS NULL"))
	if err != nil {
		return counts, err
	}
	owners := map[string]*time.Location{}
	for _, trip := range trips {
		start, end := trip.GetDateTime("startDate").Time(), trip.GetDateTime("endDate").Time()
		if start.IsZero() && end.IsZero() {
			continue
		}
		ownerId := trip.GetString("ownerId")
		zone, ok := owners[ownerId]
		if !ok {
			zone = ownerZone(app, trip)
			owners[ownerId] = zone
		}
		startDay, endDay, source := Infer(start, end, zone)
		params := dbx.Params{DaysSourceField: string(source)}
		params[StartDayField] = stored(startDay)
		params[EndDayField] = stored(endDay)
		if _, err := app.DB().Update("trips", params, dbx.HashExp{"id": trip.Id}).Execute(); err != nil {
			// The next start tries this one again
			app.Logger().Error("Could not work out the days of a trip", "id", trip.Id, "error", err)
			continue
		}
		counts[source]++
	}
	return counts, nil
}

func stored(t time.Time) string {
	if t.IsZero() {
		return ""
	}
	return t.UTC().Format(types.DefaultDateLayout)
}
