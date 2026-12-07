// Command flatten_places turns the nested countries > states > cities export
// (json-countries+states+cities.json) into the gzipped flat list of places read
// by datasets.LoadPlacesDataset.
//
// Run it from the backend directory:
//
//	go run ./scripts/flatten_places \
//	    -in ~/Downloads/json-countries+states+cities.json \
//	    -out datasets/places-2026-12-06.json.gz
//
// Then point datasets.LoadPlacesDataset at the new file.
package main

import (
	"backend/datasets"
	"compress/gzip"
	"encoding/json"
	"flag"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"strings"
)

type country struct {
	Name   string  `json:"name"`
	ISO2   string  `json:"iso2"`
	States []state `json:"states"`
	// Cities that do not belong to any state.
	Cities []city `json:"cities"`
}

type state struct {
	Name   string `json:"name"`
	ISO2   string `json:"iso2"`
	Cities []city `json:"cities"`
}

type city struct {
	Name      string `json:"name"`
	Latitude  string `json:"latitude"`
	Longitude string `json:"longitude"`
	TimeZone  string `json:"timezone"`
}

func flatten(countries []country) []datasets.Place {
	var places []datasets.Place

	for _, c := range countries {
		add := func(s state, cities []city) {
			for _, ci := range cities {
				places = append(places, datasets.Place{
					Name:        ci.Name,
					Latitude:    ci.Latitude,
					Longitude:   ci.Longitude,
					StateCode:   s.ISO2,
					StateName:   s.Name,
					CountryCode: c.ISO2,
					CountryName: c.Name,
					TimeZone:    ci.TimeZone,
				})
			}
		}

		for _, s := range c.States {
			add(s, s.Cities)
		}
		add(state{}, c.Cities)
	}

	return places
}

func readCountries(path string) ([]country, error) {
	file, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer file.Close()

	var countries []country
	if err := json.NewDecoder(file).Decode(&countries); err != nil {
		return nil, fmt.Errorf("%s: %w", path, err)
	}
	return countries, nil
}

// writeGzip writes through a temporary file so that a failed run does not leave
// a truncated dataset behind.
func writeGzip(path string, value any) (err error) {
	temp, err := os.CreateTemp(filepath.Dir(path), ".places-*")
	if err != nil {
		return err
	}
	defer func() {
		temp.Close()
		if err != nil {
			os.Remove(temp.Name())
		}
	}()

	gz, err := gzip.NewWriterLevel(temp, gzip.BestCompression)
	if err != nil {
		return err
	}
	if err := json.NewEncoder(gz).Encode(value); err != nil {
		return err
	}
	if err := gz.Close(); err != nil {
		return err
	}
	if err := temp.Chmod(0o644); err != nil {
		return err
	}
	if err := temp.Close(); err != nil {
		return err
	}
	return os.Rename(temp.Name(), path)
}

func run(in, out string) error {
	countries, err := readCountries(in)
	if err != nil {
		return err
	}

	places := flatten(countries)
	if len(places) == 0 {
		return fmt.Errorf("no cities found in %s, is it the countries+states+cities export?", in)
	}

	if err := writeGzip(out, places); err != nil {
		return err
	}

	log.Printf("wrote %d places to %s", len(places), out)
	return nil
}

func main() {
	in := flag.String("in", "", "nested countries+states+cities JSON file (required)")
	out := flag.String("out", "", "flat dataset to write, e.g. datasets/places-2026-12-06.json.gz (required)")
	flag.Parse()

	if *in == "" || *out == "" {
		flag.Usage()
		os.Exit(2)
	}
	if !strings.HasSuffix(*out, ".json.gz") {
		log.Fatal("-out must end in .json.gz, the loader only reads gzipped datasets")
	}

	if err := run(*in, *out); err != nil {
		log.Fatal(err)
	}
}
