package testutil

import (
	"backend/datasets"
	"compress/gzip"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// LoadPlaces loads a short list of places the way the bundled one is loaded,
// which takes minutes on GitHub.
func LoadPlaces(t testing.TB, app core.App, places []datasets.Place) {
	t.Helper()
	previous := datasets.Dir
	datasets.Dir = t.TempDir()
	defer func() { datasets.Dir = previous }()

	file, err := os.Create(filepath.Join(datasets.Dir, datasets.PlacesFile))
	if err != nil {
		t.Fatal(err)
	}
	zipped := gzip.NewWriter(file)
	if err := json.NewEncoder(zipped).Encode(places); err != nil {
		t.Fatal(err)
	}
	if err := zipped.Close(); err != nil {
		t.Fatal(err)
	}
	_ = file.Close()
	if count, err := datasets.LoadPlacesDataset(app, TimezoneFinder()); err != nil || int(count) != len(places) {
		t.Fatalf("loaded %d of %d places, error %v", count, len(places), err)
	}
}
