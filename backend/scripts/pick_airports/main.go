// Command pick_airports makes the list of airports read by
// datasets.LoadAirportsDataset out of the one of OurAirports.
//
// Download https://davidmegginson.github.io/ourairports-data/airports.csv, and
// run it from the backend directory:
//
//	go run ./scripts/pick_airports -in ~/Downloads/airports.csv -list datasets/airports.json
//
// It says what is new and what changed, compared with the list it replaces.
package main

import (
	"backend/datasets"
	"bytes"
	"cmp"
	"encoding/csv"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"log"
	"os"
	"slices"
	"strings"
)

// How the airports of a search are ordered, which shows only the first ones.
var rank = map[string]int{"large_airport": 0, "medium_airport": 1}

const others = 2

// Entries that are no airports. Everyone can edit the list, and XXX is Santa's.
var jokes = map[string]bool{"XXX": true}

type listed struct {
	datasets.AirportDatasetEntry
	rank int
}

// withCity adds the city to a name that does not say it, as in "Charles de Gaulle
// International Airport (Paris)": airports are looked up by their names.
func withCity(name, municipality string) string {
	city := municipality
	if end := strings.IndexAny(city, "(,/"); end >= 0 {
		city = city[:end]
	}
	city = strings.TrimSpace(city)
	plain := func(text string) string { return strings.ToLower(datasets.AsciiName(text)) }
	if city == "" || strings.Contains(plain(name), plain(city)) {
		return name
	}
	return name + " (" + city + ")"
}

// pick returns the airports people can have a ticket for, the largest first:
// those with a code that are large or medium, a seaplane base, or have regular
// flights. The others with a code are airstrips.
func pick(source io.Reader) ([]listed, error) {
	reader := csv.NewReader(source)
	header, err := reader.Read()
	if err != nil {
		return nil, err
	}
	column := map[string]int{}
	for i, name := range header {
		column[name] = i
	}
	for _, name := range []string{"type", "name", "latitude_deg", "longitude_deg", "iso_country", "scheduled_service", "iata_code", "municipality"} {
		if _, ok := column[name]; !ok {
			return nil, fmt.Errorf("there is no column %q", name)
		}
	}

	var airports []listed
	for {
		row, err := reader.Read()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return nil, err
		}
		kind, code := row[column["type"]], row[column["iata_code"]]
		order, bigger := rank[kind]
		if len(code) != 3 || jokes[code] || (!bigger && kind != "seaplane_base" && row[column["scheduled_service"]] != "yes") {
			continue
		}
		if !bigger {
			order = others
		}
		airports = append(airports, listed{rank: order, AirportDatasetEntry: datasets.AirportDatasetEntry{
			Name: withCity(strings.TrimSpace(row[column["name"]]), row[column["municipality"]]), IataCode: code, IsoCountry: row[column["iso_country"]],
			Latitude: row[column["latitude_deg"]], Longitude: row[column["longitude_deg"]],
		}})
	}
	slices.SortFunc(airports, func(a, b listed) int {
		return cmp.Or(cmp.Compare(a.rank, b.rank), cmp.Compare(a.IataCode, b.IataCode))
	})
	return airports, nil
}

// merge adds the airports that are only on the list so far, such as closed ones
// and those with a new code: people still add flights they took years ago.
func merge(picked []listed, before []datasets.AirportDatasetEntry) (airports, kept []datasets.AirportDatasetEntry) {
	there := map[string]bool{}
	for _, airport := range picked {
		there[airport.IataCode] = true
		airports = append(airports, airport.AirportDatasetEntry)
	}
	for _, airport := range before {
		if airport.IataCode != "" && !jokes[airport.IataCode] && !there[airport.IataCode] {
			kept = append(kept, airport)
		}
	}
	slices.SortFunc(kept, func(a, b datasets.AirportDatasetEntry) int { return cmp.Compare(a.IataCode, b.IataCode) })
	return append(airports, kept...), kept
}

// write puts each airport on a line of its own, so that a change can be read.
func write(path string, airports []datasets.AirportDatasetEntry) error {
	var out bytes.Buffer
	for i, airport := range airports {
		line := &bytes.Buffer{}
		encoder := json.NewEncoder(line)
		encoder.SetEscapeHTML(false)
		if err := encoder.Encode(airport); err != nil {
			return err
		}
		out.WriteString(map[bool]string{true: "[\n", false: ",\n"}[i == 0])
		out.Write(bytes.TrimSpace(line.Bytes()))
	}
	out.WriteString("\n]\n")
	return os.WriteFile(path, out.Bytes(), 0o644)
}

func run(in, list string) error {
	source, err := os.Open(in)
	if err != nil {
		return err
	}
	defer source.Close()
	picked, err := pick(source)
	if err != nil {
		return fmt.Errorf("%s: %w", in, err)
	}
	if len(picked) == 0 {
		return fmt.Errorf("no airports found in %s, is it the airports.csv of OurAirports?", in)
	}

	content, err := os.ReadFile(list)
	if err != nil {
		return err
	}
	var before []datasets.AirportDatasetEntry
	if err := json.Unmarshal(content, &before); err != nil {
		return fmt.Errorf("%s: %w", list, err)
	}
	airports, kept := merge(picked, before)
	if err := write(list, airports); err != nil {
		return err
	}

	known := map[string]datasets.AirportDatasetEntry{}
	for _, airport := range before {
		known[airport.IataCode] = airport
	}
	added, changed := 0, 0
	for _, airport := range picked {
		if old, ok := known[airport.IataCode]; !ok {
			added++
		} else if old != airport.AirportDatasetEntry {
			changed++
		}
	}
	log.Printf("%d airports: %d new, %d changed, %d no longer listed but kept", len(airports), added, changed, len(kept))
	return nil
}

func main() {
	in := flag.String("in", "", "airports.csv of OurAirports (required)")
	list := flag.String("list", "", "the list to renew, datasets/airports.json (required)")
	flag.Parse()
	if *in == "" || *list == "" {
		flag.Usage()
		os.Exit(2)
	}
	if err := run(*in, *list); err != nil {
		log.Fatal(err)
	}
}
