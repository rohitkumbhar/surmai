package datasets

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"time"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

type AirlineDatasetEntry struct {
	Name  string `json:"name"`
	Logo  string `json:"logo"`
	Id    string `json:"id"`
	Until string `json:"until"`
}

// LoadAirlinesDataset replaces the airlines in the database by the bundled ones,
// all at once or not at all. Flights keep a copy of their airline.
func LoadAirlinesDataset(app core.App) (int64, error) {
	collection, err := app.FindCollectionByNameOrId("airlines")
	if err != nil {
		return -1, errors.New("collection `airlines` does not exists")
	}

	content, err := os.ReadFile(datasetPath("airlines.json"))
	if err != nil {
		return 0, fmt.Errorf("could not read the airlines dataset: %w", err)
	}
	var airlines []AirlineDatasetEntry
	if err := json.Unmarshal(content, &airlines); err != nil {
		return 0, fmt.Errorf("could not read the airlines dataset: %w", err)
	}

	err = app.RunInTransaction(func(txApp core.App) error {
		if err := txApp.TruncateCollection(collection); err != nil {
			return err
		}
		for _, airline := range airlines {
			// Not as records: PocketBase keeps those until the transaction ends
			_, err := txApp.DB().Insert(collection.Name, dbx.Params{
				"name": airline.Name, "code": airline.Id, "logo": airline.Logo, "until": airline.Until,
			}).Execute()
			if err != nil {
				return fmt.Errorf("could not save %s: %w", airline.Name, err)
			}
		}
		return nil
	})
	if err != nil {
		return 0, err
	}
	return app.CountRecords(collection)
}

// FindAirline is the airline that had a code on a day, such as 2011-06-01, or
// has it today when the day is empty. It is nil when that is not certain, as a
// wrong airline is worse than none.
func FindAirline(app interface {
	FindRecordsByFilter(collection any, filter, sort string, limit, offset int, params ...dbx.Params) ([]*core.Record, error)
}, code, day string) *core.Record {
	if code == "" {
		return nil
	}
	if day == "" {
		day = time.Now().UTC().Format(time.DateOnly)
	}
	airlines, err := app.FindRecordsByFilter("airlines", "code = {:code} && (until = '' || until >= {:day})", "until", 0, 0,
		dbx.Params{"code": code, "day": day})
	if err != nil {
		return nil
	}
	// Those without an end come first, and count only when no other had it then
	for i, airline := range airlines {
		if airline.GetString("until") != "" {
			airlines = airlines[i:]
			break
		}
	}
	if len(airlines) == 0 || len(airlines) > 1 && airlines[0].GetString("until") == airlines[1].GetString("until") {
		return nil
	}
	return airlines[0]
}
