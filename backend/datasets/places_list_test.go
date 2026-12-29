package datasets

import (
	"slices"
	"testing"
)

// Loading fails as a whole when the list has a name twice in a state, so this
// looks at the bundled one, without the minutes it takes to load it.
func TestTheBundledPlaces(t *testing.T) {
	Dir = "."
	places, err := readPlaces()
	if err != nil || len(places) < 190000 {
		t.Fatalf("the list has %d places, error %v", len(places), err)
	}
	seen := make(map[[3]string]bool, len(places))
	saigon := false
	for _, p := range places {
		key := [3]string{p.Name, p.StateName, p.CountryName}
		if seen[key] || p.Name == "" || p.CountryName == "" || p.TimeZone == "" {
			t.Errorf("%v is there twice, or is not complete", key)
		}
		seen[key] = true
		saigon = saigon || (p.Name == "Ho Chi Minh City" && slices.Contains(p.OtherNames, "Saigon"))
	}
	if !saigon {
		t.Error("Saigon is missing")
	}
}
