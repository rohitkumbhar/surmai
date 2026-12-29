package main

import (
	"backend/datasets"
	"cmp"
	"maps"
	"slices"
	"strconv"
	"strings"

	"github.com/ringsaturn/tzf"
)

type entry struct {
	datasets.Place
	at *place // in OpenStreetMap, if it was found
}

func (e entry) rank() float64 {
	if e.at == nil {
		return 0
	}
	return e.at.rank()
}

func (e entry) lonLat() (lon, lat float64) {
	lon, _ = strconv.ParseFloat(e.Longitude, 64)
	lat, _ = strconv.ParseFloat(e.Latitude, 64)
	return lon, lat
}

func (e *entry) move(p *place) {
	e.Longitude, e.Latitude = strconv.FormatFloat(p.lon, 'f', 5, 64), strconv.FormatFloat(p.lat, 'f', 5, 64)
}

// name adds what the place is called in other languages, and was before.
func (e *entry) name(p *place) {
	e.at, e.Translations, e.OtherNames = p, map[string]string{}, nil
	seen := []string{datasets.SearchText(e.Name)}
	for _, language := range slices.Sorted(maps.Keys(p.names)) {
		if name := p.names[language]; name != e.Name {
			e.Translations[language] = name
			seen = append(seen, datasets.SearchText(name))
		}
	}
	for _, name := range append([]string{p.name}, p.older...) {
		if text := datasets.SearchText(name); !slices.Contains(seen, text) {
			seen = append(seen, text)
			e.OtherNames = append(e.OtherNames, name)
		}
	}
}

// off is how many kilometres the list may be wrong without a second look.
const off = 25

type atlas struct {
	named  map[string][]*place
	wanted grid
	states regions
}

// find returns the place an entry of the list stands for: the nearest one with
// that name, or a wanted one next to it with nearly that name. A town that is
// farther away has to be in the same state.
func (a atlas) find(e entry) *place {
	lon, lat := e.lonLat()
	key := fold(e.Name)
	var best *place
	bestScore := 0.0
	for _, p := range a.named[key] {
		km := distance(lon, lat, p.lon, p.lat)
		score := 200 - km + p.rank()
		if p.wanted() {
			score += 5
		}
		if p.kind == "island" {
			score -= 100
		}
		within := max(off, map[string]float64{"city": 70, "town": 50, "island": p.reach()}[p.kind])
		if km >= within || score <= bestScore {
			continue
		}
		if km >= off && p.kind != "island" {
			if state := a.states.at(p.lon, p.lat, 0); state == nil || state.code != e.CountryCode+"-"+e.StateCode {
				continue
			}
		}
		best, bestScore = p, score
	}
	if best == nil {
		a.wanted.around(lon, lat, 6, func(p *place, km float64) {
			if score := 50 - km*3 + p.rank(); score > bestScore && (p.other[key] || alike(key, p.keys)) {
				best, bestScore = p, score
			}
		})
	}
	return best
}

// alike allows a letter or two of difference, or a word for "city" at the end.
func alike(key string, keys map[string]bool) bool {
	digits := func(s string) string {
		return strings.Map(func(r rune) rune {
			if r >= '0' && r <= '9' {
				return r
			}
			return -1
		}, s)
	}
	for k := range keys {
		for _, word := range []string{"shi", "city", "cho", "machi", "mura", "gun", "town", "municipality"} {
			if key == k+word || k == key+word {
				return true
			}
		}
		if shorter := min(len(key), len(k)); shorter >= 5 && digits(key) == digits(k) && differences(key, k) <= 1+shorter/10 {
			return true
		}
	}
	return false
}

// differences counts the letters to change, add or leave out.
func differences(a, b string) int {
	x, y := []rune(a), []rune(b)
	row := make([]int, len(y)+1)
	for j := range row {
		row[j] = j
	}
	for i := range x {
		last := row[0]
		row[0] = i + 1
		for j := range y {
			change := last
			if x[i] != y[j] {
				change++
			}
			last = row[j+1]
			row[j+1] = min(change, row[j]+1, last+1)
		}
	}
	return row[len(y)]
}

// merge adds the wanted places to the list, and leaves out what it has twice. An
// entry of the list keeps its name, so that nobody misses it.
func merge(list []datasets.Place, places []*place, countries, states regions, finder tzf.F) []datasets.Place {
	known := atlas{map[string][]*place{}, grid{}, states}
	for _, p := range places {
		for key := range p.keys {
			known.named[key] = append(known.named[key], p)
		}
		if p.wanted() && p.kind != "island" {
			known.wanted.add(p)
		}
	}

	// How the list writes the names of countries and states
	countryNames, stateNames := map[string]string{}, map[string]string{}
	sharing := map[*place][]entry{}
	var merged []entry
	for _, before := range list {
		countryNames[before.CountryCode] = before.CountryName
		stateNames[before.CountryCode+"-"+before.StateCode] = before.StateName
		e := entry{Place: before}
		if p := known.find(e); p != nil {
			p.taken = true
			sharing[p] = append(sharing[p], e)
		} else {
			merged = append(merged, e)
		}
	}
	there := grid{}
	for _, p := range places {
		if entries := sharing[p]; entries != nil {
			there.add(p)
			merged = append(merged, once(entries, p, states)...)
		}
	}

	added := slices.DeleteFunc(slices.Clone(places), func(p *place) bool { return p.taken || !p.wanted() })
	slices.SortStableFunc(added, func(a, b *place) int { return cmp.Compare(b.rank(), a.rank()) })
	for _, p := range added {
		twice := false
		there.around(p.lon, p.lat, 8, func(q *place, _ float64) {
			twice = twice || q.keys[fold(p.name)] || p.keys[fold(q.name)]
		})
		country, state := countries.at(p.lon, p.lat, 0), states.at(p.lon, p.lat, p.km2*.8)
		if twice || (country == nil && state == nil) {
			continue
		}
		there.add(p)
		e := entry{Place: datasets.Place{Name: p.name, TimeZone: finder.GetTimezoneName(p.lon, p.lat)}}
		if state != nil {
			e.CountryCode, e.StateCode, _ = strings.Cut(state.code, "-")
			e.StateName = cmp.Or(stateNames[state.code], state.name)
		}
		if country != nil && country.code != e.CountryCode { // such as Puerto Rico
			e.CountryCode, e.StateCode, e.CountryName = country.code, "", country.name
		}
		e.CountryName = cmp.Or(countryNames[e.CountryCode], e.CountryName, e.StateName) // such as Saint Helena
		e.move(p)
		e.name(p)
		merged = append(merged, e)
	}
	slices.SortStableFunc(merged, func(a, b entry) int { return cmp.Compare(b.rank(), a.rank()) })

	// The database takes a name only once in each state, so the best known stays
	seen := map[[3]string]bool{}
	var out []datasets.Place
	for _, e := range merged {
		if key := [3]string{e.Name, e.StateName, e.CountryName}; !seen[key] {
			seen[key] = true
			out = append(out, e.Place)
		}
	}
	return out
}

// once returns the entries of the list for one place. The best one stands for
// it, and the others only stay if searching for their name would not find it.
func once(entries []entry, p *place, states regions) []entry {
	score := func(e entry) float64 {
		lon, lat := e.lonLat()
		score := -distance(lon, lat, p.lon, p.lat)
		if state := states.at(p.lon, p.lat, 0); state != nil && state.code == e.CountryCode+"-"+e.StateCode {
			score += 50
		}
		if fold(e.Name) == fold(p.name) {
			score += 100
		}
		return score
	}
	slices.SortStableFunc(entries, func(a, b entry) int { return cmp.Compare(score(b), score(a)) })
	best := &entries[0]
	best.name(p)
	if lon, lat := best.lonLat(); p.kind != "island" && distance(lon, lat, p.lon, p.lat) >= off {
		best.move(p)
	}
	names := []string{datasets.SearchText(best.Name)}
	for _, name := range best.Translations {
		names = append(names, datasets.SearchText(name))
	}
	return slices.DeleteFunc(entries, func(e entry) bool {
		return e.at == nil && slices.Contains(names, datasets.SearchText(e.Name))
	})
}
