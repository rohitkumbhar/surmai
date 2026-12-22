package timezones

import (
	"encoding/json"
	"sort"

	"backend/localtime"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

var bookingCollections = []string{"transportations", "lodgings", "activities"}

// BindHooks keeps booking zones up to date however a booking is saved: by
// the app, an older app still in someone's browser, an offline device, the
// email importer, an MCP client, a trip import or the REST API. None of them
// has to know about zones for this to work.
func BindHooks(app core.App, finder Finder) {
	BindBackfill(app, finder)
	// A request knows which fields were sent
	request := func(e *core.RecordRequestEvent) error {
		info, err := e.RequestInfo()
		if err != nil {
			return err
		}
		Confirm(e.Record, info.Body)
		return e.Next()
	}
	for _, name := range bookingCollections {
		app.OnRecordCreateRequest(name).BindFunc(request)
		app.OnRecordUpdateRequest(name).BindFunc(request)
		app.OnRecordCreate(name).BindFunc(func(e *core.RecordEvent) error {
			readClientZones(e.Record)
			resolver := &Resolver{App: e.App, Finder: finder}
			resolver.Apply(e.Record, true)
			return e.Next()
		})
		app.OnRecordUpdate(name).BindFunc(func(e *core.RecordEvent) error {
			readClientZones(e.Record)
			resolver := &Resolver{App: e.App, Finder: finder}
			// Never worked out, or cleared: keep a zone that is there
			resolver.applyTo(e.Record, true, func(_ string, source Source) bool { return source == "" })
			// The end of the booking this zone is for has changed
			original := e.Record.Original()
			resolver.applyTo(e.Record, false, func(field string, _ Source) bool {
				return inputs(e.Record, field) != inputs(original, field)
			})
			return e.Next()
		})
	}

	// A trip's destinations are used for the zones of bookings that say
	// nothing more precise, so those follow when the destinations change.
	app.OnRecordAfterUpdateSuccess("trips").BindFunc(func(e *core.RecordEvent) error {
		if e.Record.Original().GetString("destinations") != e.Record.GetString("destinations") {
			resolver := &Resolver{App: e.App, Finder: finder}
			resolver.refreshTrip(e.App, e.Record.Id)
		}
		return e.Next()
	})
}

// Confirm records as picked the valid zones among the fields a client sent,
// also when a zone is the one Surmai had already worked out: sending it says
// that it is right. A client that sends the sources too, such as one sending
// back a whole booking, is taken at its word.
func Confirm(record *core.Record, sent map[string]any) {
	if _, ok := sent[SourceField]; ok || record.Collection().Fields.GetByName(SourceField) == nil {
		return
	}
	sources := Sources(record)
	confirmed := false
	for _, field := range Fields(record.Collection().Name) {
		if _, ok := sent[field]; ok && sources[field] != Picked && localtime.Valid(record.GetString(field)) {
			sources[field] = Picked
			confirmed = true
		}
	}
	if confirmed {
		record.Set(SourceField, sources)
	}
}

// readClientZones reads the zones a client set. A valid zone counts as picked,
// so that Surmai keeps it, unless the client says how it was found, as a trip
// import does. A zone that was cleared, or is not one, is not a choice: its
// source is dropped, so that it is worked out again.
func readClientZones(record *core.Record) {
	if record.Collection().Fields.GetByName(SourceField) == nil {
		return
	}
	original := record.Original()
	sources, before := Sources(record), Sources(original)
	changed := false
	for _, field := range Fields(record.Collection().Name) {
		zone := record.GetString(field)
		if zone != "" && !localtime.Valid(zone) {
			record.Set(field, "")
			zone = ""
		}
		source, had := sources[field]
		switch {
		case had && !known(source), zone == "" && had && source != Unknown:
			delete(sources, field)
			changed = true
		case zone != "" && zone != original.GetString(field) && source == before[field] && source != Picked:
			sources[field] = Picked
			changed = true
		}
	}
	if changed {
		record.Set(SourceField, sources)
	}
}

// refreshTrip works out again the zones that came from a trip's destinations,
// or that nothing gave, after its destinations changed. A zone that came from
// the booking's own place or airport does not depend on them.
func (r *Resolver) refreshTrip(app core.App, tripId string) {
	for _, name := range bookingCollections {
		records, err := app.FindAllRecords(name, dbx.HashExp{"trip": tripId})
		if err != nil {
			continue
		}
		for _, record := range records {
			fromTrip := func(_ string, source Source) bool {
				return source == Destination || source == Unknown || source == ""
			}
			if r.applyTo(record, false, fromTrip) {
				if err := persist(app, record); err != nil {
					app.Logger().Error("Could not update a booking's time zone", "collection", name, "id", record.Id, "error", err)
				}
			}
		}
	}
}

// persist writes only the zone fields of a booking. It goes around the record
// hooks and leaves its updated time alone: working out a zone is not a change
// anyone made to the booking, and offline devices compare what they saw
// field by field.
func persist(app core.App, record *core.Record) error {
	params := dbx.Params{}
	for _, field := range Fields(record.Collection().Name) {
		params[field] = record.GetString(field)
	}
	sources, err := json.Marshal(Sources(record))
	if err != nil {
		return err
	}
	params[SourceField] = string(sources)
	_, err = app.DB().Update(record.Collection().Name, params, dbx.HashExp{"id": record.Id}).Execute()
	return err
}

// Report counts what a backfill found, per collection and zone field.
type Report struct {
	DryRun bool `json:"dryRun"`
	// Checked is how many bookings had zone fields nobody had worked out yet.
	Checked map[string]int `json:"checked"`
	// Found counts the zones found by each source, keyed collection.field.
	Found map[string]map[Source]int `json:"found"`
	// Unknown lists the bookings left with a floating time, by collection.
	Unknown map[string][]string `json:"unknown"`
	// Failed is how many bookings could not be saved, and are tried again on
	// the next start.
	Failed int `json:"failed"`
}

// Backfill works out the zones of bookings saved before Surmai kept them. It
// only touches bookings whose zones were never worked out, never changes a
// time value or a zone that is already set, and can run any number of
// times. With dryRun it only reports what it would do.
func Backfill(app core.App, finder Finder, dryRun bool) (Report, error) {
	report := Report{
		DryRun:  dryRun,
		Checked: map[string]int{},
		Found:   map[string]map[Source]int{},
		Unknown: map[string][]string{},
	}
	resolver := &Resolver{App: app, Finder: finder}

	for _, name := range bookingCollections {
		collection, err := app.FindCollectionByNameOrId(name)
		if err != nil {
			return report, err
		}
		if collection.Fields.GetByName(SourceField) == nil {
			continue
		}
		records, err := app.FindAllRecords(name)
		if err != nil {
			return report, err
		}
		for _, record := range records {
			sources := Sources(record)
			pending := false
			for _, field := range Fields(name) {
				if _, ok := sources[field]; !ok {
					pending = true
				}
			}
			if !pending {
				continue
			}
			report.Checked[name]++
			unsought := func(_ string, source Source) bool { return source == "" }
			if !resolver.applyTo(record, true, unsought) {
				continue
			}
			unknown := false
			for _, field := range Fields(name) {
				source := Sources(record)[field]
				key := name + "." + field
				if report.Found[key] == nil {
					report.Found[key] = map[Source]int{}
				}
				report.Found[key][source]++
				if source == Unknown {
					unknown = true
				}
			}
			if unknown {
				report.Unknown[name] = append(report.Unknown[name], record.Id)
			}
			if dryRun {
				continue
			}
			if err := persist(app, record); err != nil {
				// One bad booking must not keep the rest from getting zones;
				// the next start tries it again
				app.Logger().Error("Could not save a booking's time zone", "collection", name, "id", record.Id, "error", err)
				report.Failed++
			}
		}
		sort.Strings(report.Unknown[name])
	}
	return report, nil
}

// BindBackfill runs Backfill when the server starts, before it takes any
// request, so no one sees bookings whose zones were never worked out. After
// the first start it only looks at bookings saved without zones, such as by
// restoring an older backup.
func BindBackfill(app core.App, finder Finder) {
	app.OnServe().BindFunc(func(se *core.ServeEvent) error {
		report, err := Backfill(se.App, finder, false)
		if err != nil {
			// The times themselves are untouched, so the app works without zones
			se.App.Logger().Error("Could not work out the time zones of bookings", "error", err)
			return se.Next()
		}
		total := 0
		for _, n := range report.Checked {
			total += n
		}
		if total > 0 {
			unknown := 0
			for _, ids := range report.Unknown {
				unknown += len(ids)
			}
			se.App.Logger().Info("Worked out the time zones of bookings",
				"checked", report.Checked, "found", report.Found, "bookingsWithFloatingTimes", unknown, "failed", report.Failed)
		}
		return se.Next()
	})
}
