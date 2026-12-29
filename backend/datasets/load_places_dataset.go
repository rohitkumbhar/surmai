package datasets

import (
	"compress/gzip"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"slices"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// PlacesFile is the bundled list of places.
const PlacesFile = "places-2026-12-28.json.gz"

// Place is an entry of the bundled list. The best known places come first, and
// searches keep that order.
type Place struct {
	Name        string `json:"name"`
	Latitude    string `json:"latitude"`
	Longitude   string `json:"longitude"`
	StateCode   string `json:"state_code"`
	StateName   string `json:"state_name"`
	CountryCode string `json:"country_code"`
	CountryName string `json:"country_name"`
	TimeZone    string `json:"timezone"`
	// Translations has its name by language, and as "local" the one used there.
	Translations map[string]string `json:"translations,omitempty"`
	// OtherNames has older names and other spellings, such as Saigon.
	OtherNames []string `json:"other_names,omitempty"`
}

func readPlaces() ([]Place, error) {
	file, err := os.Open(datasetPath(PlacesFile))
	if err != nil {
		return nil, err
	}
	defer file.Close()
	unzipped, err := gzip.NewReader(file)
	if err != nil {
		return nil, err
	}
	var places []Place
	return places, json.NewDecoder(unzipped).Decode(&places)
}

// searchNames has every name of the place the way people type them, between
// bars: "|ho chi minh city|saigon|". Places loaded before had only the first.
func (p Place) searchNames() string {
	names := []string{SearchText(p.Name)}
	for _, name := range append(translated(p.Translations), p.OtherNames...) {
		if name = SearchText(name); name != "" && !slices.Contains(names, name) {
			names = append(names, name)
		}
	}
	out := "|"
	for _, name := range names {
		out += name + "|"
	}
	return out
}

func translated(names map[string]string) (out []string) {
	for _, name := range names {
		out = append(out, name)
	}
	slices.Sort(out)
	return out
}

// LoadPlacesDataset replaces the places in the database by the bundled ones, all
// at once or not at all.
func LoadPlacesDataset(app core.App) (int64, error) {
	collection, err := app.FindCollectionByNameOrId("places")
	if err != nil {
		return -1, errors.New("collection `places` does not exists")
	}
	places, err := readPlaces()
	if err != nil {
		return 0, fmt.Errorf("could not read the places dataset: %w", err)
	}

	err = app.RunInTransaction(func(txApp core.App) error {
		if err := txApp.TruncateCollection(collection); err != nil {
			return err
		}
		for _, place := range places {
			names := map[string]any{}
			for language, name := range place.Translations {
				names[language] = name
			}
			if len(place.OtherNames) > 0 {
				names["other"] = place.OtherNames
			}
			record := core.NewRecord(collection)
			record.Set("name", place.Name)
			record.Set("stateCode", place.StateCode)
			record.Set("stateName", place.StateName)
			record.Set("countryCode", place.CountryCode)
			record.Set("countryName", place.CountryName)
			record.Set("latitude", place.Latitude)
			record.Set("longitude", place.Longitude)
			record.Set("timezone", place.TimeZone)
			record.Set("asciiName", place.searchNames())
			record.Set("translations", names)
			if err := txApp.Save(record); err != nil {
				return fmt.Errorf("could not save %s: %w", place.Name, err)
			}
		}
		return nil
	})
	if err != nil {
		return 0, err
	}
	return app.CountRecords(collection)
}
