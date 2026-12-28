package travellers

import (
	"slices"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// Fields that name travellers, in the records a client can save.
var travellerFields = map[string][]string{
	"trips":            {"travellers"},
	"transportations":  {"travellers", "bookedBy"},
	"lodgings":         {"travellers", "bookedBy"},
	"activities":       {"travellers", "bookedBy"},
	"trip_list_items":  {"traveller"},
	expensesCollection: {"splits", "paidBy"},
}

// BindHooks makes a save that still names a merged profile name the one it
// became part of. A device that was offline during the merge, or a tab opened
// before it, does not know the profile is gone: its bookings would be refused,
// and the shares of its expenses would name nobody.
//
// It also keeps the owner of a profile from deleting it while it has a share
// in an expense.
func BindHooks(app core.App) {
	app.OnRecordDeleteRequest(profilesCollection).BindFunc(guardDelete)
	for collection, fields := range travellerFields {
		redirect := func(e *core.RecordEvent) error {
			for _, field := range fields {
				if err := redirectRecord(e.App, e.Record, field); err != nil {
					return err
				}
			}
			return e.Next()
		}
		app.OnRecordCreate(collection).BindFunc(redirect)
		app.OnRecordUpdate(collection).BindFunc(redirect)
	}
}

func redirectRecord(app core.App, record *core.Record, field string) error {
	if record.Collection().Fields.GetByName(field) == nil {
		return nil
	}
	if field == "splits" {
		shares := sharesOf(record)
		to, err := mergedInto(app, idsInShares(shares))
		if err != nil || len(to) == 0 {
			return err
		}
		shares, _ = redirectShares(shares, to)
		record.Set(field, shares)
		return nil
	}
	ids := record.GetStringSlice(field)
	to, err := mergedInto(app, ids)
	if err != nil || len(to) == 0 {
		return err
	}
	record.Set(field, replaceIds(ids, to))
	return nil
}

// Redirect returns a value a device sends for a field with any merged profiles
// in it replaced. Offline changes also carry the value the device saw before,
// which has to be redirected too, or the merge would look like someone else's
// change to the same field.
func Redirect(app core.App, collection, field string, value any) (any, error) {
	if !slices.Contains(travellerFields[collection], field) {
		return value, nil
	}
	// A field with one traveller holds the id itself
	if id, ok := value.(string); ok {
		to, err := mergedInto(app, []string{id})
		if err != nil || to[id] == "" {
			return value, err
		}
		return to[id], nil
	}
	list, ok := value.([]any)
	if !ok {
		return value, nil
	}

	if field == "splits" {
		shares := make([]map[string]any, 0, len(list))
		for _, entry := range list {
			share, ok := entry.(map[string]any)
			if !ok {
				return value, nil
			}
			shares = append(shares, share)
		}
		to, err := mergedInto(app, idsInShares(shares))
		if err != nil || len(to) == 0 {
			return value, err
		}
		shares, _ = redirectShares(shares, to)
		return shares, nil
	}

	ids := make([]string, 0, len(list))
	for _, entry := range list {
		id, ok := entry.(string)
		if !ok {
			return value, nil
		}
		ids = append(ids, id)
	}
	to, err := mergedInto(app, ids)
	if err != nil || len(to) == 0 {
		return value, err
	}
	return replaceIds(ids, to), nil
}

func idsInShares(shares []map[string]any) []string {
	ids := make([]string, 0, len(shares))
	for _, share := range shares {
		if id, _ := share[travellerKey].(string); id != "" {
			ids = append(ids, id)
		}
	}
	return ids
}

// mergedInto returns, for those of the profiles that were merged, the profile
// each became part of.
func mergedInto(app core.App, ids []string) (map[string]string, error) {
	if len(ids) == 0 {
		return nil, nil
	}
	if _, err := app.FindCachedCollectionByNameOrId(mergedCollection); err != nil {
		// An earlier migration is saving trips, before the collection exists
		return nil, nil
	}
	var rows []struct {
		RemovedId string `db:"removedId"`
		Profile   string `db:"profile"`
	}
	values := make([]any, len(ids))
	for i, id := range ids {
		values[i] = id
	}
	err := app.DB().Select("removedId", "profile").From(mergedCollection).Where(dbx.In("removedId", values...)).All(&rows)
	if err != nil {
		return nil, err
	}
	to := map[string]string{}
	for _, row := range rows {
		to[row.RemovedId] = row.Profile
	}
	return to, nil
}
