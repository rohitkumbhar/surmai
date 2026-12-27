package osm

import (
	"maps"
	"strings"
	"testing"
)

func TestPoi(t *testing.T) {
	set := NewSet("craft=brewery")
	cases := []struct {
		name string
		tags map[string]string
		want string
	}{
		{"a museum", map[string]string{"name": "Louvre", "tourism": "museum"}, "tourism=museum"},
		{"several kinds", map[string]string{"name": "X", "tourism": "museum;attraction", "historic": "castle"},
			"historic=castle tourism=attraction tourism=museum"},
		{"no name", map[string]string{"tourism": "museum"}, ""},
		{"something else", map[string]string{"name": "Bakery", "shop": "bakery"}, ""},
		{"a hotel", map[string]string{"name": "Ritz", "tourism": "hotel"}, "tourism=hotel"},
		{"a station", map[string]string{"name": "Termini", "railway": "station"}, "railway=station"},
		{"an extra tag", map[string]string{"name": "Brewery", "craft": "brewery"}, "craft=brewery"},
		{"a parish church", map[string]string{"name": "St Paul", "amenity": "place_of_worship"}, ""},
		{"a famous church", map[string]string{"name": "Notre-Dame", "amenity": "place_of_worship", "wikidata": "Q2981"}, "amenity=place_of_worship"},
		{"a stone in the pavement", map[string]string{"name": "A", "historic": "memorial", "memorial": "stolperstein"}, ""},
		{"a memorial", map[string]string{"name": "A", "historic": "memorial", "memorial": "statue"}, "historic=memorial"},
	}
	for _, c := range cases {
		poi, ok := set.Poi("node/1", 1, 2, c.tags)
		if got := strings.Join(poi.Tags, " "); got != c.want || ok != (c.want != "") {
			t.Errorf("%s = %q, %v, want %q", c.name, got, ok, c.want)
		}
	}
}

func TestPoiDetails(t *testing.T) {
	tags := map[string]string{
		"name": "  東京   タワー ", "name:en": "Tokyo Tower", "tourism": "attraction", "wikidata": "Q1",
		"addr:housenumber": "4", "addr:street": "Shibakoen", "addr:city": "Minato",
		"contact:website": "https://tokyotower.co.jp", "phone": " ", "contact:phone": "+81 3", "opening_hours": "09:00-23:00",
	}
	poi, _ := NewSet().Poi("node/1", 1, 2, tags)
	if poi.Name != "東京 タワー" || poi.NameEn != "Tokyo Tower" || poi.Address != "4 Shibakoen, Minato" ||
		poi.Website != "https://tokyotower.co.jp" || poi.Phone != "+81 3" || poi.Hours != "09:00-23:00" {
		t.Errorf("poi = %+v", poi)
	}
	for _, link := range []string{"javascript:alert(1)", "www.example.com", "https://a b", `https://a"onclick=`} {
		tags["contact:website"] = link
		if poi, _ := NewSet().Poi("node/1", 1, 2, tags); poi.Website != "" {
			t.Errorf("the link %q was kept", link)
		}
	}
	tags["name"], tags["name:en"] = "Hôtel de ville", "Hôtel de Ville"
	if poi, _ := NewSet().Poi("node/1", 1, 2, tags); poi.NameEn != "" {
		t.Errorf("nameEn = %q, want it left out when it is the same", poi.NameEn)
	}
}

func TestPoiKeepsWhatHelpsToChoose(t *testing.T) {
	eat, _ := NewSet().Poi("node/1", 1, 2, map[string]string{
		"name": "Trattoria", "amenity": "restaurant", "cuisine": "Pizza; italian;pizza;<b>;fine dining;a;pasta;fish",
		"diet:vegetarian": "yes", "diet:vegan": "limited", "wheelchair": "designated", "fee": "no",
	})
	if strings.Join(eat.Cuisine, " ") != "pizza italian fine_dining pasta" || eat.Vegetarian != "yes" || eat.Vegan != "" ||
		eat.Wheelchair != "yes" || eat.Fee != "" {
		t.Errorf("poi = %+v", eat)
	}
	see, _ := NewSet().Poi("node/1", 1, 2, map[string]string{
		"name": "Museo", "tourism": "museum", "cuisine": "pizza", "wheelchair": "maybe", "fee": "yes", "charge": " 12  EUR ",
	})
	if see.Cuisine != nil || see.Wheelchair != "" || see.Fee != "yes" || see.Charge != "12 EUR" {
		t.Errorf("poi = %+v", see)
	}
}

func TestPoiKeepsNamesThatAreNotTheOneShownWithoutThem(t *testing.T) {
	cases := []struct {
		name string
		tags map[string]string
		want map[string]string
	}{
		{"other names", map[string]string{"name": "Colosseo", "name:en": "Colosseum", "name:de": "Kolosseum", "name:pt": "Coliseu", "name:nl": "Colosseum"},
			map[string]string{"de": "Kolosseum", "pt": "Coliseu"}},
		{"the English one", map[string]string{"name": "Colosseo", "name:en": "Colosseum", "name:de": "Colosseum"}, nil},
		{"the local one, where English is another", map[string]string{"name": "Brandenburger Tor", "name:en": "Brandenburg Gate", "name:de": "Brandenburger Tor"},
			map[string]string{"de": "Brandenburger Tor"}},
		{"the local one", map[string]string{"name": "Zwinger", "name:de": "Zwinger", "name:fr": " "}, nil},
	}
	for _, c := range cases {
		c.tags["tourism"] = "attraction"
		if poi, _ := NewSet().Poi("node/1", 1, 2, c.tags); !maps.Equal(poi.Names, c.want) {
			t.Errorf("%s = %v, want %v", c.name, poi.Names, c.want)
		}
	}
}

func TestFameGrowsWithTheLanguages(t *testing.T) {
	languages := func(count int) map[string]string {
		tags := map[string]string{"name": "X", "tourism": "museum"}
		for i := range count {
			tags["name:"+string(rune('a'+i%26))+string(rune('a'+i/26))] = "X"
		}
		return tags
	}
	last := -1
	for _, count := range []int{1, 2, 4, 10, 100} {
		poi, _ := NewSet().Poi("node/1", 1, 2, languages(count))
		if poi.Fame <= last {
			t.Errorf("%d languages give %d, want more than %d", count, poi.Fame, last)
		}
		last = poi.Fame
	}
	known := languages(0)
	known["wikipedia"] = "fr:X"
	if poi, _ := NewSet().Poi("node/1", 1, 2, known); poi.Fame != 1 {
		t.Errorf("fame = %d, want 1 for something with an article only", poi.Fame)
	}
}

func TestSomewhereToEatOrSleepNeedsAnEntryOfItsOwn(t *testing.T) {
	cases := []struct {
		name string
		tags map[string]string
		want bool
	}{
		{"names in many languages", map[string]string{"amenity": "restaurant"}, false},
		{"a branch of a chain", map[string]string{"amenity": "cafe", "brand": "Starbucks", "wikidata": "Q37158"}, false},
		{"a famous one", map[string]string{"amenity": "cafe", "wikidata": "Q1026211"}, true},
		{"a hotel", map[string]string{"tourism": "hotel"}, false},
		{"a famous hotel", map[string]string{"tourism": "hotel", "wikidata": "Q1026211"}, true},
		{"a café in a sight", map[string]string{"amenity": "cafe", "tourism": "attraction"}, true},
	}
	for _, c := range cases {
		c.tags["name"] = "X"
		for _, language := range []string{"en", "ja", "ko", "zh"} {
			c.tags["name:"+language] = "X"
		}
		if poi, _ := NewSet().Poi("node/1", 1, 2, c.tags); (poi.Fame > 0) != c.want {
			t.Errorf("%s: fame = %d, want some: %v", c.name, poi.Fame, c.want)
		}
	}
}
