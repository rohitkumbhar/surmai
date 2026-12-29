package datasets

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"strconv"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"github.com/ringsaturn/tzf"
)

type AirportDatasetEntry struct {
	Name       string `json:"name"`
	Latitude   string `json:"latitude_deg"`
	Longitude  string `json:"longitude_deg"`
	IataCode   string `json:"iata_code"`
	IsoCountry string `json:"iso_country"`
}

// LoadAirportsDataset puts the bundled airports in the database, or renews the
// ones that are there. An airport somebody added stays, and so does one that is
// on the list no longer: flights keep a copy of their airports, but people still
// look the old ones up. Only those without a code go, as no flight can use them.
func LoadAirportsDataset(app core.App, finder tzf.F) (int64, error) {
	collection, err := app.FindCollectionByNameOrId("airports")
	if err != nil {
		return -1, errors.New("collection `airports` does not exists")
	}

	content, err := os.ReadFile(datasetPath("airports.json"))
	if err != nil {
		return 0, fmt.Errorf("could not read the airports dataset: %w", err)
	}
	var airports []AirportDatasetEntry
	if err := json.Unmarshal(content, &airports); err != nil {
		return 0, fmt.Errorf("could not read the airports dataset: %w", err)
	}

	entries := make([]map[string]string, len(airports))
	for i, airport := range airports {
		entries[i] = map[string]string{
			"name": airport.Name, "iataCode": airport.IataCode, "isoCountry": airport.IsoCountry,
			"latitude": airport.Latitude, "longitude": airport.Longitude, "timezone": zoneAt(finder, airport),
		}
	}

	err = app.RunInTransaction(func(txApp core.App) error {
		if _, err := txApp.DB().Delete(collection.Name, dbx.HashExp{"iataCode": ""}).Execute(); err != nil {
			return err
		}
		return renew(txApp, collection, "iataCode", entries)
	})
	if err != nil {
		return 0, err
	}
	return app.CountRecords(collection)
}

func zoneAt(finder tzf.F, airport AirportDatasetEntry) string {
	lat, latErr := strconv.ParseFloat(airport.Latitude, 64)
	lon, lonErr := strconv.ParseFloat(airport.Longitude, 64)
	if latErr != nil || lonErr != nil {
		return ""
	}
	return finder.GetTimezoneName(lon, lat)
}
