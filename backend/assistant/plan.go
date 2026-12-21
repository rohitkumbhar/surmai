package assistant

import (
	"backend/localtime"
	"backend/timezones"
	"backend/tripdates"
	bt "backend/types"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"regexp"
	"strings"
	"time"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/filesystem"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/types"
)

// Reader is the part of the app that planning an import may use. It can look
// records up but has no way to save, update or delete them, so everything
// built from it is a plan until SaveBookingPlan is given a core.App.
type Reader interface {
	FindFirstRecordByFilter(collectionModelOrIdentifier any, filter string, params ...dbx.Params) (*core.Record, error)
	FindRecordsByFilter(collectionModelOrIdentifier any, filter string, sort string, limit int, offset int, params ...dbx.Params) ([]*core.Record, error)
	FindCollectionByNameOrId(nameOrId string) (*core.Collection, error)
	FindAuthRecordByEmail(collectionModelOrIdentifier any, email string) (*core.Record, error)
	Logger() *slog.Logger
}

// readOnly hides the rest of the app behind Reader, so a dry run cannot get a
// core.App back by asserting the type.
type readOnly struct{ app core.App }

// ReadOnly gives a Reader over the app that offers only the Reader methods.
func ReadOnly(app core.App) Reader { return readOnly{app: app} }

func (r readOnly) FindFirstRecordByFilter(collection any, filter string, params ...dbx.Params) (*core.Record, error) {
	return r.app.FindFirstRecordByFilter(collection, filter, params...)
}

func (r readOnly) FindRecordsByFilter(collection any, filter string, sort string, limit int, offset int, params ...dbx.Params) ([]*core.Record, error) {
	return r.app.FindRecordsByFilter(collection, filter, sort, limit, offset, params...)
}

func (r readOnly) FindCollectionByNameOrId(nameOrId string) (*core.Collection, error) {
	return r.app.FindCollectionByNameOrId(nameOrId)
}

func (r readOnly) FindAuthRecordByEmail(collection any, email string) (*core.Record, error) {
	return r.app.FindAuthRecordByEmail(collection, email)
}

func (r readOnly) Logger() *slog.Logger { return r.app.Logger() }

// BookingPlan is what importing one extracted booking would save: the trip it
// goes to, and the records, built but not saved.
type BookingPlan struct {
	Kind       string           `json:"kind"`
	Timestamps []TimestampTrace `json:"timestamps"`
	Trip       TripMatch        `json:"trip"`
	WouldSave  bool             `json:"wouldSave"`

	trip        *bt.Trip
	attachments []*core.Record
	expense     *core.Record
	entity      *core.Record
}

// Timestamp flags, for values the page should point out.
const (
	FlagNone   = ""
	FlagOffset = "offset"
	// FlagZoneMismatch is an offset the booking's own time zone is not at on
	// that date: the model may have read the email wrong.
	FlagZoneMismatch = "zone_mismatch"
	FlagUnparseable  = "unparseable"
	FlagMissing      = "missing"
	FlagDateOnly     = "date_only"
)

// TimestampTrace follows one timestamp from the model's answer to the stored
// value. Surmai stores a booking's local wall-clock time as if it were UTC
// (see backend/localtime), so the time is kept as the email has it: a value
// the model gives with a UTC offset keeps its clock time, and the offset is
// only checked against the booking's time zone.
type TimestampTrace struct {
	Field      string `json:"field"`
	StoredAs   string `json:"storedAs"`
	ModelValue string `json:"modelValue"`
	Parsed     string `json:"parsed"`
	Stored     string `json:"stored"`
	ShownAs    string `json:"shownAs"`
	Offset     string `json:"offset"`
	Flag       string `json:"flag"`
	Message    string `json:"message"`

	// The model's offset in seconds, when it gave one other than UTC
	offsetSeconds int
	hasOffset     bool
}

var utcSuffix = regexp.MustCompile(`(?i)(z|[+-]00:?00)$`)

// traceTimestamp parses the model's value the way the importers do, with
// types.ParseDateTime, and records each step. ParseDateTime never returns an
// error: a value it cannot read becomes an empty date.
func traceTimestamp(field, storedAs, modelValue string) (TimestampTrace, types.DateTime) {
	parsed, _ := types.ParseDateTime(modelValue)
	trace := TimestampTrace{
		Field:      field,
		StoredAs:   storedAs,
		ModelValue: modelValue,
		Stored:     parsed.String(),
	}

	if parsed.IsZero() {
		if strings.TrimSpace(modelValue) == "" {
			trace.Flag = FlagMissing
			trace.Message = "The model gave no value. It is stored as an empty date, which no trip can match."
		} else {
			trace.Flag = FlagUnparseable
			trace.Message = "This is not a timestamp the importer can read. It is stored as an empty date, which no trip can match."
		}
		return trace, parsed
	}

	t := parsed.Time()
	trace.Parsed = t.Format(time.RFC3339)

	_, offsetSeconds := t.Zone()
	switch {
	case offsetSeconds != 0:
		// Keep the clock time the email gives. Applying the offset would
		// store it as an instant and show it shifted by the offset.
		parsed, _ = types.ParseDateTime(localtime.Stored(t))
		trace.Offset = t.Format("-07:00")
		trace.Flag = FlagOffset
		trace.offsetSeconds = offsetSeconds
		trace.hasOffset = true
		trace.Message = fmt.Sprintf(
			"The model gave a UTC offset of %s. Surmai keeps the local time as written, %s.",
			trace.Offset, t.Format("2006-01-02 15:04"))
	case utcSuffix.MatchString(strings.TrimSpace(modelValue)):
		trace.Offset = "Z"
	}
	trace.Stored = parsed.String()
	trace.ShownAs = parsed.Time().UTC().Format("2006-01-02 15:04")

	if trace.Flag == FlagNone && !strings.Contains(modelValue, ":") {
		trace.Flag = FlagDateOnly
		trace.Message = "The model gave a date without a time, so it is stored as midnight."
	}

	return trace, parsed
}

// TripMatch says which trip a booking would be attached to, and why.
type TripMatch struct {
	Found      bool            `json:"found"`
	TripId     string          `json:"tripId,omitempty"`
	TripName   string          `json:"tripName,omitempty"`
	Start      string          `json:"start"`
	End        string          `json:"end"`
	Reason     string          `json:"reason"`
	Candidates []TripCandidate `json:"candidates"`
}

// TripCandidate is one of the user's trips, and whether it spans the booking.
type TripCandidate struct {
	Id        string `json:"id"`
	Name      string `json:"name"`
	StartDate string `json:"startDate"`
	EndDate   string `json:"endDate"`
	Covers    bool   `json:"covers"`
	Why       string `json:"why"`
}

// A booking's times are local times, and a trip's days are local days, so a
// trip spans a booking that starts on or after its first day and ends on or
// before its last. A trip whose days were never worked out falls back to its
// legacy dates.
const tripMatchFilter = "((startDay != '' && startDay <= {:startTimestamp} && endDay >= {:endDay}) || " +
	"(startDay = '' && startDate <= {:startTimestamp} && endDate >= {:endTimestamp})) && " +
	"(ownerId = {:userId} || collaborators.id ?= {:userId})"

func findMatchingTrip(app Reader, user *core.Record, startTimestamp types.DateTime, endTimestamp types.DateTime) (*bt.Trip, error) {
	trip := bt.Trip{}
	result, err := app.FindFirstRecordByFilter("trips", tripMatchFilter,
		dbx.Params{
			"startTimestamp": startTimestamp,
			"endTimestamp":   endTimestamp,
			"endDay":         dayOf(endTimestamp),
			"userId":         user.Id,
		})

	if err != nil {
		return nil, err
	}

	trip.Id = result.Id
	trip.Name = result.GetString("name")
	trip.Description = result.GetString("description")
	destinationsStr := result.GetString("destinations")

	var destinations []bt.Destination
	err = json.Unmarshal([]byte(destinationsStr), &destinations)
	if err != nil {
		return nil, fmt.Errorf("failed to unmarshal destinations: %w", err)
	}

	trip.Destinations = destinations

	return &trip, nil
}

// maxTripCandidates caps how many of the user's trips a plan lists.
const maxTripCandidates = 25

// matchTrip finds the trip a booking would go to, as the importers always
// have, and lists the user's trips with why each does or does not span it.
func matchTrip(app Reader, user *core.Record, start, end types.DateTime) (*bt.Trip, TripMatch) {
	match := TripMatch{Start: start.String(), End: end.String(), Candidates: []TripCandidate{}}

	if user == nil {
		match.Reason = "There is no Surmai user for this email, so there are no trips to match."
		return nil, match
	}

	trip, err := findMatchingTrip(app, user, start, end)
	if err != nil {
		app.Logger().Error(fmt.Sprintf("Could not find matching trip: %v", err))
	}

	records, _ := app.FindRecordsByFilter("trips", "ownerId = {:userId} || collaborators.id ?= {:userId}", "-startDate", maxTripCandidates, 0,
		dbx.Params{"userId": user.Id})
	for _, record := range records {
		match.Candidates = append(match.Candidates, tripCandidate(record, start, end))
	}

	switch {
	case trip != nil:
		match.Found = true
		match.TripId = trip.Id
		match.TripName = trip.Name
		match.Reason = fmt.Sprintf("“%s” is a trip of %s that starts on or before %s and ends on or after %s. A booking goes to the first such trip.",
			trip.Name, user.GetString("email"), match.Start, match.End)
	case start.IsZero() || end.IsZero():
		match.Reason = "A start or end time could not be read, so no trip can match and nothing would be imported."
	case err != nil && !isNoRows(err):
		match.Reason = fmt.Sprintf("Looking up the trip failed: %v", err)
	default:
		match.Reason = fmt.Sprintf("None of the trips of %s starts on or before %s and ends on or after %s, so nothing would be imported.",
			user.GetString("email"), match.Start, match.End)
	}

	return trip, match
}

func isNoRows(err error) bool {
	return errors.Is(err, sql.ErrNoRows)
}

// dayOf gives the stored form of a local time's day.
func dayOf(dt types.DateTime) string {
	if dt.IsZero() {
		return ""
	}
	return tripdates.Day(localtime.Wall(dt.Time())).Format(types.DefaultDateLayout)
}

func tripCandidate(record *core.Record, start, end types.DateTime) TripCandidate {
	tripStart := record.GetDateTime("startDate")
	tripEnd := record.GetDateTime("endDate")
	if first, last := record.GetDateTime("startDay"), record.GetDateTime("endDay"); !first.IsZero() && !last.IsZero() {
		// Compare days with days: the trip covers all of its last day
		tripStart, tripEnd = first, last.Add(24*time.Hour-time.Millisecond)
	}
	candidate := TripCandidate{
		Id:        record.Id,
		Name:      record.GetString("name"),
		StartDate: tripStart.String(),
		EndDate:   tripEnd.String(),
	}

	var reasons []string
	if start.IsZero() || end.IsZero() {
		reasons = append(reasons, "the booking has no readable start or end")
	}
	if !start.IsZero() && tripStart.After(start) {
		reasons = append(reasons, fmt.Sprintf("starts after the booking starts (%s)", start.String()))
	}
	if !end.IsZero() && tripEnd.Before(end) {
		reasons = append(reasons, fmt.Sprintf("ends before the booking ends (%s)", end.String()))
	}

	candidate.Covers = len(reasons) == 0
	if candidate.Covers {
		candidate.Why = "spans the booking"
	} else {
		candidate.Why = strings.Join(reasons, "; ")
	}
	return candidate
}

// newPlan starts a plan for one booking: it parses the two timestamps the way
// the importers do and finds the trip they fall in.
func newPlan(app Reader, kind string, user *core.Record, start, end TimestampTrace, startAt, endAt types.DateTime) *BookingPlan {
	plan := &BookingPlan{Kind: kind, Timestamps: []TimestampTrace{start, end}}
	plan.trip, plan.Trip = matchTrip(app, user, startAt, endAt)
	plan.WouldSave = plan.trip != nil
	return plan
}

// tripId is the trip a planned record is for: empty when no trip matched, so
// the timestamps can still be shown.
func (plan *BookingPlan) tripId() string {
	if plan.trip == nil {
		return ""
	}
	return plan.trip.Id
}

// destinations are the matched trip's destinations, for the place lookups.
func (plan *BookingPlan) destinationsTrip() *bt.Trip {
	if plan.trip == nil {
		return &bt.Trip{}
	}
	return plan.trip
}

func planAttachments(app Reader, plan *BookingPlan, attachments []bt.EmailAttachment) {
	if len(attachments) == 0 {
		return
	}

	attachmentsCollection, _ := app.FindCollectionByNameOrId("trip_attachments")
	for _, emailAttachment := range attachments {
		file, _ := filesystem.NewFileFromBytes(emailAttachment.Content, emailAttachment.Name)
		attachmentsRecord := core.NewRecord(attachmentsCollection)
		attachmentsRecord.Set("trip", plan.tripId())
		attachmentsRecord.Set("name", emailAttachment.Name)
		attachmentsRecord.Set("file", file)
		plan.attachments = append(plan.attachments, attachmentsRecord)
	}
}

func planExpense(app Reader, plan *BookingPlan, category, name string, cost bt.Cost) {
	costValue := map[string]interface{}{
		"value":    cost.Value,
		"currency": cost.Currency,
	}

	expensesCollection, _ := app.FindCollectionByNameOrId("trip_expenses")
	expensesRecord := core.NewRecord(expensesCollection)
	expensesRecord.Set("trip", plan.tripId())
	expensesRecord.Set("category", category)
	expensesRecord.Set("cost", costValue)
	expensesRecord.Set("name", name)
	expensesRecord.Set("occurredOn", types.NowDateTime())
	plan.expense = expensesRecord
}

// planEntity builds the booking's own record. Its expenseId and
// attachmentReferences are filled in when the plan is saved.
func planEntity(app Reader, plan *BookingPlan, collection string, fields map[string]any) {
	entityCollection, _ := app.FindCollectionByNameOrId(collection)
	entity := core.NewRecord(entityCollection)
	entity.Set("trip", plan.tripId())
	for key, value := range fields {
		entity.Set(key, value)
	}
	plan.entity = entity
	checkOffsets(app, plan, entity)
}

// zoneFields gives the zone field each booking time is in.
var zoneFields = map[string]string{
	"departureTime": "departureTimezone",
	"arrivalTime":   "arrivalTimezone",
	"startDate":     "timezone",
	"endDate":       "timezone",
}

// checkOffsets compares each offset the model gave with the booking's time
// zone, as the save hook will work it out from the airport, place or trip.
// It only explains: the clock time is kept either way.
func checkOffsets(app Reader, plan *BookingPlan, entity *core.Record) {
	resolver := &timezones.Resolver{App: app}
	zones := resolver.Resolve(entity)
	for i := range plan.Timestamps {
		trace := &plan.Timestamps[i]
		if !trace.hasOffset {
			continue
		}
		zone := zones[zoneFields[trace.StoredAs]].Name
		stored, _ := types.ParseDateTime(trace.Stored)
		instant, known := localtime.Instant(stored.Time(), zone)
		if !known {
			trace.Message += " Nothing about the booking's place gives its time zone, so the offset could not be checked."
			continue
		}
		if _, offset := instant.Zone(); offset != trace.offsetSeconds {
			trace.Flag = FlagZoneMismatch
			trace.Message = fmt.Sprintf(
				"The model gave a UTC offset of %s, but %s is at %s then. Surmai keeps the local time as written, %s: check it against the email.",
				trace.Offset, zone, instant.Format("-07:00"), stored.Time().UTC().Format("2006-01-02 15:04"))
			continue
		}
		trace.Message += fmt.Sprintf(" The offset matches %s.", zone)
	}
}

// SaveBookingPlan saves a plan's records in one transaction: the attachments,
// then the expense, then the booking that refers to both. It is the only step
// of an import that writes, and a dry run never calls it.
func SaveBookingPlan(app core.App, plan *BookingPlan) error {
	if plan.trip == nil || plan.entity == nil {
		return fmt.Errorf("there is no matching trip to save the %s to", plan.Kind)
	}

	return app.RunInTransaction(func(txApp core.App) error {
		attachmentIds := make([]string, 0, len(plan.attachments))
		for _, attachment := range plan.attachments {
			if err := txApp.Save(attachment); err != nil {
				continue
			}
			attachmentIds = append(attachmentIds, attachment.Id)
		}

		expenseId := ""
		if plan.expense != nil {
			if err := txApp.Save(plan.expense); err == nil {
				expenseId = plan.expense.Id
			}
		}

		plan.entity.Set("expenseId", expenseId)
		plan.entity.Set("attachmentReferences", attachmentIds)
		return txApp.Save(plan.entity)
	})
}

// importPlans saves each booking's plan in turn. A booking with no matching
// trip is skipped; a failed save stops the rest, as the importers always have.
func importPlans[T any](app core.App, bookings []T, plan func(T) *BookingPlan) {
	for _, booking := range bookings {
		bookingPlan := plan(booking)
		if bookingPlan.trip == nil {
			continue
		}
		if err := SaveBookingPlan(app, bookingPlan); err != nil {
			return
		}
	}
}

// placeMetadata is how a fuzzy-matched destination is kept in a booking's metadata.
func placeMetadata(place *bt.Destination) map[string]string {
	return map[string]string{
		"name":        place.Name,
		"id":          place.Id,
		"stateName":   place.StateName,
		"countryName": place.CountryName,
		"timezone":    place.TimeZone,
		"latitude":    place.Latitude,
		"longitude":   place.Longitude,
	}
}
