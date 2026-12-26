package explore

import (
	"errors"
	"gazetteer/osm"
	"slices"
	"strings"
	"testing"
)

func TestNormalizeAcceptsAndCanonicalizes(t *testing.T) {
	got, err := Search{
		Latitude:   48.858370123,
		Longitude:  2.294481987,
		Categories: []string{"food_drink", "attractions", "food_drink"},
		Kinds:      []string{"museums", "cafes", "museums"},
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
	if strings.Join(got.Kinds, ",") != "cafes,museums" {
		t.Errorf("kinds = %v, want sorted without repeats", got.Kinds)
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
		{"unknown kind", func(s *Search) { s.Kinds = []string{"operas"} }, ErrKinds},
		{"a kind of another category", func(s *Search) { s.Kinds = []string{"museums"} }, ErrKinds},
		{"a quote in the name", func(s *Search) { s.Name = `x"];out;` }, ErrName},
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

// The store keeps a bit for each tag in a 64-bit number, and a tag that
// Gazetteer does not know would never be found.
func TestTagsFitAndAreInTheFiles(t *testing.T) {
	tags := Tags()
	if len(tags) > 63 {
		t.Errorf("there are %d tags, and the store has room for 63", len(tags))
	}
	seen := map[string]bool{}
	for _, tag := range tags {
		if seen[tag] {
			t.Errorf("%s belongs to two kinds", tag)
		}
		seen[tag] = true
		if !slices.Contains(osm.Tags, tag) {
			t.Errorf("Gazetteer does not keep %s", tag)
		}
	}
}

func TestWantedIsTheWholeCategoryUnlessNarrowed(t *testing.T) {
	culture, _ := findCategory("culture")
	if got := (Search{}).Wanted(culture); len(got) != 5 {
		t.Errorf("wanted = %v, want all of the category", got)
	}
	if got := (Search{Kinds: []string{"cinemas", "museums"}}).Wanted(culture); strings.Join(got, " ") != "amenity=cinema" {
		t.Errorf("wanted = %v, want only what belongs to the category", got)
	}
}
