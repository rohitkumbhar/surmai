package datasets

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

type AirlineDatasetEntry struct {
	Name string `json:"name"`
	Logo string `json:"logo"`
	Id   string `json:"id"`
}

// LoadAirlinesDataset puts the bundled airlines in the database, or renews the
// ones that are there. Others stay.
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

	entries := make([]map[string]string, len(airlines))
	for i, airline := range airlines {
		entries[i] = map[string]string{"name": airline.Name, "code": airline.Id, "logo": airline.Logo}
	}
	if err := app.RunInTransaction(func(txApp core.App) error { return renew(txApp, collection, "code", entries) }); err != nil {
		return 0, err
	}
	return app.CountRecords(collection)
}
