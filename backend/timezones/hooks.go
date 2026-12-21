package timezones

import (
	"encoding/json"
	"sort"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

var bookingCollections = []string{"transportations", "lodgings", "activities"}

// The fields Resolve reads, besides the trip's destinations. A zone only
// needs working out again when one of them changes.
var placeFields = []string{"metadata", "origin", "destination", "type", "name", "trip"}

// BindHooks keeps booking zones up to date however a booking is saved: by
// the app, an older app still in someone's browser, an offline device, the
// email importer, an MCP client, a trip import or the REST API. None of them
// has to know about zones for this to work.
func BindHooks(app core.App, finder Finder) {
	BindBackfill(app, finder)
	for _, name := range bookingCollections {
		app.OnRecordCreate(name).BindFunc(func(e *core.RecordEvent) error {
			markChangedZonesPicked(e.Record, true)
			resolver := &Resolver{App: e.App, Finder: finder}
			resolver.Apply(e.Record, true)
			return e.Next()
		})
		app.OnRecordUpdate(name).BindFunc(func(e *core.RecordEvent) error {
			markChangedZonesPicked(e.Record, false)
			resolver := &Resolver{App: e.App, Finder: finder}
			switch {
			case len(Sources(e.Record)) == 0:
				// Saved before the backfill reached it
				resolver.Apply(e.Record, true)
			case placeChanged(e.Record):
				resolver.Apply(e.Record, false)
			}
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

// markChangedZonesPicked records a zone set directly, by a client that knows
// about zones, as picked, so that Surmai keeps it. On create any zone given
// counts; on update, a zone that differs from the stored one.
func markChangedZonesPicked(record *core.Record, created bool) {
	fields := Fields(record.Collection().Name)
	if record.Collection().Fields.GetByName(SourceField) == nil {
		return
	}
	sources := Sources(record)
	original := Sources(record.Original())
	changed := false
	for _, field := range fields {
		zone := record.GetString(field)
		set := created && zone != ""
		if !created {
			set = zone != record.Original().GetString(field)
		}
		// A client that gave its own source for the zone, as a trip import
		// does, is taken at its word.
		if set && sources[field] == original[field] && sources[field] != Picked {
			sources[field] = Picked
			changed = true
		}
	}
	if changed {
		record.Set(SourceField, sources)
	}
}

func placeChanged(record *core.Record) bool {
	original := record.Original()
	for _, field := range placeFields {
		if record.Collection().Fields.GetByName(field) == nil {
			continue
		}
		if original.GetString(field) != record.GetString(field) {
			return true
		}
	}
	return false
}

// refreshTrip works the zones of a trip's bookings out again, after its
// destinations changed.
func (r *Resolver) refreshTrip(app core.App, tripId string) {
	for _, name := range bookingCollections {
		records, err := app.FindAllRecords(name, dbx.HashExp{"trip": tripId})
		if err != nil {
			continue
		}
		for _, record := range records {
			if r.Apply(record, false) {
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
			if !resolver.Apply(record, true) {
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
				return report, err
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
				"checked", report.Checked, "found", report.Found, "bookingsWithFloatingTimes", unknown)
		}
		return se.Next()
	})
}
