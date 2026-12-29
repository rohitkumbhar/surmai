package main

import (
	"backend/datasets"
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/ringsaturn/tzf"
)

func at(lon, lat string) geometry {
	return geometry{Type: "Point", Coordinates: json.RawMessage("[" + lon + "," + lat + "]")}
}

func square(tags map[string]string) feature {
	return feature{geometry{"MultiPolygon", json.RawMessage("[[[[105,20],[108,20],[108,22],[105,22],[105,20]]]]")}, tags}
}

func TestMerge(t *testing.T) {
	places := []*place{
		newPlace(feature{at("105.84", "21.02"), map[string]string{"place": "city", "name": "Hà Nội", "name:en": "Hanoi", "name:cs": "Hanoj", "old_name": "Thăng Long;Hà Nội", "population": "8,000,000"}}),
		newPlace(feature{at("107.05", "20.72"), map[string]string{"place": "town", "name": "Cát Bà", "name:en": "Cat Ba"}}),
		newPlace(feature{at("107.06", "20.73"), map[string]string{"place": "village", "name": "Cát Bà"}}),
		newPlace(feature{at("106.00", "21.50"), map[string]string{"place": "village", "name": "Nowhere"}}),
		newPlace(feature{at("106.20", "21.60"), map[string]string{"place": "town", "name": "Khamti ⴼⴰⵙ"}}),
	}
	for _, i := range []int{1, 2, 4} {
		places[i].near, places[i].own = 40, 20
	}
	list := []datasets.Place{
		{Name: "Hanoi", Latitude: "21.0", Longitude: "105.8", StateCode: "HN", StateName: "Hanoi City", CountryCode: "VN", CountryName: "Vietnam"},
		{Name: "Ha Noi", Latitude: "21.1", Longitude: "105.8", StateCode: "HN", StateName: "Hanoi City", CountryCode: "VN", CountryName: "Vietnam"},
		{Name: "Left Alone", Latitude: "20.1", Longitude: "105.1", CountryCode: "VN", CountryName: "Vietnam"},
	}
	countries, states := regions{}, regions{}
	countries.add(newRegion("VN", "Viet Nam", square(nil).Geometry))
	states.add(newRegion("VN-HN", "Hà Nội", square(nil).Geometry))
	finder, err := tzf.NewDefaultFinder()
	if err != nil {
		t.Fatal(err)
	}

	merged := merge(list, places, countries, states, finder)
	names := []string{}
	for _, p := range merged {
		names = append(names, p.Name)
	}
	// The best known first, Hanoi and Cát Bà once, and nothing without hotels
	if got := strings.Join(names, ", "); got != "Hanoi, Cát Bà, Khamti, Left Alone" {
		t.Fatalf("the list is %s", got)
	}
	hanoi, catBa := merged[0], merged[1]
	if hanoi.Latitude != "21.0" || hanoi.Translations["cs"] != "Hanoj" || hanoi.Translations["local"] != "Hà Nội" || !slices.Equal(hanoi.OtherNames, []string{"Thăng Long"}) {
		t.Errorf("Hanoi = %+v", hanoi)
	}
	if catBa.StateName != "Hanoi City" || catBa.CountryName != "Vietnam" || catBa.TimeZone == "" || catBa.Latitude != "20.72000" {
		t.Errorf("Cát Bà = %+v", catBa)
	}
}

func TestReadBorders(t *testing.T) {
	island := square(map[string]string{"name": "Java", "ISO3166-2": "ID-JW"})
	province := square(map[string]string{"name": "Jawa Timur", "ISO3166-2": "ID-JI", "boundary": "administrative"})
	path := filepath.Join(t.TempDir(), "borders.json")
	var lines []string
	for _, f := range []feature{island, province} {
		line, _ := json.Marshal(f)
		lines = append(lines, string(line))
	}
	if err := os.WriteFile(path, []byte(strings.Join(lines, "\n")), 0o600); err != nil {
		t.Fatal(err)
	}
	_, states := readBorders(path)
	if state := states.at(106, 21, 0); state == nil || state.code != "ID-JI" {
		t.Errorf("the state is %+v, want the province and not the island", state)
	}
	if state := states.at(106, 21, 1e9); state != nil {
		t.Errorf("%s is too small", state.code)
	}
	if state := states.at(100, 21, 0); state != nil {
		t.Errorf("there is no state at 100, 21, but %s", state.code)
	}
}

func TestAlike(t *testing.T) {
	for _, c := range []struct {
		a, b string
		want bool
	}{{"narashi", "nara", true}, {"marrakesh", "marrakech", true}, {"praha1", "praha", false}, {"praha1", "praha2", false}, {"bern", "berg", false}} {
		if got := alike(c.a, map[string]bool{c.b: true}); got != c.want {
			t.Errorf("alike(%s, %s) = %v", c.a, c.b, got)
		}
	}
}
