// Package explore says what the destination explorer can look for.
//
// The browser never sends a query. It sends a point, a radius, categories from
// a fixed list and an optional name, which are checked here.
package explore

import (
	"errors"
	"fmt"
	"math"
	"regexp"
	"slices"
	"sort"
	"strings"
)

const (
	// MinRadius and MaxRadius bound the search circle, in meters.
	MinRadius     = 100
	MaxRadius     = 50000
	DefaultRadius = 5000

	// MaxNameLength bounds the name a search may filter on.
	MaxNameLength = 64

	// PerCategoryLimit is the most places one category returns. More would hide
	// the map under its pins, and the best-known ones come first.
	PerCategoryLimit = 60
)

// A Kind is one sort of place within a category, which a search can be narrowed to.
type Kind struct {
	Key string
	// Tags are the OpenStreetMap tags of its places.
	Tags []string
	// OnRequest leaves its places out until they are asked for, as a kind or by
	// name: people live near many of them, and few travel to see one.
	OnRequest bool
}

// A Category is a group of kinds.
type Category struct {
	Key   string
	Kinds []Kind
}

// Tags are the tags of all kinds of the category.
func (c Category) Tags() []string {
	var tags []string
	for _, kind := range c.Kinds {
		tags = append(tags, kind.Tags...)
	}
	return tags
}

// Categories is the fixed set of things the explorer looks for, in the order a
// place is classified: a museum that is also a cafe counts as an attraction.
// The kinds have to be in the files Gazetteer makes: see gazetteer/osm/tags.go.
var Categories = []Category{
	{Key: "attractions", Kinds: []Kind{
		{Key: "museums", Tags: []string{"tourism=museum", "tourism=gallery"}},
		{Key: "history", Tags: []string{"historic=castle", "historic=fort", "historic=ruins",
			"historic=archaeological_site", "historic=city_gate", "historic=monument", "historic=memorial"}},
		{Key: "viewpoints", Tags: []string{"tourism=viewpoint"}},
		{Key: "animals", Tags: []string{"tourism=zoo", "tourism=aquarium"}},
		{Key: "theme_parks", Tags: []string{"tourism=theme_park", "leisure=water_park"}},
		{Key: "worship", Tags: []string{"amenity=place_of_worship"}},
		{Key: "theatres", Tags: []string{"amenity=theatre", "amenity=arts_centre"}},
		{Key: "planetariums", Tags: []string{"amenity=planetarium"}},
		{Key: "cinemas", Tags: []string{"amenity=cinema"}, OnRequest: true},
		{Key: "libraries", Tags: []string{"amenity=library"}, OnRequest: true},
		// Last, because many of the others are tagged as attractions as well
		{Key: "sights", Tags: []string{"tourism=attraction"}},
	}},
	{Key: "outdoors", Kinds: []Kind{
		{Key: "national_parks", Tags: []string{"boundary=national_park"}},
		{Key: "parks", Tags: []string{"leisure=park", "leisure=garden"}},
		{Key: "reserves", Tags: []string{"leisure=nature_reserve"}},
		{Key: "beaches", Tags: []string{"natural=beach"}},
		{Key: "peaks", Tags: []string{"natural=peak", "natural=volcano", "natural=cliff"}},
		{Key: "waterfalls", Tags: []string{"waterway=waterfall"}},
		{Key: "springs", Tags: []string{"natural=hot_spring", "natural=geyser"}},
		{Key: "caves", Tags: []string{"natural=cave_entrance"}},
	}},
	{Key: "food_drink", Kinds: []Kind{
		{Key: "restaurants", Tags: []string{"amenity=restaurant"}},
		{Key: "cafes", Tags: []string{"amenity=cafe", "amenity=ice_cream"}},
		{Key: "bars", Tags: []string{"amenity=bar", "amenity=pub"}},
		{Key: "fast_food", Tags: []string{"amenity=fast_food"}},
		{Key: "markets", Tags: []string{"amenity=marketplace"}},
	}},
	{Key: StaysCategory, Kinds: []Kind{
		{Key: "hotels", Tags: []string{"tourism=hotel"}},
		{Key: "hostels", Tags: []string{"tourism=hostel"}},
		{Key: "guest_houses", Tags: []string{"tourism=guest_house"}},
		{Key: "motels", Tags: []string{"tourism=motel"}},
		{Key: "apartments", Tags: []string{"tourism=apartment"}},
	}},
}

// StaysCategory are the places to sleep. They are added to a trip as a lodging,
// and also found by name where people say where they sleep: see Question.
const StaysCategory = "stays"

// merged are categories there used to be, and the ones their places are in now.
// Apps that were opened before an update still ask for them.
var merged = map[string]string{"culture": "attractions"}

// Stations are nothing to do, so the explorer does not show them. They are found
// by name, where people say where they meet: see Question.
var Stations = []string{"railway=station", "railway=halt", "amenity=bus_station", "amenity=ferry_terminal"}

// Tags are the tags of everything that is kept, always in the same order.
func Tags() []string {
	var tags []string
	for _, category := range Categories {
		tags = append(tags, category.Tags()...)
	}
	return append(tags, Stations...)
}

// CategoryKeys lists the keys of Categories.
func CategoryKeys() []string {
	keys := make([]string, len(Categories))
	for i, c := range Categories {
		keys[i] = c.Key
	}
	return keys
}

func findCategory(key string) (Category, bool) {
	for _, c := range Categories {
		if c.Key == key {
			return c, true
		}
	}
	return Category{}, false
}

// Letters, digits, spaces and a little punctuation.
var allowedName = regexp.MustCompile(`^[\p{L}\p{M}\p{N} '&,.\-]*$`)

// Search is what the explorer is asked to find.
type Search struct {
	Latitude   float64
	Longitude  float64
	Radius     int
	Categories []string
	// Kinds narrows the categories. A category that none of them belongs to is
	// searched as a whole.
	Kinds []string
	Name  string
}

var (
	ErrCoordinates = errors.New("latitude must be between -90 and 90 and longitude between -180 and 180")
	ErrRadius      = fmt.Errorf("radius must be between %d and %d meters", MinRadius, MaxRadius)
	ErrCategories  = fmt.Errorf("categories must be one or more of %s", strings.Join(CategoryKeys(), ", "))
	ErrKinds       = errors.New("each kind must belong to one of the categories")
	ErrName        = fmt.Errorf("name must be at most %d letters, digits, spaces or the characters ' & , . -", MaxNameLength)
)

// Normalize checks a search and returns it in a canonical form: coordinates
// rounded to about ten meters, the categories sorted without repeats, the name
// trimmed.
func (s Search) Normalize() (Search, error) {
	if math.IsNaN(s.Latitude) || math.IsNaN(s.Longitude) ||
		s.Latitude < -90 || s.Latitude > 90 || s.Longitude < -180 || s.Longitude > 180 {
		return Search{}, ErrCoordinates
	}

	radius := s.Radius
	if radius == 0 {
		radius = DefaultRadius
	}
	if radius < MinRadius || radius > MaxRadius {
		return Search{}, ErrRadius
	}

	if len(s.Categories) == 0 || len(s.Categories) > len(Categories)+len(merged) {
		return Search{}, ErrCategories
	}
	categories := make([]string, len(s.Categories))
	kinds := map[string]bool{}
	for i, key := range s.Categories {
		if now, ok := merged[key]; ok {
			key = now
		}
		categories[i] = key
		category, ok := findCategory(key)
		if !ok {
			return Search{}, ErrCategories
		}
		for _, kind := range category.Kinds {
			kinds[kind.Key] = true
		}
	}
	for _, key := range s.Kinds {
		if !kinds[key] {
			return Search{}, ErrKinds
		}
	}

	name := strings.Join(strings.Fields(s.Name), " ")
	if len([]rune(name)) > MaxNameLength || !allowedName.MatchString(name) {
		return Search{}, ErrName
	}

	return Search{
		Latitude:   math.Round(s.Latitude*1e4) / 1e4,
		Longitude:  math.Round(s.Longitude*1e4) / 1e4,
		Radius:     radius,
		Categories: unique(categories),
		Kinds:      unique(s.Kinds),
		Name:       name,
	}, nil
}

func unique(keys []string) []string {
	sorted := append([]string{}, keys...)
	sort.Strings(sorted)
	return slices.Compact(sorted)
}

// Wanted gives the tags to look for in a category of the search.
func (s Search) Wanted(category Category) []string {
	var narrowed, usual []string
	for _, kind := range category.Kinds {
		if slices.Contains(s.Kinds, kind.Key) {
			narrowed = append(narrowed, kind.Tags...)
		}
		if !kind.OnRequest || s.Name != "" {
			usual = append(usual, kind.Tags...)
		}
	}
	if len(narrowed) > 0 {
		return narrowed
	}
	return usual
}

// A Place is one result, as the explorer shows it.
type Place struct {
	Id       string `json:"id"`
	Name     string `json:"name"`
	NameEn   string `json:"nameEn,omitempty"`
	Category string `json:"category"`
	// Kind is the value of the tag that says what it is, such as "museum".
	Kind         string  `json:"kind"`
	Latitude     float64 `json:"latitude"`
	Longitude    float64 `json:"longitude"`
	Address      string  `json:"address,omitempty"`
	Website      string  `json:"website,omitempty"`
	Phone        string  `json:"phone,omitempty"`
	OpeningHours string  `json:"openingHours,omitempty"`
	// Fame grows with how well-known it is.
	Fame int `json:"fame,omitempty"`
	Details
}

// Details are what somebody noted about a place, if anybody did. See squares.Poi
// for what the values mean.
type Details struct {
	// Names are the ones in other languages, by their two letters.
	Names      map[string]string `json:"names,omitempty"`
	Cuisine    []string          `json:"cuisine,omitempty"`
	Vegetarian string            `json:"vegetarian,omitempty"`
	Vegan      string            `json:"vegan,omitempty"`
	Wheelchair string            `json:"wheelchair,omitempty"`
	Fee        string            `json:"fee,omitempty"`
	Charge     string            `json:"charge,omitempty"`
}
