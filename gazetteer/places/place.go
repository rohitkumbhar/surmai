package places

import (
	"cmp"
	"maps"
	"math"
	"slices"
	"strconv"
	"strings"
	"unicode"
)

// languages the app is translated to, other than English.
var languages = []string{"cs", "de", "es", "fr", "ja", "pt"}

type place struct {
	kind     string
	lat, lon float64
	km2      float64
	people   int
	shore    *region // of an island

	name  string            // the English one, or else a readable one
	names map[string]string // by language, and as "local" the one used there
	older []string          // that it had before or also goes by
	keys  []string          // all of names, folded
	other []string          // older, official and short names, folded

	near  int  // places to stay within 3 km, or on the island
	own   int  // the ones that are nearer to it than to any other place
	apart bool // whether a neighbourhood is outside of cities and towns
	port  bool // whether a ferry or cruise ship calls there
	taken bool // whether the list has it
}

// wanted tells the places people travel to from the rest, mostly by the hotels
// there. Neighbourhoods are how some seaside and ski resorts are mapped.
func (p *place) wanted() bool {
	switch p.kind {
	case "city":
		return true
	case "town":
		return p.near >= 1 || p.people >= 5000 || p.port
	case "village":
		// In a port such as Geiranger, the hotels can all be nearer to a hamlet
		return p.near >= 3 && (p.own >= 2 || p.port)
	case "hamlet":
		return p.own >= 15
	case "suburb", "neighbourhood":
		return p.own >= 20 && p.apart
	case "island":
		return p.near >= 5 && p.km2 < 80000
	}
	return false
}

// rank puts the best known places first.
func (p *place) rank() float64 {
	kind := map[string]float64{"city": 4, "town": 3, "island": 2.5, "village": 2}[p.kind]
	return kind + math.Log10(float64(p.people+1))/2 + math.Log10(float64(p.near+1))
}

func (p *place) part() bool { return p.kind == "suburb" || p.kind == "neighbourhood" }

// reach is how far an island goes from its middle, about.
func (p *place) reach() float64 { return min(max(3, math.Sqrt(p.km2/math.Pi)), 100) }

func newPlace(f feature) *place {
	tags := f.Tags
	local := tags["name"]
	lon, lat, km2 := f.Geometry.middle()
	if local == "" || (lon == 0 && lat == 0) {
		return nil
	}
	p := &place{kind: tags["place"], lat: lat, lon: lon, km2: km2, names: map[string]string{"local": local}}
	p.people, _ = strconv.Atoi(strings.NewReplacer(",", "", " ", "", ".", "").Replace(tags["population"]))
	if p.kind == "island" && tags["wikidata"] != "" && km2 > .1 {
		p.shore = newRegion("", "", f.Geometry, 0)
	}

	p.name = tags["name:en"]
	if p.name == "" && !latin(local) {
		p.name = readable(tags)
	}
	if p.name == "" || (latin(local) && fold(p.name) == fold(local)) {
		p.name = local // "Vík" rather than "Vik"
	}
	for _, language := range append([]string{"en"}, languages...) {
		if name := tags["name:"+language]; name != "" {
			p.names[language] = name
		}
	}
	p.older = older(tags)
	for key, value := range tags {
		into := &p.other
		switch strings.Split(key, ":")[0] {
		case "name", "int_name":
			into = &p.keys
		case "alt_name", "old_name", "official_name", "short_name", "loc_name":
		default:
			continue
		}
		for _, name := range append(strings.FieldsFunc(value, func(r rune) bool { return r == ';' || r == '/' }), value) {
			if name = fold(name); name != "" && !slices.Contains(*into, name) {
				*into = append(*into, name)
			}
		}
	}
	return p
}

func latin(name string) bool {
	return name != "" && !strings.ContainsFunc(name, func(r rune) bool { return unicode.IsLetter(r) && !unicode.Is(unicode.Latin, r) })
}

// readable finds a name in Latin script for a place without an English one.
func readable(tags map[string]string) string {
	keys := []string{"int_name", "name:ja_rm", "name:zh_pinyin"}
	for _, key := range slices.Sorted(maps.Keys(tags)) {
		if strings.HasPrefix(key, "name:") && strings.Contains(key, "Latn") {
			keys = append(keys, key)
		}
	}
	for _, key := range append(keys, "name:fr", "name:es", "name:de", "name:pt", "name:cs") {
		if latin(tags[key]) {
			return tags[key]
		}
	}
	// Some names are in more than one script: "Fès ⴼⴰⵙ فاس"
	return strings.Join(slices.DeleteFunc(strings.Fields(tags["name"]), func(word string) bool {
		return !latin(word) || !strings.ContainsFunc(word, unicode.IsLetter)
	}), " ")
}

// older lists the names people may still search for, such as Saigon. Some tags
// say until when: "old_name:en:1924--1991".
func older(tags map[string]string) (names []string) {
	order := map[string]int{"old_name": 1, "alt_name": 2, "int_name": 3, "loc_name": 4}
	keys := slices.DeleteFunc(slices.Sorted(maps.Keys(tags)), func(key string) bool {
		parts := append(strings.Split(key, ":"), "")
		return order[parts[0]] == 0 || (parts[1] != "" && parts[1] != "en" && !slices.Contains(languages, parts[1]))
	})
	slices.SortStableFunc(keys, func(a, b string) int {
		return cmp.Compare(order[strings.Split(a, ":")[0]], order[strings.Split(b, ":")[0]])
	})
	for _, key := range keys {
		for _, name := range strings.Split(tags[key], ";") {
			name = strings.TrimSpace(name)
			readable := strings.Contains(key, ":") || latin(name) || latin(tags["name"])
			if readable && len([]rune(name)) >= 3 && len(name) <= 60 {
				names = append(names, name)
			}
		}
	}
	return names
}

const cell = 0.05 // degrees

func cellAt(lon, lat float64) [2]int { return [2]int{floor(lon / cell), floor(lat / cell)} }

// grid has places by where they are.
type grid map[[2]int][]*place

func (g grid) add(p *place) { g[cellAt(p.lon, p.lat)] = append(g[cellAt(p.lon, p.lat)], p) }

// around calls use for the places within so many kilometres.
func (g grid) around(lon, lat, within float64, use func(p *place, km float64)) {
	c := cellAt(lon, lat)
	height := int(math.Ceil(within / degree / cell))
	width := int(math.Ceil(within / degree / cell / max(math.Cos(lat*math.Pi/180), .05)))
	for x := c[0] - width; x <= c[0]+width; x++ {
		for y := c[1] - height; y <= c[1]+height; y++ {
			for _, p := range g[[2]int{x, y}] {
				if km := distance(lon, lat, p.lon, p.lat); km < within {
					use(p, km)
				}
			}
		}
	}
}

func distance(aLon, aLat, bLon, bLat float64) float64 {
	return math.Hypot((aLon-bLon)*math.Cos(aLat*math.Pi/180), aLat-bLat) * degree
}

// countStays works out how many hotels and the like each place has.
func countStays(stays [][2]float64, places []*place) {
	near := grid{}
	shores, islands := regions{}, map[*region]*place{}
	for _, p := range places {
		if p.kind != "island" {
			near.add(p)
		} else if p.shore != nil {
			shores.add(p.shore)
			islands[p.shore] = p
		}
	}
	for _, stay := range stays {
		for _, shore := range shores[[2]int{floor(stay[0]), floor(stay[1])}] {
			if shore.has(stay[0], stay[1]) {
				islands[shore].near++
			}
		}
		// It counts for the nearest place, and for the neighbourhood it is in
		var nearest, part *place
		nearestKm, partKm := 3.0, 3.0
		near.around(stay[0], stay[1], 3, func(p *place, km float64) {
			p.near++
			if km < nearestKm && !p.part() {
				nearest, nearestKm = p, km
			}
			if km < partKm {
				part, partKm = p, km
			}
		})
		if nearest != nil {
			nearest.own++
		}
		if part != nil && part.part() {
			part.own++
		}
	}
	for _, p := range places {
		if p.part() {
			p.apart = true
			near.around(p.lon, p.lat, 15, func(q *place, km float64) {
				if q.kind == "city" || (q.kind == "town" && km < 1.5) {
					p.apart = false
				}
			})
		}
	}
}

// findPorts marks the town or village nearest to each ferry terminal.
func findPorts(terminals [][2]float64, places []*place) {
	near := grid{}
	for _, p := range places {
		if p.kind == "town" || p.kind == "village" {
			near.add(p)
		}
	}
	for _, at := range terminals {
		var nearest *place
		nearestKm := 3.0
		near.around(at[0], at[1], 3, func(p *place, km float64) {
			if km < nearestKm {
				nearest, nearestKm = p, km
			}
		})
		if nearest != nil {
			nearest.port = true
		}
	}
}
