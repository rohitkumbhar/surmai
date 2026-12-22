package explore

import (
	"errors"
	"strings"
	"testing"
)

func TestNormalizeAcceptsAndCanonicalizes(t *testing.T) {
	got, err := Search{
		Latitude:   48.858370123,
		Longitude:  2.294481987,
		Categories: []string{"food_drink", "attractions", "food_drink"},
		Name:       "  Café   de  Flore ",
	}.Normalize()
	if err != nil {
		t.Fatal(err)
	}

	if got.Latitude != 48.8584 || got.Longitude != 2.2945 {
		t.Errorf("coordinates = %v,%v, want them rounded to 4 places", got.Latitude, got.Longitude)
	}
	if got.Radius != DefaultRadius {
		t.Errorf("radius = %d, want the default %d", got.Radius, DefaultRadius)
	}
	if strings.Join(got.Categories, ",") != "attractions,food_drink" {
		t.Errorf("categories = %v, want sorted without repeats", got.Categories)
	}
	if got.Name != "Café de Flore" {
		t.Errorf("name = %q, want trimmed with single spaces", got.Name)
	}
}

func TestNormalizeRejects(t *testing.T) {
	valid := Search{Latitude: 10, Longitude: 10, Radius: 1000, Categories: []string{"culture"}}
	cases := []struct {
		name   string
		change func(s *Search)
		want   error
	}{
		{"latitude too large", func(s *Search) { s.Latitude = 91 }, ErrCoordinates},
		{"longitude too small", func(s *Search) { s.Longitude = -181 }, ErrCoordinates},
		{"radius too small", func(s *Search) { s.Radius = MinRadius - 1 }, ErrRadius},
		{"radius too large", func(s *Search) { s.Radius = MaxRadius + 1 }, ErrRadius},
		{"negative radius", func(s *Search) { s.Radius = -5 }, ErrRadius},
		{"no categories", func(s *Search) { s.Categories = nil }, ErrCategories},
		{"unknown category", func(s *Search) { s.Categories = []string{"nightclubs"} }, ErrCategories},
		{"too many categories", func(s *Search) {
			s.Categories = []string{"culture", "culture", "culture", "culture", "culture"}
		}, ErrCategories},
		{"a quote in the name", func(s *Search) { s.Name = `x"];out;` }, ErrName},
		{"a regex in the name", func(s *Search) { s.Name = "(a+)+$" }, ErrName},
		{"a backslash in the name", func(s *Search) { s.Name = `a\b` }, ErrName},
		{"a name too long", func(s *Search) { s.Name = strings.Repeat("a", MaxNameLength+1) }, ErrName},
	}

	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			s := valid
			c.change(&s)
			if _, err := s.Normalize(); !errors.Is(err, c.want) {
				t.Errorf("error = %v, want %v", err, c.want)
			}
		})
	}
}

func TestBuildQueryIsBoundedAndOnlyUsesKnownFilters(t *testing.T) {
	search, err := Search{Latitude: 41.9, Longitude: 12.5, Radius: 2500, Categories: []string{"outdoors", "culture"}}.Normalize()
	if err != nil {
		t.Fatal(err)
	}
	query := BuildQuery(search)

	for _, want := range []string{
		"[out:json][timeout:25][maxsize:67108864];",
		`node["name"]["amenity"~"^(theatre|cinema|arts_centre|library|planetarium)$"](around:2500,41.9000,12.5000);`,
		`way["name"]["leisure"~"^(park|garden|nature_reserve)$"](around:2500,41.9000,12.5000);`,
		"out center 100;",
	} {
		if !strings.Contains(query, want) {
			t.Errorf("query is missing %q:\n%s", want, query)
		}
	}
	if strings.Contains(query, "restaurant") || strings.Contains(query, "museum") {
		t.Errorf("query asks for categories that were not searched:\n%s", query)
	}
	// one limited output per category
	if got := strings.Count(query, "out center 100;"); got != 2 {
		t.Errorf("query has %d outputs, want 2:\n%s", got, query)
	}
}

func TestBuildQueryFiltersOnName(t *testing.T) {
	search, _ := Search{Latitude: 1, Longitude: 2, Categories: []string{"food_drink"}, Name: "Blue Door"}.Normalize()
	query := BuildQuery(search)
	if !strings.Contains(query, `node["name"~"Blue Door",i]["amenity"`) {
		t.Errorf("query does not filter on the name:\n%s", query)
	}
}

func TestCacheKeyMatchesEquivalentSearches(t *testing.T) {
	a, _ := Search{Latitude: 1.00001, Longitude: 2, Categories: []string{"culture", "outdoors"}}.Normalize()
	b, _ := Search{Latitude: 1.00002, Longitude: 2, Categories: []string{"outdoors", "culture"}, Radius: DefaultRadius}.Normalize()
	if a.CacheKey("http://x") != b.CacheKey("http://x") {
		t.Error("equivalent searches have different cache keys")
	}
	if a.CacheKey("http://x") == a.CacheKey("http://y") {
		t.Error("the same search on two endpoints shares a cache key")
	}
}

func TestParseResponse(t *testing.T) {
	body := []byte(`{"elements":[
	  {"type":"node","id":1,"lat":1.5,"lon":2.5,"tags":{"name":"Louvre","tourism":"museum","amenity":"cafe",
	    "addr:housenumber":"1","addr:street":"Rue de Rivoli","addr:city":"Paris","website":"https://louvre.fr"}},
	  {"type":"node","id":1,"lat":1.5,"lon":2.5,"tags":{"name":"Louvre","tourism":"museum"}},
	  {"type":"way","id":7,"center":{"lat":3.5,"lon":4.5},"tags":{"name":"Big Park","leisure":"park","website":"javascript:alert(1)"}},
	  {"type":"node","id":9,"lat":1,"lon":1,"tags":{"tourism":"museum"}},
	  {"type":"way","id":10,"tags":{"name":"No position","tourism":"museum"}},
	  {"type":"node","id":11,"lat":1,"lon":1,"tags":{"name":"A shop","shop":"bakery"}}
	]}`)

	places, err := ParseResponse(body, Search{Categories: []string{"attractions", "outdoors", "food_drink"}})
	if err != nil {
		t.Fatal(err)
	}
	if len(places) != 2 {
		t.Fatalf("got %d places, want 2: %+v", len(places), places)
	}

	louvre := places[0]
	if louvre.Id != "node/1" || louvre.Category != "attractions" || louvre.Kind != "museum" {
		t.Errorf("louvre = %+v, want an attraction (museum) before food", louvre)
	}
	if louvre.Address != "1 Rue de Rivoli, Paris" || louvre.Website != "https://louvre.fr" {
		t.Errorf("louvre address/website = %q/%q", louvre.Address, louvre.Website)
	}

	park := places[1]
	if park.Latitude != 3.5 || park.Longitude != 4.5 || park.Category != "outdoors" {
		t.Errorf("park = %+v, want the way's center", park)
	}
	if park.Website != "" {
		t.Errorf("park website = %q, want non-web links dropped", park.Website)
	}
}

func TestParseResponseOnlyKeepsSearchedCategories(t *testing.T) {
	body := []byte(`{"elements":[{"type":"node","id":1,"lat":1,"lon":2,"tags":{"name":"Cafe","amenity":"cafe"}}]}`)
	places, err := ParseResponse(body, Search{Categories: []string{"culture"}})
	if err != nil {
		t.Fatal(err)
	}
	if len(places) != 0 {
		t.Errorf("got %+v, want nothing outside the searched categories", places)
	}
}

func TestParseResponseRejectsInvalidJSON(t *testing.T) {
	if _, err := ParseResponse([]byte("<html>"), Search{}); err == nil {
		t.Error("expected an error for a response that is not JSON")
	}
}
