// Package osm knows which things on OpenStreetMap are points of interest.
package osm

import (
	"gazetteer/squares"
	"math/bits"
	"regexp"
	"slices"
	"sort"
	"strings"
)

// Edition counts what is kept of a thing. Raise it when Poi keeps more, or
// something else, so that Gazetteer makes its files again at the next start.
const Edition = 2

// Tags are the kinds of things that are kept. The list is generous: a kind that
// is in the files can be offered by Surmai later without making them again.
var Tags = []string{
	"tourism=attraction", "tourism=museum", "tourism=gallery", "tourism=viewpoint", "tourism=zoo",
	"tourism=aquarium", "tourism=theme_park",
	"historic=monument", "historic=memorial", "historic=castle", "historic=ruins",
	"historic=archaeological_site", "historic=fort", "historic=city_gate",
	"boundary=national_park",
	"leisure=park", "leisure=garden", "leisure=nature_reserve", "leisure=water_park",
	"natural=beach", "natural=peak", "natural=cliff", "natural=hot_spring", "natural=cave_entrance",
	"natural=volcano", "natural=geyser", "waterway=waterfall",
	"amenity=theatre", "amenity=cinema", "amenity=arts_centre", "amenity=library", "amenity=planetarium",
	"amenity=marketplace", "amenity=place_of_worship",
	"amenity=restaurant", "amenity=cafe", "amenity=bar", "amenity=pub", "amenity=fast_food", "amenity=ice_cream",
	// Not things to do, but where people sleep, and where they meet
	"tourism=hotel", "tourism=hostel", "tourism=guest_house", "tourism=motel", "tourism=apartment",
	"railway=station", "railway=halt", "amenity=bus_station", "amenity=ferry_terminal",
}

// Some kinds are mostly things nobody travels for: every parish church, and
// every plaque on a wall. Of those, only the well-known ones are kept.
var onlyKnown = map[string]bool{
	"amenity=place_of_worship": true,
}

var onlyKnownMemorials = map[string]bool{
	"plaque": true, "blue_plaque": true, "stolperstein": true, "bench": true, "ghost_bike": true, "stone": true,
}

// Places to eat and drink. How many languages their names are in says nothing:
// that is high for the branches of a chain, and for any restaurant in Tokyo.
var toEat = map[string]bool{
	"amenity=restaurant": true, "amenity=cafe": true, "amenity=bar": true, "amenity=pub": true,
	"amenity=fast_food": true, "amenity=ice_cream": true,
}

// Places to sleep, for which the languages say as little.
var toSleep = map[string]bool{
	"tourism=hotel": true, "tourism=hostel": true, "tourism=guest_house": true, "tourism=motel": true, "tourism=apartment": true,
}

// Languages are the ones names are kept in, besides the local one and English:
// those of Surmai.
var Languages = []string{"cs", "de", "es", "fr", "ja", "pt"}

// Set is a set of tags to look for.
type Set map[string]bool

// NewSet returns Tags and the extra ones.
func NewSet(extra ...string) Set {
	set := Set{}
	for _, tag := range append(append([]string{}, Tags...), extra...) {
		set[tag] = true
	}
	return set
}

// List returns the tags in alphabetical order.
func (set Set) List() []string {
	list := make([]string, 0, len(set))
	for tag := range set {
		list = append(list, tag)
	}
	sort.Strings(list)
	return list
}

// ByKey groups the values of the tags by their key, each in alphabetical order.
func (set Set) ByKey() map[string][]string {
	keys := map[string][]string{}
	for _, tag := range set.List() {
		key, value, _ := strings.Cut(tag, "=")
		keys[key] = append(keys[key], value)
	}
	return keys
}

// Longer than any real value. Anyone can write these.
const (
	maxName   = 200
	maxField  = 500
	maxCharge = 100

	maxCuisines = 4
)

// Poi makes a point of interest of an OpenStreetMap element from its tags. It
// returns false when it has no name or is not one of the kinds in the set.
func (set Set) Poi(id string, lat, lon float64, tags map[string]string) (squares.Poi, bool) {
	name := clean(tags["name"], maxName)
	if name == "" {
		return squares.Poi{}, false
	}
	known := tags["wikidata"] != "" || tags["wikipedia"] != ""

	var kinds []string
	for key, value := range tags {
		// A few elements have several values, as in tourism=museum;attraction
		for _, v := range strings.Split(value, ";") {
			tag := key + "=" + strings.TrimSpace(v)
			if !set[tag] || (onlyKnown[tag] && !known) {
				continue
			}
			if tag == "historic=memorial" && onlyKnownMemorials[tags["memorial"]] && !known {
				continue
			}
			kinds = append(kinds, tag)
		}
	}
	if len(kinds) == 0 {
		return squares.Poi{}, false
	}
	sort.Strings(kinds)

	poi := squares.Poi{
		Id: id, Name: name, Lat: lat, Lon: lon, Tags: kinds, Fame: fame(tags, kinds, known),
		Address: clean(address(tags), maxField),
		Hours:   clean(tags["opening_hours"], maxField),
		Phone:   clean(first(tags["phone"], tags["contact:phone"]), maxField),
		Website: website(first(tags["website"], tags["contact:website"])),

		Wheelchair: oneOf(tags["wheelchair"], "yes", "limited", "no"),
	}
	if tags["wheelchair"] == "designated" {
		poi.Wheelchair = "yes"
	}
	if slices.ContainsFunc(kinds, func(kind string) bool { return toEat[kind] }) {
		poi.Cuisine = cuisine(tags["cuisine"])
		poi.Vegetarian = oneOf(tags["diet:vegetarian"], "yes", "only")
		poi.Vegan = oneOf(tags["diet:vegan"], "yes", "only")
	} else {
		poi.Fee = oneOf(tags["fee"], "yes", "no", "donation")
		if poi.Fee != "no" {
			poi.Charge = clean(tags["charge"], maxCharge)
		}
	}
	if english := clean(tags["name:en"], maxName); !strings.EqualFold(english, name) {
		poi.NameEn = english
	}
	poi.Names = names(tags, first(poi.NameEn, poi.Name))
	return poi, true
}

// names are the ones in Languages that are not what is shown without them.
func names(tags map[string]string, otherwise string) map[string]string {
	var found map[string]string
	for _, language := range Languages {
		name := clean(tags["name:"+language], maxName)
		if name == "" || strings.EqualFold(name, otherwise) {
			continue
		}
		if found == nil {
			found = map[string]string{}
		}
		found[language] = name
	}
	return found
}

func oneOf(value string, known ...string) string {
	if slices.Contains(known, value) {
		return value
	}
	return ""
}

// cuisine reads a list such as "pizza;italian". The first ones say the most.
func cuisine(value string) []string {
	var found []string
	for _, kind := range strings.Split(value, ";") {
		kind = strings.ReplaceAll(strings.ToLower(strings.TrimSpace(kind)), " ", "_")
		if aCuisine.MatchString(kind) && !slices.Contains(found, kind) {
			found = append(found, kind)
		}
		if len(found) == maxCuisines {
			break
		}
	}
	return found
}

var aCuisine = regexp.MustCompile(`^[a-z][a-z_-]{1,30}$`)

// fame is how well-known something is, going by how many languages somebody
// wrote its name in: the Eiffel Tower has about a hundred, and a museum only
// its neighbours know has none. It grows with each doubling, so one more
// translation rarely changes it. Somewhere to eat or sleep needs an entry of its
// own in Wikipedia or Wikidata, not only its brand.
func fame(tags map[string]string, kinds []string, known bool) int {
	ordinary := !slices.ContainsFunc(kinds, func(kind string) bool { return !toEat[kind] && !toSleep[kind] })
	if ordinary && (!known || tags["brand"] != "" || tags["brand:wikidata"] != "") {
		return 0
	}
	languages := 0
	for key := range tags {
		if strings.HasPrefix(key, "name:") {
			languages++
		}
	}
	if !known && languages < 2 {
		return 0
	}
	return bits.Len(uint(languages)) + 1
}

// UsedKeys are the keys Poi reads besides those of the kinds. A star stands for
// anything, as osmium has it.
func UsedKeys() []string {
	return []string{
		"name", "name:*", "wikidata", "wikipedia", "brand", "brand:wikidata", "memorial", "addr:housenumber", "addr:street", "addr:city",
		"wheelchair", "cuisine", "diet:vegetarian", "diet:vegan", "fee", "charge", "opening_hours", "phone", "contact:phone", "website", "contact:website",
	}
}

func first(values ...string) string {
	for _, value := range values {
		if strings.TrimSpace(value) != "" {
			return value
		}
	}
	return ""
}

func clean(value string, longest int) string {
	value = strings.Join(strings.Fields(strings.ToValidUTF8(value, "")), " ")
	if runes := []rune(value); len(runes) > longest {
		return string(runes[:longest])
	}
	return value
}

func address(tags map[string]string) string {
	street := strings.TrimSpace(tags["addr:housenumber"] + " " + tags["addr:street"])
	if tags["addr:street"] == "" {
		street = ""
	}
	parts := []string{}
	for _, part := range []string{street, strings.TrimSpace(tags["addr:city"])} {
		if part != "" {
			parts = append(parts, part)
		}
	}
	return strings.Join(parts, ", ")
}

// Only web links: the tags are written by anyone, and the link is shown to people.
func website(link string) string {
	link = strings.TrimSpace(link)
	lower := strings.ToLower(link)
	if len(link) > maxField || strings.ContainsAny(link, " \t\n\"<>") ||
		!(strings.HasPrefix(lower, "https://") || strings.HasPrefix(lower, "http://")) {
		return ""
	}
	return link
}
