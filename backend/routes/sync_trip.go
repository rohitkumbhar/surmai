package routes

import (
	"backend/access"
	"backend/timezones"
	"backend/travellers"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"reflect"
	"slices"
	"sort"
	"strings"

	validation "ganigeorgiev.com/pocketbase/ozzo-validation/v4"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/list"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/router"
)

// The most changes accepted in one request, as many as the web app sends. A
// device that has more sends them in several requests, so that one request
// does not hold the database's write lock for long.
const maxSyncChanges = 100

// Collections whose records a device can create, edit and delete while offline.
var syncedCollections = map[string]bool{
	"trip_expenses":   true,
	"transportations": true,
	"lodgings":        true,
	"activities":      true,
	"trip_list_items": true,
	journalCollection: true,
}

// The notes people write about the days of a trip. Each is its author's.
const journalCollection = "trip_journal"

// Of the trip itself only the notes can be edited offline.
var syncedTripFields = map[string]bool{"notes": true}

type syncFieldChange struct {
	Old any `json:"old"`
	New any `json:"new"`
}

// syncChange is one change made on a device while it could not reach the server.
//
//   - create: Data holds the new record. RecordId was chosen by the device, so
//     sending the same change again finds the record and does not create another.
//   - update: Fields holds each changed field with the value the device saw
//     before the change and the value it was changed to.
//   - delete: Seen holds the record as the device last saw it.
type syncChange struct {
	Id         string                     `json:"id"`
	Collection string                     `json:"collection"`
	RecordId   string                     `json:"recordId"`
	Action     string                     `json:"action"`
	Data       map[string]any             `json:"data"`
	Fields     map[string]syncFieldChange `json:"fields"`
	Seen       map[string]any             `json:"seen"`
}

type syncRequest struct {
	Changes []syncChange `json:"changes"`
}

// syncConflict is a field someone else changed since the device last saw it.
type syncConflict struct {
	Field  string `json:"field"`
	Old    any    `json:"old"`
	Mine   any    `json:"mine"`
	Theirs any    `json:"theirs"`
}

const (
	statusApplied  = "applied"
	statusConflict = "conflict"
	statusRejected = "rejected"
)

type syncResult struct {
	Id     string `json:"id"`
	Status string `json:"status"`
	// Fields that were not applied because the server no longer has the old value
	Conflicts []syncConflict `json:"conflicts,omitempty"`
	// The record was deleted on the server, so an edit could not be applied
	Deleted bool   `json:"deleted,omitempty"`
	Message string `json:"message,omitempty"`
	// The record as the server now has it, when it still exists
	Record *core.Record `json:"record,omitempty"`
}

type syncResponse struct {
	Results []syncResult `json:"results"`
}

// rejection is a change the server refuses. It is reported for that change
// alone, so that one bad change does not hold back the others.
type rejection struct{ message string }

func (r rejection) Error() string { return r.message }

func reject(format string, args ...any) error {
	return rejection{message: fmt.Sprintf(format, args...)}
}

// SyncTrip applies changes a device made while offline.
//
// A field is only changed when the server still has the value the device saw
// before changing it. Someone else's change to another field of the same
// record is kept. A field both changed, or an edit to a record that was
// deleted, is returned as a conflict for the user to resolve. Nothing the
// device did not see is overwritten.
//
// Every change can be sent again: a record that already exists is not created
// twice, a field that already has the new value is left alone and a record
// that is already gone counts as deleted.
//
// Someone who may only read the trip can tick their own list entries and write
// their own journal notes. Their other changes are refused.
func SyncTrip(e *core.RequestEvent) error {
	trip := e.Get("trip").(*core.Record)

	var req syncRequest
	if err := e.BindBody(&req); err != nil {
		return e.BadRequestError("Invalid sync request", err)
	}
	if len(req.Changes) > maxSyncChanges {
		return e.BadRequestError(fmt.Sprintf("Send at most %d changes at a time", maxSyncChanges), nil)
	}

	canEdit, err := access.CanEditTrip(e.App, e.Auth, trip)
	if err != nil {
		return e.InternalServerError("Could not check access to the trip", err)
	}
	// Without any change they could make, they may not use this at all: the
	// device then says that the trip can no longer be edited
	if !canEdit && !slices.ContainsFunc(req.Changes, func(change syncChange) bool {
		return isTick(change) || change.Collection == journalCollection
	}) {
		return e.ForbiddenError("Cannot access this trip", nil)
	}

	results := make([]syncResult, 0, len(req.Changes))
	err = e.App.RunInTransaction(func(txApp core.App) error {
		for _, change := range req.Changes {
			apply := applySyncChange
			if change.Collection == journalCollection {
				apply = func(txApp core.App, tripId string, change syncChange) (syncResult, error) {
					return applyJournalChange(txApp, tripId, change, e.Auth)
				}
			} else if !canEdit {
				apply = func(txApp core.App, tripId string, change syncChange) (syncResult, error) {
					return applyTick(txApp, tripId, change, e.Auth)
				}
			}
			result, err := apply(txApp, trip.Id, change)
			var refused rejection
			if errors.As(err, &refused) {
				result = syncResult{Status: statusRejected, Message: refused.message}
			} else if err != nil {
				return err
			}
			result.Id = change.Id
			results = append(results, result)
		}
		return nil
	})
	if err != nil {
		return e.InternalServerError("Could not apply the changes", err)
	}

	return e.JSON(http.StatusOK, syncResponse{Results: results})
}

// isTick tells whether a change does nothing but tick or untick a list entry.
func isTick(change syncChange) bool {
	_, done := change.Fields["done"]
	return change.Collection == "trip_list_items" && change.Action == "update" && done && len(change.Fields) == 1
}

// applyTick applies a change of someone who may only read the trip: a tick of
// an entry the collection's rule lets them change, which is one of their own.
func applyTick(txApp core.App, tripId string, change syncChange, user *core.Record) (syncResult, error) {
	if !isTick(change) {
		return syncResult{}, reject("only the trip's owner and collaborators can change this")
	}
	collection, err := txApp.FindCollectionByNameOrId(change.Collection)
	if err != nil {
		return syncResult{}, err
	}
	record, err := findInTrip(txApp, collection, tripId, change.RecordId)
	if err != nil {
		return syncResult{}, err
	}
	if record == nil {
		// Deleted meanwhile. There is nothing to tick, and it is not theirs to bring back
		return syncResult{Status: statusApplied}, nil
	}
	allowed, err := txApp.CanAccessRecord(record, access.RequestInfo(user), collection.UpdateRule)
	if err != nil {
		return syncResult{}, err
	}
	if !allowed {
		return syncResult{}, reject("you can only tick what is yours to do or to pack")
	}
	return applySyncChange(txApp, tripId, change)
}

// applyJournalChange applies a change to the journal as the collection's rules
// would: a new note is by whoever sends it, and an existing one is changed or
// deleted only by those the rules let.
func applyJournalChange(txApp core.App, tripId string, change syncChange, user *core.Record) (syncResult, error) {
	collection, err := txApp.FindCollectionByNameOrId(journalCollection)
	if err != nil {
		return syncResult{}, err
	}

	if change.Action == "create" {
		if change.Data == nil {
			change.Data = map[string]any{}
		}
		change.Data["author"] = user.Id
		return applySyncChange(txApp, tripId, change)
	}

	for _, name := range []string{"author", "authorName"} {
		if _, ok := change.Fields[name]; ok {
			return syncResult{}, reject("field %q cannot be changed", name)
		}
	}
	record, err := findInTrip(txApp, collection, tripId, change.RecordId)
	if err != nil {
		return syncResult{}, err
	}
	if record != nil {
		rule := collection.UpdateRule
		if change.Action == "delete" {
			rule = collection.DeleteRule
		}
		allowed, err := txApp.CanAccessRecord(record, access.RequestInfo(user), rule)
		if err != nil {
			return syncResult{}, err
		}
		if !allowed {
			return syncResult{}, reject("only the person who wrote this note can change it")
		}
	}
	return applySyncChange(txApp, tripId, change)
}

func applySyncChange(txApp core.App, tripId string, change syncChange) (syncResult, error) {
	if change.Id == "" {
		return syncResult{}, reject("change id is required")
	}
	if change.RecordId == "" {
		return syncResult{}, reject("recordId is required")
	}

	if change.Collection == "trips" {
		if change.Action != "update" || change.RecordId != tripId {
			return syncResult{}, reject("only the notes of this trip can be changed")
		}
		for name := range change.Fields {
			if !syncedTripFields[name] {
				return syncResult{}, reject("trip field %q cannot be changed offline", name)
			}
		}
	} else if !syncedCollections[change.Collection] {
		return syncResult{}, reject("%q cannot be changed offline", change.Collection)
	}

	collection, err := txApp.FindCollectionByNameOrId(change.Collection)
	if err != nil {
		return syncResult{}, err
	}

	if err := redirectMergedTravellers(txApp, change); err != nil {
		return syncResult{}, err
	}

	switch change.Action {
	case "create":
		return syncCreate(txApp, collection, tripId, change)
	case "update":
		return syncUpdate(txApp, collection, tripId, change)
	case "delete":
		return syncDelete(txApp, collection, tripId, change)
	default:
		return syncResult{}, reject("unknown action %q", change.Action)
	}
}

// redirectMergedTravellers points a change made before an administrator merged
// traveller profiles at the profile that was kept, both in what the device
// saw and in what it changed that to.
func redirectMergedTravellers(txApp core.App, change syncChange) error {
	redirect := func(name string, value any) (any, error) {
		return travellers.Redirect(txApp, change.Collection, name, value)
	}
	for _, values := range []map[string]any{change.Data, change.Seen} {
		for name, value := range values {
			redirected, err := redirect(name, value)
			if err != nil {
				return err
			}
			values[name] = redirected
		}
	}
	for name, field := range change.Fields {
		var err error
		if field.Old, err = redirect(name, field.Old); err != nil {
			return err
		}
		if field.New, err = redirect(name, field.New); err != nil {
			return err
		}
		change.Fields[name] = field
	}
	return nil
}

// findInTrip returns nil without an error when there is no such record. Any
// other error fails the request, so that a database that is busy for a moment
// does not make a record look deleted.
func findInTrip(txApp core.App, collection *core.Collection, tripId, recordId string) (*core.Record, error) {
	record, err := txApp.FindRecordById(collection, recordId)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}

	owner := record.GetString("trip")
	if collection.Name == "trips" {
		owner = record.Id
	}
	if owner != tripId {
		return nil, reject("%s %s is not in this trip", collection.Name, recordId)
	}

	return record, nil
}

// editableField returns the field a device may set, or a rejection.
func editableField(collection *core.Collection, name string) (core.Field, error) {
	field := collection.Fields.GetByName(name)
	if field == nil {
		return nil, reject("%s has no field %q", collection.Name, name)
	}

	switch {
	case name == "id" || name == "trip" || field.GetSystem() || field.GetHidden():
		return nil, reject("field %q cannot be changed", name)
	case field.Type() == core.FieldTypeFile, field.Type() == core.FieldTypeAutodate, field.Type() == core.FieldTypePassword:
		// Files are uploaded with the save routes, not synced
		return nil, reject("field %q cannot be changed offline", name)
	}

	return field, nil
}

// checkRelations refuses a reference to a record of another trip, which would
// otherwise let a user attach someone else's expense or attachment to their own.
func checkRelations(txApp core.App, field core.Field, record *core.Record, tripId string) error {
	relation, ok := field.(*core.RelationField)
	if !ok {
		return nil
	}

	target, err := txApp.FindCollectionByNameOrId(relation.CollectionId)
	if err != nil {
		return err
	}
	if target.Fields.GetByName("trip") == nil {
		return nil
	}

	for _, id := range list.ToUniqueStringSlice(record.Get(field.GetName())) {
		related, err := txApp.FindRecordById(target, id)
		if err != nil {
			// Saving reports a missing record
			continue
		}
		if related.GetString("trip") != tripId {
			return reject("%s %s is not in this trip", target.Name, id)
		}
	}
	return nil
}

// normalize turns a value into the form the field stores it in, so that, for
// example, two spellings of the same date compare equal.
func normalize(field core.Field, record *core.Record, value any) (any, error) {
	prepared, err := field.PrepareValue(record, value)
	if err != nil {
		return nil, err
	}

	encoded, err := json.Marshal(prepared)
	if err != nil {
		return nil, err
	}

	var decoded any
	if err := json.Unmarshal(encoded, &decoded); err != nil {
		return nil, err
	}
	return decoded, nil
}

func sameValue(field core.Field, record *core.Record, a, b any) bool {
	left, err := normalize(field, record, a)
	if err != nil {
		return false
	}
	right, err := normalize(field, record, b)
	if err != nil {
		return false
	}
	return reflect.DeepEqual(left, right)
}

// exported returns a field's value as the API would send it.
func exported(field core.Field, record *core.Record) any {
	value, err := normalize(field, record, record.Get(field.GetName()))
	if err != nil {
		return nil
	}
	return value
}

func sortedKeys[V any](values map[string]V) []string {
	keys := make([]string, 0, len(values))
	for key := range values {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	return keys
}

// saveOrReject saves a record, and rejects the change when the record is not
// valid. Any other error, such as the database being busy, fails the request,
// so that the device sends the change again.
func saveOrReject(txApp core.App, record *core.Record) error {
	err := txApp.Save(record)
	if err == nil {
		return nil
	}

	var invalid validation.Errors
	if errors.As(err, &invalid) {
		return rejection{message: describeInvalid(invalid)}
	}
	var refused *router.ApiError
	if errors.As(err, &refused) {
		return rejection{message: refused.Message}
	}
	return err
}

// describeInvalid says which fields are not valid and why, as in "name: cannot
// be blank", for the person whose change it was.
func describeInvalid(invalid validation.Errors) string {
	parts := make([]string, 0, len(invalid))
	for _, name := range sortedKeys(invalid) {
		message := strings.TrimSuffix(invalid[name].Error(), ".")
		if message != "" {
			message = strings.ToLower(message[:1]) + message[1:]
		}
		parts = append(parts, name+": "+message)
	}
	return strings.Join(parts, "; ")
}

func syncCreate(txApp core.App, collection *core.Collection, tripId string, change syncChange) (syncResult, error) {
	existing, err := findInTrip(txApp, collection, tripId, change.RecordId)
	if err != nil {
		return syncResult{}, err
	}
	if existing != nil {
		// Sent before, and the answer did not arrive
		return syncResult{Status: statusApplied, Record: existing}, nil
	}

	record := core.NewRecord(collection)
	record.Id = change.RecordId
	record.Set("trip", tripId)

	for _, name := range sortedKeys(change.Data) {
		field, err := editableField(collection, name)
		if err != nil {
			return syncResult{}, err
		}
		record.Set(name, change.Data[name])
		if err := checkRelations(txApp, field, record, tripId); err != nil {
			return syncResult{}, err
		}
	}

	if err := saveOrReject(txApp, record); err != nil {
		return syncResult{}, err
	}
	return syncResult{Status: statusApplied, Record: record}, nil
}

func syncUpdate(txApp core.App, collection *core.Collection, tripId string, change syncChange) (syncResult, error) {
	if len(change.Fields) == 0 {
		return syncResult{}, reject("an update needs at least one field")
	}

	record, err := findInTrip(txApp, collection, tripId, change.RecordId)
	if err != nil {
		return syncResult{}, err
	}

	if record == nil {
		conflicts := make([]syncConflict, 0, len(change.Fields))
		for _, name := range sortedKeys(change.Fields) {
			if _, err := editableField(collection, name); err != nil {
				return syncResult{}, err
			}
			value := change.Fields[name]
			conflicts = append(conflicts, syncConflict{Field: name, Old: value.Old, Mine: value.New})
		}
		return syncResult{Status: statusConflict, Deleted: true, Conflicts: conflicts}, nil
	}

	var conflicts []syncConflict
	changed := false
	for _, name := range sortedKeys(change.Fields) {
		field, err := editableField(collection, name)
		if err != nil {
			return syncResult{}, err
		}
		value := change.Fields[name]
		current := record.Get(name)

		switch {
		case sameValue(field, record, current, value.New):
			// Already applied, by an earlier attempt or by someone making the same change
		case sameValue(field, record, current, value.Old):
			record.Set(name, value.New)
			if err := checkRelations(txApp, field, record, tripId); err != nil {
				return syncResult{}, err
			}
			changed = true
		default:
			conflicts = append(conflicts, syncConflict{
				Field: name, Old: value.Old, Mine: value.New, Theirs: exported(field, record),
			})
		}
	}

	if changed {
		if err := saveOrReject(txApp, record); err != nil {
			return syncResult{}, err
		}
	}

	status := statusApplied
	if len(conflicts) > 0 {
		status = statusConflict
	}
	return syncResult{Status: status, Conflicts: conflicts, Record: record}, nil
}

func syncDelete(txApp core.App, collection *core.Collection, tripId string, change syncChange) (syncResult, error) {
	record, err := findInTrip(txApp, collection, tripId, change.RecordId)
	if err != nil {
		return syncResult{}, err
	}
	if record == nil {
		return syncResult{Status: statusApplied}, nil
	}

	// Deleting a record someone has changed since would throw their change away
	var conflicts []syncConflict
	for _, name := range sortedKeys(change.Seen) {
		if timezones.WorkedOut(record, name) {
			// Surmai changed this itself, such as when the trip's destinations did
			continue
		}
		field, err := editableField(collection, name)
		if err != nil {
			// The device sends the record as it saw it, which may include fields it cannot set
			continue
		}
		if !sameValue(field, record, record.Get(name), change.Seen[name]) {
			conflicts = append(conflicts, syncConflict{Field: name, Old: change.Seen[name], Theirs: exported(field, record)})
		}
	}
	if len(conflicts) > 0 {
		return syncResult{Status: statusConflict, Conflicts: conflicts, Record: record}, nil
	}

	if err := txApp.Delete(record); err != nil {
		return syncResult{}, reject("could not delete %s %s: %v", collection.Name, record.Id, err)
	}
	return syncResult{Status: statusApplied}, nil
}
