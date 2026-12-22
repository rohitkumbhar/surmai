// Package explore builds the Overpass queries behind the destination explorer.
//
// The browser never sends Overpass QL. It sends a point, a radius, a set of
// categories from a fixed list and an optional name, and the query is built here
// with limits on the area, the run time and the number of results, so a signed-in
// user cannot make the server run arbitrary or heavy queries.
package explore

import (
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"regexp"
	"sort"
	"strings"
)

const (
	// MinRadius and MaxRadius bound the search circle, in meters.
	MinRadius     = 100
	MaxRadius     = 10000
	DefaultRadius = 1500

	// MaxNameLength bounds the name a search may filter on.
	MaxNameLength = 64

	// PerCategoryLimit is the most places one category returns.
	PerCategoryLimit = 100

	// QueryTimeoutSeconds and QueryMaxSizeBytes are passed to Overpass, which
	// stops a query that runs longer or needs more memory than this.
	QueryTimeoutSeconds = 25
	QueryMaxSizeBytes   = 64 << 20
)

// A Filter matches places whose Tag has one of the Values.
type Filter struct {
	Tag    string
	Values []string
}

// A Category is a kind of place the explorer can look for.
type Category struct {
	Key     string
	Filters []Filter
}

// Categories is the fixed set of things the explorer looks for, in the order a
// place is classified: a museum that is also a cafe counts as an attraction.
var Categories = []Category{
	{Key: "attractions", Filters: []Filter{
		{Tag: "tourism", Values: []string{"attraction", "museum", "viewpoint", "zoo", "theme_park", "gallery", "aquarium"}},
		{Tag: "historic", Values: []string{"monument", "memorial", "castle", "ruins", "archaeological_site", "fort"}},
	}},
	{Key: "culture", Filters: []Filter{
		{Tag: "amenity", Values: []string{"theatre", "cinema", "arts_centre", "library", "planetarium"}},
	}},
	{Key: "outdoors", Filters: []Filter{
		{Tag: "leisure", Values: []string{"park", "garden", "nature_reserve"}},
		{Tag: "natural", Values: []string{"beach", "peak", "cliff"}},
	}},
	{Key: "food_drink", Filters: []Filter{
		{Tag: "amenity", Values: []string{"restaurant", "cafe", "bar", "pub", "fast_food", "ice_cream"}},
	}},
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

// Letters, digits, spaces and a little punctuation: nothing that means
// something in a regular expression or an Overpass string.
var allowedName = regexp.MustCompile(`^[\p{L}\p{M}\p{N} '&,.\-]*$`)

// Search is what the explorer is asked to find.
type Search struct {
	Latitude   float64  `json:"latitude"`
	Longitude  float64  `json:"longitude"`
	Radius     int      `json:"radius"`
	Categories []string `json:"categories"`
	Name       string   `json:"name"`
}

var (
	ErrCoordinates = errors.New("latitude must be between -90 and 90 and longitude between -180 and 180")
	ErrRadius      = fmt.Errorf("radius must be between %d and %d meters", MinRadius, MaxRadius)
	ErrCategories  = fmt.Errorf("categories must be one or more of %s", strings.Join(CategoryKeys(), ", "))
	ErrName        = fmt.Errorf("name must be at most %d letters, digits, spaces or the characters ' & , . -", MaxNameLength)
)

// Normalize checks a search and returns it in a canonical form: coordinates
// rounded to about ten meters, the categories sorted without repeats, the name
// trimmed. Two searches that would return the same places normalize the same,
// which is what lets the results be cached.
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

	if len(s.Categories) == 0 || len(s.Categories) > len(Categories) {
		return Search{}, ErrCategories
	}
	seen := map[string]bool{}
	categories := make([]string, 0, len(s.Categories))
	for _, key := range s.Categories {
		if _, ok := findCategory(key); !ok {
			return Search{}, ErrCategories
		}
		if !seen[key] {
			seen[key] = true
			categories = append(categories, key)
		}
	}
	sort.Strings(categories)

	name := strings.Join(strings.Fields(s.Name), " ")
	if len([]rune(name)) > MaxNameLength || !allowedName.MatchString(name) {
		return Search{}, ErrName
	}

	return Search{
		Latitude:   math.Round(s.Latitude*1e4) / 1e4,
		Longitude:  math.Round(s.Longitude*1e4) / 1e4,
		Radius:     radius,
		Categories: categories,
		Name:       name,
	}, nil
}

// CacheKey identifies a normalized search sent to a given endpoint.
func (s Search) CacheKey(endpoint string) string {
	data, _ := json.Marshal(struct {
		Endpoint string
		Search   Search
	}{endpoint, s})
	return fmt.Sprintf("explore-%x", sha256.Sum256(data))
}

// BuildQuery returns the Overpass QL for a normalized search. Each category is
// output on its own, with its own limit, so a busy category such as food cannot
// crowd out the others.
func BuildQuery(s Search) string {
	area := fmt.Sprintf("(around:%d,%s,%s)", s.Radius, formatCoordinate(s.Latitude), formatCoordinate(s.Longitude))

	nameFilter := `["name"]`
	if s.Name != "" {
		nameFilter = fmt.Sprintf(`["name"~"%s",i]`, s.Name)
	}

	var query strings.Builder
	fmt.Fprintf(&query, "[out:json][timeout:%d][maxsize:%d];", QueryTimeoutSeconds, QueryMaxSizeBytes)
	for _, key := range s.Categories {
		category, _ := findCategory(key)
		query.WriteString("(")
		for _, filter := range category.Filters {
			tagFilter := fmt.Sprintf(`["%s"~"^(%s)$"]`, filter.Tag, strings.Join(filter.Values, "|"))
			for _, kind := range []string{"node", "way"} {
				query.WriteString(kind + nameFilter + tagFilter + area + ";")
			}
		}
		fmt.Fprintf(&query, ");out center %d;", PerCategoryLimit)
	}
	return query.String()
}

func formatCoordinate(value float64) string {
	return fmt.Sprintf("%.4f", value)
}

// A Place is one result, trimmed to what the explorer shows.
type Place struct {
	Id           string  `json:"id"`
	Name         string  `json:"name"`
	Category     string  `json:"category"`
	Kind         string  `json:"kind"`
	Latitude     float64 `json:"latitude"`
	Longitude    float64 `json:"longitude"`
	Address      string  `json:"address,omitempty"`
	Website      string  `json:"website,omitempty"`
	Phone        string  `json:"phone,omitempty"`
	OpeningHours string  `json:"openingHours,omitempty"`
}

type overpassResponse struct {
	Remark   string `json:"remark"`
	Elements []struct {
		Type   string                      `json:"type"`
		Id     int64                       `json:"id"`
		Lat    *float64                    `json:"lat"`
		Lon    *float64                    `json:"lon"`
		Center *struct{ Lat, Lon float64 } `json:"center"`
		Tags   map[string]string           `json:"tags"`
	} `json:"elements"`
}

// ParseResponse reads an Overpass JSON response into places of the searched
// categories, without repeats and without places that have no name or position.
// Overpass answers 200 to a query it had to stop, such as one that took too
// long, and says so in a remark; that is an error, not an area with no places.
func ParseResponse(body []byte, s Search) ([]Place, error) {
	var response overpassResponse
	if err := json.Unmarshal(body, &response); err != nil {
		return nil, err
	}
	if strings.Contains(strings.ToLower(response.Remark), "runtime error") {
		return nil, fmt.Errorf("overpass stopped the query: %s", response.Remark)
	}

	places := []Place{}
	seen := map[string]bool{}
	for _, element := range response.Elements {
		id := fmt.Sprintf("%s/%d", element.Type, element.Id)
		name := strings.TrimSpace(element.Tags["name"])
		if seen[id] || name == "" {
			continue
		}

		var lat, lon float64
		switch {
		case element.Lat != nil && element.Lon != nil:
			lat, lon = *element.Lat, *element.Lon
		case element.Center != nil:
			lat, lon = element.Center.Lat, element.Center.Lon
		default:
			continue
		}

		category, kind := classify(element.Tags, s.Categories)
		if category == "" {
			continue
		}

		seen[id] = true
		places = append(places, Place{
			Id:           id,
			Name:         name,
			Category:     category,
			Kind:         kind,
			Latitude:     lat,
			Longitude:    lon,
			Address:      address(element.Tags),
			Website:      safeWebsite(element.Tags["website"]),
			Phone:        element.Tags["phone"],
			OpeningHours: element.Tags["opening_hours"],
		})
	}
	return places, nil
}

// classify returns the first of the searched categories the tags match, and the
// tag value that matched it, such as "museum".
func classify(tags map[string]string, searched []string) (string, string) {
	wanted := map[string]bool{}
	for _, key := range searched {
		wanted[key] = true
	}
	for _, category := range Categories {
		if !wanted[category.Key] {
			continue
		}
		for _, filter := range category.Filters {
			value := tags[filter.Tag]
			for _, v := range filter.Values {
				if v == value {
					return category.Key, value
				}
			}
		}
	}
	return "", ""
}

func address(tags map[string]string) string {
	street := strings.TrimSpace(strings.Join(nonEmpty(tags["addr:housenumber"], tags["addr:street"]), " "))
	return strings.Join(nonEmpty(street, tags["addr:city"]), ", ")
}

func nonEmpty(values ...string) []string {
	out := []string{}
	for _, v := range values {
		if strings.TrimSpace(v) != "" {
			out = append(out, strings.TrimSpace(v))
		}
	}
	return out
}

// Only web links: a place's tags are written by anyone, and the link is shown to users.
func safeWebsite(website string) string {
	lower := strings.ToLower(strings.TrimSpace(website))
	if strings.HasPrefix(lower, "https://") || strings.HasPrefix(lower, "http://") {
		return strings.TrimSpace(website)
	}
	return ""
}
