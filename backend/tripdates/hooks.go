package tripdates

import (
	"time"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/types"
)

// BindHooks keeps a trip's days and its legacy dates in step however the trip
// is saved: by the app, an older app still open in someone's browser, an
// import, a script or the dashboard. It also fills in the days of trips saved
// before Surmai kept them, when the server starts.
func BindHooks(app core.App) {
	// A request knows who is saving: their profile zone is the most likely
	// zone an older app picked the dates in.
	request := func(e *core.RecordRequestEvent) error {
		Apply(e.App, e.Record, ProfileZone(e.Auth))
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

// Apply brings a trip being saved into step. editor is the profile zone of
// whoever is saving it, or nil. It does nothing when the save changes neither
// the days nor the dates, or when an earlier hook already did this.
func Apply(app core.App, trip *core.Record, editor *time.Location) {
	if trip.Collection().Fields.GetByName(DaysSourceField) == nil {
		return
	}
	original := trip.Original()
	changed := func(field string) bool {
		return trip.GetString(field) != original.GetString(field)
	}
	if changed(DaysSourceField) {
		// Worked out already in this save, by the request hook
		return
	}

	daysChanged := changed(StartDayField) || changed(EndDayField)
	datesChanged := changed("startDate") || changed("endDate")
	owner := ownerZone(app, trip)

	switch {
	case daysChanged:
		// A client that knows about days. Older apps still read the legacy
		// dates, so those follow unless the client sent them too.
		trip.Set(DaysSourceField, string(Picked))
		if !datesChanged {
			zone := editor
			if zone == nil {
				zone = owner
			}
			start, end := Instants(trip.GetDateTime(StartDayField).Time(), trip.GetDateTime(EndDayField).Time(), zone)
			setTime(trip, "startDate", start)
			setTime(trip, "endDate", end)
		}
	case datesChanged:
		startDay, endDay, source := Infer(trip.GetDateTime("startDate").Time(), trip.GetDateTime("endDate").Time(),
			editor, owner)
		setTime(trip, StartDayField, startDay)
		setTime(trip, EndDayField, endDay)
		trip.Set(DaysSourceField, string(source))
	}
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
			return counts, err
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
