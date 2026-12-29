package datasets

import (
	"compress/gzip"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"slices"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/types"
	"github.com/ringsaturn/tzf"
)

// PlacesFile is the bundled list of places.
const PlacesFile = "places-2026-12-28.json.gz"

// Place is an entry of the bundled list, which is the v1/places.json.gz of a
// Gazetteer of the whole world. The best known places come first, and searches
// keep that order.
type Place struct {
	Name        string `json:"name"`
	Latitude    string `json:"latitude"`
	Longitude   string `json:"longitude"`
	StateCode   string `json:"state_code"`
	StateName   string `json:"state_name"`
	CountryCode string `json:"country_code"`
	CountryName string `json:"country_name"`
	TimeZone    string `json:"timezone"` // empty for places Gazetteer added
	// Translations has its name by language, and as "local" the one used there.
	Translations map[string]string `json:"translations,omitempty"`
	// OtherNames has older names and other spellings, such as Saigon.
	OtherNames []string `json:"other_names,omitempty"`
}

// eachPlace reads the list one place at a time. All of it at once takes more
// memory than a small server has.
func eachPlace(use func(Place) error) error {
	file, err := os.Open(datasetPath(PlacesFile))
	if err != nil {
		return fmt.Errorf("could not read the places dataset: %w", err)
	}
	defer file.Close()
	unzipped, err := gzip.NewReader(file)
	if err != nil {
		return fmt.Errorf("could not read the places dataset: %w", err)
	}
	list := json.NewDecoder(unzipped)
	if _, err := list.Token(); err != nil {
		return fmt.Errorf("could not read the places dataset: %w", err)
	}
	for list.More() {
		var place Place
		if err := list.Decode(&place); err != nil {
			return fmt.Errorf("could not read the places dataset: %w", err)
		}
		if err := use(place); err != nil {
			return err
		}
	}
	return nil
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
func LoadPlacesDataset(app core.App, finder tzf.F) (int64, error) {
	collection, err := app.FindCollectionByNameOrId("places")
	if err != nil {
		return -1, errors.New("collection `places` does not exists")
	}

	now := types.NowDateTime().String()
	err = app.RunInTransaction(func(txApp core.App) error {
		if err := txApp.TruncateCollection(collection); err != nil {
			return err
		}
		return eachPlace(func(place Place) error {
			names := map[string]any{}
			for language, name := range place.Translations {
				names[language] = name
			}
			if len(place.OtherNames) > 0 {
				names["other"] = place.OtherNames
			}
			if place.TimeZone == "" {
				place.TimeZone = zoneAt(finder, place.Latitude, place.Longitude)
			}
			translations, err := json.Marshal(names)
			if err != nil {
				return err
			}
			// Not as records: PocketBase keeps those until the transaction ends
			_, err = txApp.DB().Insert(collection.Name, dbx.Params{
				"name": place.Name, "stateCode": place.StateCode, "stateName": place.StateName,
				"countryCode": place.CountryCode, "countryName": place.CountryName,
				"latitude": place.Latitude, "longitude": place.Longitude, "timezone": place.TimeZone,
				"asciiName": place.searchNames(), "translations": string(translations), "created": now, "updated": now,
			}).Execute()
			if err != nil {
				return fmt.Errorf("could not save %s: %w", place.Name, err)
			}
			return nil
		})
	})
	if err != nil {
		return 0, err
	}
	return app.CountRecords(collection)
}
