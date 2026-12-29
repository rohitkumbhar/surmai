// Command pick_places makes the list of places read by
// datasets.LoadPlacesDataset: it adds to the list there is what people travel to
// according to OpenStreetMap, and the names places have in other languages or had
// before.
//
// Get the data with read.sh, and run it from the backend directory:
//
//	go run ./scripts/pick_places -in /some/folder \
//	    -list datasets/places-2026-12-28.json.gz -out datasets/places-2027-12-28.json.gz
//
// Then point datasets.LoadPlacesDataset at the new file.
package main

import (
	"backend/datasets"
	"bufio"
	"compress/gzip"
	"encoding/json"
	"flag"
	"log"
	"os"
	"path/filepath"
	"runtime"

	"github.com/ringsaturn/tzf"
)

type feature struct {
	Geometry   geometry          `json:"geometry"`
	Properties map[string]string `json:"properties"`
}

// eachLine converts the features on all cores, and hands them over in order.
func eachLine[T any](path string, convert func(feature) T, use func(T)) {
	file, err := os.Open(path)
	if err != nil {
		log.Fatal(err)
	}
	defer file.Close()
	reader := bufio.NewReaderSize(file, 1<<20)
	batches := make(chan chan []T, runtime.NumCPU())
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
			done := make(chan []T, 1)
			batches <- done
			go func() {
				var out []T
				for _, line := range lines {
					var f feature
					if json.Unmarshal(line, &f) == nil {
						out = append(out, convert(f))
					}
				}
				done <- out
			}()
		}
	}()
	for done := range batches {
		for _, t := range <-done {
			use(t)
		}
	}
}

func readList(path string) (list []datasets.Place, err error) {
	file, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer file.Close()
	unzipped, err := gzip.NewReader(file)
	if err != nil {
		return nil, err
	}
	return list, json.NewDecoder(unzipped).Decode(&list)
}

func write(path string, list []datasets.Place) error {
	file, err := os.Create(path)
	if err != nil {
		return err
	}
	defer file.Close()
	zipped, _ := gzip.NewWriterLevel(file, gzip.BestCompression)
	if err := json.NewEncoder(zipped).Encode(list); err != nil {
		return err
	}
	return zipped.Close()
}

func main() {
	in := flag.String("in", "", "folder with the files read.sh made")
	old := flag.String("list", "", "the list to add to")
	out := flag.String("out", "", "the new list")
	flag.Parse()

	list, err := readList(*old)
	if err != nil {
		log.Fatal(err)
	}
	finder, err := tzf.NewDefaultFinder()
	if err != nil {
		log.Fatal(err)
	}

	var countries, states regions
	bordersRead := make(chan bool)
	go func() {
		countries, states = readBorders(filepath.Join(*in, "borders.json"))
		close(bordersRead)
	}()
	var places []*place
	eachLine(filepath.Join(*in, "places.json"), newPlace, func(p *place) {
		if p != nil {
			places = append(places, p)
		}
	})
	countStays(filepath.Join(*in, "stays.json"), places)
	<-bordersRead

	merged := merge(list, places, countries, states, finder)
	if err := write(*out, merged); err != nil {
		log.Fatal(err)
	}
	log.Printf("%d places, with %d before", len(merged), len(list))
}
