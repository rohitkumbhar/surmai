package datasets

import (
	"slices"
	"testing"
)

// Loading fails as a whole when the list has a name twice in a state, so this
// looks at the bundled one, without the minutes it takes to load it.
func TestTheBundledPlaces(t *testing.T) {
	Dir = "."
	seen := map[[3]string]bool{}
	saigon := false
	err := eachPlace(func(p Place) error {
		key := [3]string{p.Name, p.StateName, p.CountryName}
		if seen[key] || p.Name == "" || p.CountryName == "" || p.Latitude == "" || p.Longitude == "" {
			t.Errorf("%v is there twice, or is not complete", key)
		}
		seen[key] = true
		saigon = saigon || (p.Name == "Ho Chi Minh City" && slices.Contains(p.OtherNames, "Saigon"))
		return nil
	})
	if err != nil || len(seen) < 190000 {
		t.Fatalf("the list has %d places, error %v", len(seen), err)
	}
	if !saigon {
		t.Error("Saigon is missing")
	}
}
