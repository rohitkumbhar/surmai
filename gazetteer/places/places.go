// Package places makes a list of the cities, towns, villages and islands people
// travel to, with the names they have in other languages or had before. Surmai
// comes with that list, for choosing the destinations of a trip.
package places

import (
	"bufio"
	"bytes"
	"cmp"
	"compress/gzip"
	_ "embed"
	"encoding/json"
	"errors"
	"io"
	"runtime"
	"runtime/debug"
	"slices"
	"strconv"
	"strings"

	"github.com/ringsaturn/tzf"
)

// Path is where the list is published.
const Path = "v1/places.json.gz"

// Filter says what osmium has to pick for the list: the places, the hotels and
// ferry terminals that tell which ones people travel to, and the borders.
var Filter = []string{
	"nwr/place=city,town,village,hamlet,island", "n/place=suburb,neighbourhood",
	"nwr/tourism=" + strings.Join(stays, ","), "nwr/leisure=resort", "nwr/amenity=ferry_terminal", "r/ISO3166-1", "r/ISO3166-2",
}

var stays = []string{"hotel", "hostel", "guest_house", "motel", "apartment", "chalet"}

// Place is an entry of the list. The best known places come first.
type Place struct {
	Name        string `json:"name"`
	Latitude    string `json:"latitude"`
	Longitude   string `json:"longitude"`
	StateCode   string `json:"state_code"`
	StateName   string `json:"state_name"`
	CountryCode string `json:"country_code"`
	CountryName string `json:"country_name"`
	TimeZone    string `json:"timezone"`
	// Translations has its name by language, and as "local" the one used there.
	Translations map[string]string `json:"translations,omitempty"`
	// OtherNames has older names and other spellings, such as Saigon.
	OtherNames []string `json:"other_names,omitempty"`
}

// base is the list of https://github.com/dr5hn/countries-states-cities-database
// that the places of OpenStreetMap are added to, so that Surmai loses no names.
//
//go:embed base.json.gz
var base []byte

// Make reads what osmium exported of the whole world, and returns the list as it
// is published and how many places are on it.
func Make(source io.Reader) (content []byte, count int, err error) {
	var list []Place
	unzipped, err := gzip.NewReader(bytes.NewReader(base))
	if err != nil {
		return nil, 0, err
	}
	if err := json.NewDecoder(unzipped).Decode(&list); err != nil {
		return nil, 0, err
	}

	// The world takes a lot of memory, so it is given back sooner than usual
	defer debug.SetGCPercent(debug.SetGCPercent(25))
	var places []*place
	var stays, terminals [][2]float64
	countries, states := regions{}, regions{}
	err = eachFeature(source, func(f found) {
		if f.place != nil {
			places = append(places, f.place)
		}
		if f.stay {
			stays = append(stays, f.at)
		}
		if f.terminal {
			terminals = append(terminals, f.at)
		}
		if f.country != nil {
			countries.add(f.country)
		}
		if f.state != nil {
			states.add(f.state)
		}
	})
	if err != nil {
		return nil, 0, err
	}
	if len(places) == 0 || len(stays) == 0 || len(countries) == 0 || len(states) == 0 {
		return nil, 0, errors.New("the places, the hotels or the borders are missing")
	}
	countStays(stays, places)
	findPorts(terminals, places)
	list = merge(list, places, countries, states)
	if err := setTimeZones(list); err != nil {
		return nil, 0, err
	}

	var zipped bytes.Buffer
	writer, _ := gzip.NewWriterLevel(&zipped, gzip.BestCompression)
	if err := json.NewEncoder(writer).Encode(list); err != nil {
		return nil, 0, err
	}
	if err := writer.Close(); err != nil {
		return nil, 0, err
	}
	return zipped.Bytes(), len(list), nil
}

// setTimeZones works out the time zones of the places that were added, so that
// Surmai does not have to.
func setTimeZones(list []Place) error {
	finder, err := tzf.NewDefaultFinder()
	if err != nil {
		return err
	}
	for i := range list {
		if p := &list[i]; p.TimeZone == "" {
			lon, _ := strconv.ParseFloat(p.Longitude, 64)
			lat, _ := strconv.ParseFloat(p.Latitude, 64)
			p.TimeZone = finder.GetTimezoneName(lon, lat)
		}
	}
	return nil
}

// feature is one line that osmium export writes.
type feature struct {
	Geometry geometry          `json:"geometry"`
	Tags     map[string]string `json:"properties"`
}

// found is what a feature is used for.
type found struct {
	place          *place
	stay, terminal bool
	at             [2]float64
	country, state *region
}

func read(f feature) (all found) {
	tags := f.Tags
	if tags["place"] != "" {
		all.place = newPlace(f)
	}
	all.stay = slices.Contains(stays, tags["tourism"]) || tags["leisure"] == "resort"
	all.terminal = tags["amenity"] == "ferry_terminal"
	if all.stay || all.terminal {
		all.at[0], all.at[1], _ = f.Geometry.middle()
	}
	// Some islands have a code too, such as Java, which has provinces
	if tags["boundary"] != "" || tags["admin_level"] != "" {
		const detail = 0.002 // about 200 metres
		name := cmp.Or(tags["name:en"], tags["name"])
		if code := cmp.Or(tags["ISO3166-1:alpha2"], tags["ISO3166-1"]); len(code) == 2 {
			all.country = newRegion(code, name, f.Geometry, detail)
		}
		if code := tags["ISO3166-2"]; strings.Contains(code, "-") {
			all.state = newRegion(code, name, f.Geometry, detail)
		}
	}
	return all
}

// eachFeature reads the lines on all cores, and hands them over in order.
func eachFeature(source io.Reader, use func(found)) error {
	reader := bufio.NewReaderSize(source, 1<<20)
	batches := make(chan chan []found, runtime.NumCPU())
	var err error
	go func() {
		defer close(batches)
		for err == nil {
			var lines [][]byte
			for size := 0; size < 1<<20 && err == nil; {
				var line []byte
				line, err = reader.ReadBytes('\n')
				lines = append(lines, line)
				size += len(line)
			}
			done := make(chan []found, 1)
			batches <- done
			go func() {
				var all []found
				for _, line := range lines {
					var f feature
					if json.Unmarshal(bytes.TrimLeft(line, "\x1e"), &f) == nil {
						all = append(all, read(f))
					}
				}
				done <- all
			}()
		}
	}()
	for done := range batches {
		for _, f := range <-done {
			use(f)
		}
	}
	if errors.Is(err, io.EOF) {
		return nil
	}
	return err
}
