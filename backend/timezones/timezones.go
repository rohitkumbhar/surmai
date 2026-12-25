// Package timezones works out the time zone of each booking time and keeps
// it in the booking's zone fields: departureTimezone and arrivalTimezone on a
// transportation, timezone on a lodging or an activity.
//
// A zone is only ever filled from what the booking or its trip already says:
// a zone saved with its place or airport, the place's coordinates, the
// airport list, or the trip's destinations. Nothing is assumed, so a booking
// that says nothing about where it happens keeps a floating time. Time values
// are never changed. See docs/time-zones.md.
package timezones

import (
	"encoding/json"
	"slices"
	"strconv"
	"strings"
	"unicode"

	"backend/localtime"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"golang.org/x/text/runes"
	"golang.org/x/text/transform"
	"golang.org/x/text/unicode/norm"
)

// Source says how a zone was found. It is kept per zone field in the
// booking's timezoneSource, so that guesses can be confirmed and a zone
// someone picked is never replaced.
type Source string

const (
	// Picked is a zone someone chose. Surmai never changes it.
	Picked Source = "picked"
	// Place is a zone saved with the booking's place or airport.
	Place Source = "place"
	// Coordinates is a zone found from the place's coordinates.
	Coordinates Source = "coordinates"
	// Airport is a zone found by looking a flight's airport code up in the
	// airport list.
	Airport Source = "airport"
	// Destination is the zone of one of the trip's destinations: the one the
	// place is named after, or the only zone the trip's destinations are in.
	Destination Source = "destination"
	// Unknown means Surmai looked and found nothing, so the time is floating.
	Unknown Source = "unknown"
)

// SourceField is the JSON field holding each zone field's Source.
const SourceField = "timezoneSource"

// Fields gives the zone fields of a booking collection, or nil for other
// collections.
func Fields(collection string) []string {
	switch collection {
	case "transportations":
		return []string{"departureTimezone", "arrivalTimezone"}
	case "lodgings", "activities":
		return []string{"timezone"}
	}
	return nil
}

// WorkedOut reports whether field of a booking is one Surmai fills in by
// itself, rather than something a person chose: the sources, and any zone
// nobody picked.
func WorkedOut(record *core.Record, field string) bool {
	zones := Fields(record.Collection().Name)
	if zones == nil {
		return false
	}
	return field == SourceField || (slices.Contains(zones, field) && Sources(record)[field] != Picked)
}

// Finder finds the zone at a point, as tzf.F does.
type Finder interface {
	GetTimezoneName(lng float64, lat float64) string
}

// Store is what working out a zone reads: the trip and the airport list.
// core.App has it, and so does the email importer's read-only view.
type Store interface {
	FindFirstRecordByFilter(collectionModelOrIdentifier any, filter string, params ...dbx.Params) (*core.Record, error)
}

// Resolver works out booking zones.
type Resolver struct {
	App    Store
	Finder Finder

	airports map[string]string
}

// Zone is a zone found for one field, and how.
type Zone struct {
	Name   string
	Source Source
}

// Resolve works out the zone of each of the booking's zone fields from what
// the booking and its trip say, without looking at the zone fields. Fields
// it can find nothing for are Unknown.
func (r *Resolver) Resolve(record *core.Record) map[string]Zone {
	collection := record.Collection().Name
	fields := Fields(collection)
	if fields == nil {
		return nil
	}

	metadata := map[string]any{}
	_ = json.Unmarshal([]byte(record.GetString("metadata")), &metadata)
	destinations := r.tripDestinations(record.GetString("trip"))

	zones := make(map[string]Zone, len(fields))
	switch collection {
	case "transportations":
		kind := record.GetString("type")
		// A car rental or parking spot is at the place it is booked for; the
		// two ends can still be given different zones.
		placeBased := kind == "rental_car" || kind == "car_rental" || kind == "parking"
		ends := []struct{ field, key, text string }{
			{"departureTimezone", "origin", record.GetString("origin")},
			{"arrivalTimezone", "destination", record.GetString("destination")},
		}
		for _, end := range ends {
			place := asMap(metadata[end.key])
			if placeBased || place == nil {
				if p := asMap(metadata["place"]); p != nil {
					place = p
				}
			}
			candidates := []string{name(place), end.text}
			zone := r.fromPlace(place)
			if zone.Name == "" && kind == "flight" {
				zone = r.fromAirport(code(place), end.text)
			}
			if zone.Name == "" {
				zone = fromDestinationName(destinations, candidates...)
			}
			if zone.Name == "" && placeBased {
				zone = onlyDestinationZone(destinations)
			}
			zones[end.field] = zone
		}
	default:
		place := asMap(metadata["place"])
		zone := r.fromPlace(place)
		if zone.Name == "" {
			zone = fromDestinationName(destinations, name(place), record.GetString("name"))
		}
		if zone.Name == "" {
			zone = onlyDestinationZone(destinations)
		}
		zones["timezone"] = zone
	}

	for field, zone := range zones {
		if zone.Name == "" {
			zones[field] = Zone{Source: Unknown}
		}
	}
	return zones
}

// Sources reads a booking's timezoneSource.
func Sources(record *core.Record) map[string]Source {
	sources := map[string]Source{}
	_ = json.Unmarshal([]byte(record.GetString(SourceField)), &sources)
	if sources == nil {
		// The field holds null when it was never set
		sources = map[string]Source{}
	}
	return sources
}

// Apply sets the zone fields of a booking that nobody picked to what Resolve
// finds, and records how each was found. A field that was set but for which
// nothing is found now is cleared, unless keepSet is true. It reports whether
// anything changed.
func (r *Resolver) Apply(record *core.Record, keepSet bool) bool {
	return r.applyTo(record, keepSet, func(string, Source) bool { return true })
}

// applyTo is Apply for the zone fields that want says yes to, given each
// field's name and current source ("" when it was never worked out).
func (r *Resolver) applyTo(record *core.Record, keepSet bool, want func(field string, source Source) bool) bool {
	fields := Fields(record.Collection().Name)
	if fields == nil || record.Collection().Fields.GetByName(SourceField) == nil {
		return false
	}

	sources := Sources(record)
	resolved := r.Resolve(record)
	changed := false
	for _, field := range fields {
		current := record.GetString(field)
		if sources[field] == Picked || !want(field, sources[field]) {
			continue
		}
		zone := resolved[field]
		if zone.Name == "" && keepSet && current != "" {
			// Set by someone or something this server cannot check, such as
			// an archive from another instance: leave it.
			if _, ok := sources[field]; !ok {
				sources[field] = Picked
				changed = true
			}
			continue
		}
		if current != zone.Name {
			record.Set(field, zone.Name)
			changed = true
		}
		if sources[field] != zone.Source {
			sources[field] = zone.Source
			changed = true
		}
	}
	if changed {
		record.Set(SourceField, sources)
	}
	return changed
}

// inputs gives what the zone of a field is worked out from, besides the
// trip's destinations, for telling whether it has to be worked out again.
func inputs(record *core.Record, field string) string {
	metadata := map[string]any{}
	_ = json.Unmarshal([]byte(record.GetString("metadata")), &metadata)
	values := []any{record.GetString("trip"), metadata["place"]}
	switch field {
	case "departureTimezone":
		values = append(values, record.GetString("type"), record.GetString("origin"), metadata["origin"])
	case "arrivalTimezone":
		values = append(values, record.GetString("type"), record.GetString("destination"), metadata["destination"])
	default:
		values = append(values, record.GetString("name"))
	}
	encoded, _ := json.Marshal(values)
	return string(encoded)
}

// known reports whether source is one Surmai writes.
func known(source Source) bool {
	switch source {
	case Picked, Place, Coordinates, Airport, Destination, Unknown:
		return true
	}
	return false
}

// fromPlace gives the zone saved with a place or airport, or the zone at its
// coordinates.
func (r *Resolver) fromPlace(place map[string]any) Zone {
	if place == nil {
		return Zone{}
	}
	if zone, _ := place["timezone"].(string); localtime.Valid(zone) {
		return Zone{Name: zone, Source: Place}
	}
	lat, latOk := number(place["latitude"])
	lng, lngOk := number(place["longitude"])
	if latOk && lngOk && r.Finder != nil {
		if zone := r.Finder.GetTimezoneName(lng, lat); localtime.Valid(zone) {
			return Zone{Name: zone, Source: Coordinates}
		}
	}
	return Zone{}
}

// fromAirport looks a flight's airport code up in the airport list, which has
// zones when the instance has loaded it.
func (r *Resolver) fromAirport(codes ...string) Zone {
	for _, c := range codes {
		c = strings.ToUpper(strings.TrimSpace(c))
		if len(c) != 3 {
			continue
		}
		if zone := r.airportZone(c); localtime.Valid(zone) {
			return Zone{Name: zone, Source: Airport}
		}
	}
	return Zone{}
}

func (r *Resolver) airportZone(iata string) string {
	if r.airports == nil {
		r.airports = map[string]string{}
	}
	if zone, ok := r.airports[iata]; ok {
		return zone
	}
	zone := ""
	if r.App != nil {
		if record, err := r.App.FindFirstRecordByFilter("airports", "iataCode = {:code}", dbx.Params{"code": iata}); err == nil {
			zone = record.GetString("timezone")
		}
	}
	r.airports[iata] = zone
	return zone
}

type destination struct {
	name string
	zone string
}

// tripDestinations gives the trip's destinations with their zones, filling in
// a zone from the coordinates where the trip has none saved.
func (r *Resolver) tripDestinations(tripId string) []destination {
	if tripId == "" || r.App == nil {
		return nil
	}
	trip, err := r.App.FindFirstRecordByFilter("trips", "id = {:id}", dbx.Params{"id": tripId})
	if err != nil {
		return nil
	}
	var places []map[string]any
	_ = json.Unmarshal([]byte(trip.GetString("destinations")), &places)

	var result []destination
	for _, place := range places {
		zone := r.fromPlace(place)
		result = append(result, destination{name: normalize(name(place)), zone: zone.Name})
	}
	return result
}

// fromDestinationName gives the zone of the trip destination a place is
// named after.
func fromDestinationName(destinations []destination, names ...string) Zone {
	for _, n := range names {
		n = normalize(n)
		if n == "" {
			continue
		}
		for _, d := range destinations {
			if d.zone != "" && d.name == n {
				return Zone{Name: d.zone, Source: Destination}
			}
		}
	}
	return Zone{}
}

// onlyDestinationZone gives the zone of a trip whose destinations are all in
// one zone.
func onlyDestinationZone(destinations []destination) Zone {
	zone := ""
	for _, d := range destinations {
		switch {
		case d.zone == "":
			return Zone{}
		case zone == "":
			zone = d.zone
		case zone != d.zone:
			return Zone{}
		}
	}
	if zone == "" {
		return Zone{}
	}
	return Zone{Name: zone, Source: Destination}
}

func asMap(value any) map[string]any {
	m, _ := value.(map[string]any)
	return m
}

func name(place map[string]any) string {
	n, _ := place["name"].(string)
	return n
}

func code(place map[string]any) string {
	c, _ := place["iataCode"].(string)
	return c
}

func number(value any) (float64, bool) {
	switch v := value.(type) {
	case float64:
		return v, true
	case string:
		f, err := strconv.ParseFloat(strings.TrimSpace(v), 64)
		return f, err == nil
	}
	return 0, false
}

// normalize compares place names ignoring case, accents and spacing.
func normalize(s string) string {
	// A chain keeps notes while it works, so bookings saved at the same time cannot share one
	stripAccents := transform.Chain(norm.NFD, runes.Remove(runes.In(unicode.Mn)), norm.NFC)
	s, _, _ = transform.String(stripAccents, s)
	return strings.Join(strings.Fields(strings.ToLower(s)), " ")
}
