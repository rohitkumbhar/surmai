package datasets

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"os"
	"runtime/debug"
	"sync"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/types"
	"github.com/ringsaturn/tzf"
)

// SettingsKey is the surmai_settings record that says which list of each dataset
// was loaded last.
const SettingsKey = "datasets"

// ErrUnknown is for the name of a dataset there is not.
var ErrUnknown = errors.New("there is no such dataset")

type loadedList struct {
	List string         `json:"list"` // the start of its checksum
	At   types.DateTime `json:"at"`
}

type dataset struct {
	name, file string
	load       func(core.App, tzf.F) (int64, error)
}

var all = []dataset{
	{"places", PlacesFile, func(app core.App, _ tzf.F) (int64, error) { return LoadPlacesDataset(app) }},
	{"airports", "airports.json", LoadAirportsDataset},
	{"airlines", "airlines.json", func(app core.App, _ tzf.F) (int64, error) { return LoadAirlinesDataset(app) }},
}

// one keeps an update and an administrator from loading at the same time.
var one sync.Mutex

// Load puts the bundled list of a dataset in the database, and returns how many
// entries there are then.
func Load(app core.App, finder tzf.F, name string) (int64, error) {
	one.Lock()
	defer one.Unlock()
	for _, d := range all {
		if d.name == name {
			list, err := d.checksum()
			if err != nil {
				return 0, err
			}
			return d.loadList(app, finder, list)
		}
	}
	return 0, ErrUnknown
}

// Update loads the lists that changed since they were loaded, after an update of
// Surmai. A dataset without entries was never loaded, and stays that way. It
// returns the ones that failed, which keep what they have until the next try.
func Update(app core.App, finder tzf.F) map[string]error {
	one.Lock()
	defer one.Unlock()
	failed := map[string]error{}
	for _, d := range all {
		if count, err := app.CountRecords(d.name); err != nil || count == 0 {
			continue
		}
		list, err := d.checksum()
		if err == nil && list == loaded(app)[d.name].List {
			continue
		}
		if err == nil {
			_, err = d.loadList(app, finder, list)
		}
		if err != nil {
			failed[d.name] = err
		}
	}
	return failed
}

func (d dataset) checksum() (string, error) {
	content, err := os.ReadFile(datasetPath(d.file))
	if err != nil {
		return "", fmt.Errorf("could not read the %s dataset: %w", d.name, err)
	}
	sum := sha256.Sum256(content)
	return hex.EncodeToString(sum[:8]), nil
}

func (d dataset) loadList(app core.App, finder tzf.F, list string) (int64, error) {
	// Collects garbage early, as the smallest servers have 256 MB
	defer debug.SetGCPercent(debug.SetGCPercent(20))
	count, err := d.load(app, finder)
	if err != nil {
		return 0, err
	}
	lists := loaded(app)
	lists[d.name] = loadedList{List: list, At: types.NowDateTime()}
	record, err := app.FindRecordById("surmai_settings", SettingsKey)
	if err != nil {
		collection, err := app.FindCollectionByNameOrId("surmai_settings")
		if err != nil {
			return 0, err
		}
		record = core.NewRecord(collection)
		record.Id = SettingsKey
	}
	record.Set("value", lists)
	return count, app.Save(record)
}

func loaded(app core.App) map[string]loadedList {
	lists := map[string]loadedList{}
	if record, err := app.FindRecordById("surmai_settings", SettingsKey); err == nil {
		_ = record.UnmarshalJSONField("value", &lists)
	}
	return lists
}

// renew saves the entries that are new or changed, and leaves the others and the
// ones that are not on the list alone: people still look up what closed. It does
// not take a transaction, which would keep all of them in memory until the end.
func renew(app core.App, collection *core.Collection, key string, entries []map[string]string) error {
	records, err := app.FindAllRecords(collection)
	if err != nil {
		return err
	}
	known := make(map[string]*core.Record, len(records))
	for _, record := range records {
		known[record.GetString(key)] = record
	}
	for _, entry := range entries {
		record := known[entry[key]]
		if record == nil {
			record = core.NewRecord(collection)
		}
		changed := false
		for field, value := range entry {
			if record.GetString(field) != value {
				record.Set(field, value)
				changed = true
			}
		}
		if !changed {
			continue
		}
		if err := app.Save(record); err != nil {
			return fmt.Errorf("could not save %s: %w", entry[key], err)
		}
	}
	return nil
}
