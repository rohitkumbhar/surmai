package assistant

import (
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
// goes to, and the records, built but not saved, in the order they are saved.
type BookingPlan struct {
	Kind       string           `json:"kind"`
	Timestamps []TimestampTrace `json:"timestamps"`
	Trip       TripMatch        `json:"trip"`
	WouldSave  bool             `json:"wouldSave"`
	Records    []PlannedRecord  `json:"records"`

	trip        *bt.Trip
	attachments []*core.Record
	expense     *core.Record
	entity      *core.Record
}

// PlannedRecord is one record a plan would save, with its fields as they
// would be written. Ids that only exist once an earlier record is saved are
// shown as placeholders.
type PlannedRecord struct {
	Collection string         `json:"collection"`
	Role       string         `json:"role"`
	Fields     map[string]any `json:"fields"`
}

// The roles a planned record plays.
const (
	RoleAttachment = "attachment"
	RoleExpense    = "expense"
	RoleBooking    = "booking"
)

// Timestamp flags, for values the page should point out.
const (
	FlagNone        = ""
	FlagOffset      = "offset"
	FlagUnparseable = "unparseable"
	FlagMissing     = "missing"
	FlagDateOnly    = "date_only"
)

// TimestampTrace follows one timestamp from the model's answer to the stored
// value. Surmai stores a booking's local wall-clock time as if it were UTC
// (see src/lib/time.ts), so a value the model gives with a UTC offset is moved
// by that offset when it is stored.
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
	trace.ShownAs = t.UTC().Format("2006-01-02 15:04")

	_, offsetSeconds := t.Zone()
	switch {
	case offsetSeconds != 0:
		trace.Offset = t.Format("-07:00")
		trace.Flag = FlagOffset
		trace.Message = fmt.Sprintf(
			"The model gave a UTC offset of %s. Surmai stores local times as if they were UTC, so the offset is applied when the value is stored: Surmai will show %s instead of the %s in the email.",
			trace.Offset, trace.ShownAs, t.Format("2006-01-02 15:04"))
	case utcSuffix.MatchString(strings.TrimSpace(modelValue)):
		trace.Offset = "Z"
	}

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

const tripMatchFilter = "startDate <= {:startTimestamp} && endDate >= {:endTimestamp} && (ownerId = {:userId} || collaborators.id ?= {:userId})"

func findMatchingTrip(app Reader, user *core.Record, startTimestamp types.DateTime, endTimestamp types.DateTime) (*bt.Trip, error) {
	trip := bt.Trip{}
	result, err := app.FindFirstRecordByFilter("trips", tripMatchFilter,
		dbx.Params{
			"startTimestamp": startTimestamp,
			"endTimestamp":   endTimestamp,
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

func tripCandidate(record *core.Record, start, end types.DateTime) TripCandidate {
	tripStart := record.GetDateTime("startDate")
	tripEnd := record.GetDateTime("endDate")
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
	plan := &BookingPlan{Kind: kind, Timestamps: []TimestampTrace{start, end}, Records: []PlannedRecord{}}
	plan.trip, plan.Trip = matchTrip(app, user, startAt, endAt)
	plan.WouldSave = plan.trip != nil
	return plan
}

// tripId is the trip a planned record is for: empty when no trip matched, so
// the records can still be shown.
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
	plan.Records = plan.export()
}

// export lists the plan's records as they would be written.
func (plan *BookingPlan) export() []PlannedRecord {
	records := []PlannedRecord{}
	attachmentIds := []string{}
	for i, attachment := range plan.attachments {
		fields := exportFields(attachment)
		if file, ok := attachment.Get("file").(*filesystem.File); ok && file != nil {
			fields["file"] = map[string]any{"name": file.OriginalName, "size": file.Size}
		}
		records = append(records, PlannedRecord{Collection: "trip_attachments", Role: RoleAttachment, Fields: fields})
		attachmentIds = append(attachmentIds, fmt.Sprintf("<new trip_attachments record %d>", i+1))
	}

	expenseId := ""
	if plan.expense != nil {
		records = append(records, PlannedRecord{Collection: "trip_expenses", Role: RoleExpense, Fields: exportFields(plan.expense)})
		expenseId = "<new trip_expenses record>"
	}

	if plan.entity != nil {
		fields := exportFields(plan.entity)
		fields["expenseId"] = expenseId
		fields["attachmentReferences"] = attachmentIds
		records = append(records, PlannedRecord{Collection: plan.entity.Collection().Name, Role: RoleBooking, Fields: fields})
	}

	return records
}

// exportFields gives a record's field values as they would be written,
// leaving out the ones the database fills in.
func exportFields(record *core.Record) map[string]any {
	fields := record.FieldsData()
	for _, generated := range []string{"id", "created", "updated"} {
		delete(fields, generated)
	}
	return fields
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
