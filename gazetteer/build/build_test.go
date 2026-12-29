package build

import (
	"context"
	"crypto/md5"
	"errors"
	"fmt"
	"gazetteer/osm"
	"gazetteer/squares"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"
)

const (
	louvre = `{"type":"Feature","id":"a2","geometry":{"type":"Polygon","coordinates":[[[2.33,48.86],[2.34,48.86],[2.34,48.862],[2.33,48.862],[2.33,48.86]]]},"properties":{"name":"Louvre","tourism":"museum","wikidata":"Q1"}}`
	cafe   = `{"type":"Feature","id":"n4","geometry":{"type":"Point","coordinates":[2.35,48.85]},"properties":{"name":"Café","amenity":"cafe"}}`
	duomo  = `{"type":"Feature","id":"n5","geometry":{"type":"Point","coordinates":[9.19,45.46]},"properties":{"name":"Duomo","tourism":"attraction"}}`
	noName = `{"type":"Feature","id":"n6","geometry":{"type":"Point","coordinates":[9.19,45.46]},"properties":{"tourism":"attraction"}}`
	// About 110 by 70 km, over the squares from 47.0 to 48.0 and 10.0 to 11.0
	park = `{"type":"Feature","id":"a7","geometry":{"type":"MultiPolygon","coordinates":[[[[10.1,47.1],[10.9,47.1],[10.9,47.9],[10.1,47.9],[10.1,47.1]]]]},"properties":{"name":"Park","boundary":"national_park"}}`
)

// A town with a hotel, in a country with one state
const settled = `{"geometry":{"type":"Point","coordinates":[1.5,1.5]},"properties":{"place":"town","name":"Somewhere"}}
{"geometry":{"type":"Point","coordinates":[1.5,1.5]},"properties":{"tourism":"hotel"}}
{"geometry":{"type":"Polygon","coordinates":[[[1,1],[2,1],[2,2],[1,2],[1,1]]]},"properties":{"boundary":"administrative","name":"Land","ISO3166-1":"XL","ISO3166-2":"XL-1"}}
`

type world struct {
	*Builder
	now      time.Time
	features []string
}

func newWorld(t *testing.T, features ...string) *world {
	w := &world{now: time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC), features: features}
	w.Builder = &Builder{
		Data: t.TempDir(), Areas: []string{Planet}, Log: slog.New(slog.DiscardHandler),
		Now: func() time.Time { return w.now },
		Features: func(_ context.Context, _ string, _ osm.Set, use func(io.Reader) error) error {
			return use(strings.NewReader("\x1e" + strings.Join(w.features, "\n\x1e") + "\n"))
		},
		// Making the list takes a second, so only its own test does
		Places: func(context.Context, func(io.Reader) error) error { return nil },
	}
	return w
}

func (w *world) run(t *testing.T) *squares.Index {
	t.Helper()
	if err := w.Run(context.Background()); err != nil {
		t.Fatal(err)
	}
	return w.index(t)
}

func (w *world) index(t *testing.T) *squares.Index {
	t.Helper()
	file, err := os.Open(filepath.Join(w.Public(), squares.IndexPath))
	if err != nil {
		t.Fatal(err)
	}
	defer file.Close()
	index, err := squares.ReadIndex(file, 1<<20)
	if err != nil {
		t.Fatal(err)
	}
	return index
}

func (w *world) square(t *testing.T, index *squares.Index, name string) []squares.Poi {
	t.Helper()
	file, err := os.Open(filepath.Join(w.Public(), squares.Path(name, index.Squares[name])))
	if err != nil {
		t.Fatal(err)
	}
	defer file.Close()
	square, _ := squares.Parse(name)
	pois, err := squares.Decode(file, square, index.Squares[name], 1<<20)
	if err != nil {
		t.Fatal(err)
	}
	return pois
}

func (w *world) files(t *testing.T) int {
	t.Helper()
	entries, err := os.ReadDir(filepath.Join(w.Public(), "v1", "squares"))
	if err != nil {
		t.Fatal(err)
	}
	return len(entries)
}

func TestRun(t *testing.T) {
	w := newWorld(t, louvre, cafe, duomo, noName, "not json")
	if w.Due(time.Hour) != 0 {
		t.Error("the first run is not due at once")
	}
	index := w.run(t)
	if len(index.Squares) != 2 || !index.WholeWorld() || !slices.Contains(index.Tags, "tourism=museum") {
		t.Errorf("index = %+v", index)
	}
	paris := w.square(t, index, "48.5_2.0")
	if len(paris) != 2 || paris[1].Id != "way/1" || paris[1].Lat != 48.861 || paris[1].Lon != 2.335 {
		t.Errorf("Paris = %+v, want the café and the middle of the Louvre", paris)
	}
	if due := w.Due(7 * 24 * time.Hour); due != 7*24*time.Hour {
		t.Errorf("due in %v, want in a week", due)
	}
	w.ExtraTags = []string{"craft=brewery"}
	if w.Due(7*24*time.Hour) != 0 {
		t.Error("other tags do not make a run due")
	}
}

func TestTheListOfPlaces(t *testing.T) {
	path := func(w *world) string { return filepath.Join(w.Public(), "v1", "places.json.gz") }
	w := newWorld(t, louvre)
	w.Places = func(_ context.Context, use func(io.Reader) error) error { return use(strings.NewReader(settled)) }
	w.run(t)
	if info, err := os.Stat(path(w)); err != nil || info.Size() < 1<<20 {
		t.Errorf("the list is not there: %v", err)
	}

	// It takes the whole world
	some := newWorld(t, louvre)
	some.Areas = []string{"europe/france"}
	if err := some.makePlaces(context.Background()); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(path(some)); err == nil {
		t.Error("there is a list of a single country")
	}

	// A list that cannot be made leaves the last one, and the squares
	w.Places = func(_ context.Context, use func(io.Reader) error) error { return use(strings.NewReader("")) }
	if err := w.Run(context.Background()); err == nil {
		t.Error("an empty list was published")
	}
	if _, err := os.Stat(path(w)); err != nil || len(w.index(t).Squares) != 1 {
		t.Errorf("the last files are gone: %v", err)
	}
}

func TestThePageSaysWhatIsPublished(t *testing.T) {
	w := newWorld(t, louvre, cafe, duomo)
	w.Areas = []string{"europe/france", "europe/italy"}
	w.Dated = func(_ context.Context, area string) (time.Time, error) {
		if area == "europe/italy" {
			return time.Date(2026, 11, 28, 20, 21, 0, 0, time.UTC), nil
		}
		return time.Date(2026, 11, 30, 20, 21, 0, 0, time.UTC), nil
	}
	page := func() string {
		content, err := os.ReadFile(filepath.Join(w.Public(), "index.html"))
		if err != nil {
			t.Fatal(err)
		}
		return string(content)
	}
	if err := w.WritePage(); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(w.Public(), "index.html")); err == nil {
		t.Error("there is a page before anything is published")
	}

	outlines := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte(poly))
	}))
	defer outlines.Close()
	w.ExtractsURL = outlines.URL
	w.run(t)
	for _, want := range []string{
		"28 November 2026, 20:21 UTC", "1 December 2026, 00:00 UTC", "<dd>3</dd>", "<dd>2, 0.1 MB</dd>",
		"europe/france, europe/italy", `href="v1/index.json.gz"`, "OpenStreetMap contributors",
	} {
		if !strings.Contains(page(), want) {
			t.Errorf("the page does not say %q:\n%s", want, page())
		}
	}

	// What an older version left has neither the size nor the date of the data
	old := `{"finished":"2026-12-24T10:00:00Z","made":"planet amenity=bar,amenity=cafe","squares":53012,"pois":6400123}`
	if err := os.WriteFile(w.statePath(), []byte(old), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := w.WritePage(); err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{"24 December 2026, 10:00 UTC", "<dd>6,400,123</dd>", "<dd>53,012</dd>", "<dd>planet</dd>"} {
		if !strings.Contains(page(), want) {
			t.Errorf("the page does not say %q:\n%s", want, page())
		}
	}
	if strings.Contains(page(), "Map data from") {
		t.Error("the page has a date for the data that nobody knows")
	}
}

func TestReplacedFilesStayForAMonth(t *testing.T) {
	w := newWorld(t, louvre, cafe, duomo)
	first := w.run(t)

	// Nothing changed: nothing is written, and no name changes
	w.now = w.now.Add(7 * 24 * time.Hour)
	if second := w.run(t); second.Squares["48.5_2.0"] != first.Squares["48.5_2.0"] || w.files(t) != 2 {
		t.Errorf("an unchanged world has other files")
	}

	changed := strings.Replace(cafe, `"Café"`, `"Café Neuf"`, 1)
	w.features = []string{louvre, changed, duomo}
	w.now = w.now.Add(7 * 24 * time.Hour)
	second := w.run(t)
	if second.Squares["48.5_2.0"] == first.Squares["48.5_2.0"] || second.Squares["45.0_9.0"] != first.Squares["45.0_9.0"] {
		t.Error("the change is not in the one square it is in")
	}
	if w.files(t) != 3 {
		t.Errorf("%d files, want the old one kept", w.files(t))
	}
	w.now = w.now.Add(29 * 24 * time.Hour)
	w.run(t)
	if w.files(t) != 3 {
		t.Errorf("%d files after 29 days, want the old one kept", w.files(t))
	}
	w.now = w.now.Add(24 * time.Hour)
	w.run(t)
	if w.files(t) != 2 {
		t.Errorf("%d files after 30 days, want the old one gone", w.files(t))
	}

	// One that comes back is not deleted later for having been away
	w.features = []string{louvre, cafe, duomo}
	w.now = w.now.Add(24 * time.Hour)
	w.run(t)
	w.features = []string{louvre, changed, duomo}
	w.now = w.now.Add(24 * time.Hour)
	w.run(t)
	w.now = w.now.Add(40 * 24 * time.Hour)
	index := w.run(t)
	w.square(t, index, "48.5_2.0")
}

func TestFarTooFewIsNotPublished(t *testing.T) {
	w := newWorld(t, louvre, cafe, duomo)
	before := w.run(t)
	w.features = []string{louvre}
	w.now = w.now.Add(7 * 24 * time.Hour)
	if err := w.Run(context.Background()); !errors.Is(err, ErrTooFew) {
		t.Errorf("err = %v, want ErrTooFew", err)
	}
	if after := w.index(t); after.Updated != before.Updated {
		t.Error("the index was replaced all the same")
	}
	// With other areas it may differ
	w.ExtraTags = []string{"craft=brewery"}
	w.run(t)
}

func TestLargeAreasAreInEverySquareTheyTouch(t *testing.T) {
	w := newWorld(t, park)
	index := w.run(t)
	if len(index.Squares) != 4 {
		t.Fatalf("the park is in %v, want 4 squares", index.Squares)
	}
	for name := range index.Squares {
		square, _ := squares.Parse(name)
		pois := w.square(t, index, name)
		if len(pois) != 1 || pois[0].Id != "relation/3" || !square.Contains(pois[0].Lat, pois[0].Lon) {
			t.Errorf("%s = %+v, want the park at a point in this square", name, pois)
		}
	}
}

const poly = `test
1
   10.0   47.0
   11.2   47.0
   11.2   48.0
   10.0   48.0
   10.0   47.0
END
!2
   10.6   47.1
   10.9   47.1
   10.9   47.4
   10.6   47.4
END
END
`

func TestAreasSayWhatTheyCover(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/europe/test.poly" {
			http.NotFound(w, r)
			return
		}
		_, _ = w.Write([]byte(poly))
	}))
	defer server.Close()
	w := newWorld(t, park, duomo)
	w.Areas, w.ExtractsURL = []string{"europe/test"}, server.URL
	index := w.run(t)
	if index.WholeWorld() || !slices.Equal(index.Covered, []string{"47.0_10.0", "47.5_10.0", "47.5_10.5"}) {
		t.Errorf("covered = %v, want the squares with no border and no hole", index.Covered)
	}
	// 45.0_9.0 lies outside, but something of the area is in it
	if !slices.Equal(index.Partial, []string{"45.0_9.0", "47.0_10.5", "47.0_11.0", "47.5_11.0"}) {
		t.Errorf("partial = %v", index.Partial)
	}
}

func TestCheckAreas(t *testing.T) {
	for _, good := range [][]string{{"planet"}, {"europe/france", "europe/italy/nord-ovest"}} {
		if err := CheckAreas(good); err != nil {
			t.Errorf("%v: %v", good, err)
		}
	}
	for _, bad := range [][]string{nil, {"planet", "europe"}, {"../etc"}, {"Europe"}, {"europe/"}, {"-o x"}} {
		if err := CheckAreas(bad); err == nil {
			t.Errorf("%v was accepted", bad)
		}
	}
}

func TestDownloadGoesOnWhereItStopped(t *testing.T) {
	content := strings.Repeat("0123456789", 5000)
	var mutex sync.Mutex
	var ranges []string
	current := "/dated-1.osm.pbf"
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mutex.Lock()
		defer mutex.Unlock()
		switch {
		case r.URL.Path == "/latest.osm.pbf":
			http.Redirect(w, r, current, http.StatusFound)
		case r.URL.Path == "/latest.osm.pbf.md5":
			fmt.Fprintf(w, "%x  latest.osm.pbf\n", md5.Sum([]byte(content)))
		case r.Method == http.MethodHead:
		default:
			ranges = append(ranges, r.Header.Get("Range"))
			if len(ranges) == 1 {
				// The connection breaks after a while
				w.Header().Set("Content-Length", fmt.Sprint(len(content)))
				_, _ = w.Write([]byte(content[:20000]))
				return
			}
			http.ServeContent(w, r, "x", time.Time{}, strings.NewReader(content))
		}
	}))
	defer server.Close()

	b := &Builder{Data: t.TempDir(), Log: slog.New(slog.DiscardHandler), RetryWait: time.Millisecond}
	path := filepath.Join(b.Data, "file.osm.pbf")
	if err := b.download(context.Background(), server.URL+"/latest.osm.pbf", path); err != nil {
		t.Fatal(err)
	}
	if got, _ := os.ReadFile(path); string(got) != content {
		t.Errorf("got %d bytes, want the %d of the file", len(got), len(content))
	}
	if len(ranges) != 2 || ranges[1] != "bytes=20000-" {
		t.Errorf("ranges = %q, want the rest asked for", ranges)
	}

	// A part of last week's file is no beginning of this week's
	_ = os.WriteFile(path+".part", []byte("old"), 0o644)
	_ = os.WriteFile(path+".part.url", []byte(server.URL+"/dated-0.osm.pbf"), 0o644)
	if err := b.download(context.Background(), server.URL+"/latest.osm.pbf", path); err != nil {
		t.Fatal(err)
	}

	// A damaged file is not used
	_ = os.WriteFile(path+".part", []byte(strings.Repeat("x", len(content))), 0o644)
	_ = os.WriteFile(path+".part.url", []byte(server.URL+current), 0o644)
	if err := b.download(context.Background(), server.URL+"/latest.osm.pbf", path); err == nil || !strings.Contains(err.Error(), "checksum") {
		t.Errorf("err = %v, want the checksum to be wrong", err)
	}
	if _, err := os.Stat(path + ".part"); err == nil {
		t.Error("the damaged part is still there")
	}
}

// updateTool puts a stand-in for pyosmium-up-to-date in the path.
func updateTool(t *testing.T, script string) {
	t.Helper()
	folder := t.TempDir()
	if err := os.WriteFile(filepath.Join(folder, "pyosmium-up-to-date"), []byte("#!/bin/sh\n"+script+"\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	t.Setenv("PATH", folder+string(os.PathListSeparator)+os.Getenv("PATH"))
}

func TestTheFileIsOnlyDownloadedAgainWhenItHasToBe(t *testing.T) {
	const fresh = "a new file"
	for name, test := range map[string]struct {
		script string
		age    time.Duration
		want   string
	}{
		"up to date":              {"exit 0", 8 * 24 * time.Hour, "the file"},
		"the server is away":      {"echo cannot download >&2; exit 3", 8 * 24 * time.Hour, "the file"},
		"it broke off":            {"exit 254", 8 * 24 * time.Hour, "the file"},
		"it is damaged":           {"exit 2", 8 * 24 * time.Hour, fresh},
		"it was away for so long": {"exit 3", 80 * 24 * time.Hour, fresh},
	} {
		t.Run(name, func(t *testing.T) {
			updateTool(t, test.script)
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if strings.HasSuffix(r.URL.Path, ".md5") {
					fmt.Fprintf(w, "%x  planet.osm.pbf\n", md5.Sum([]byte(fresh)))
					return
				}
				_, _ = w.Write([]byte(fresh))
			}))
			defer server.Close()

			b := &Builder{Data: t.TempDir(), Log: slog.New(slog.DiscardHandler), PlanetURL: server.URL + "/planet.osm.pbf", Now: time.Now}
			path := b.sourcePath(Planet)
			_ = os.MkdirAll(filepath.Dir(path), 0o755)
			_ = os.WriteFile(path, []byte("the file"), 0o644)
			then := time.Now().Add(-test.age)
			_ = os.Chtimes(path, then, then)
			// What a run that was stopped left
			left := filepath.Join(filepath.Dir(path), "tmp95_sq6pj-planet.osm.pbf")
			_ = os.WriteFile(left, []byte("half"), 0o644)

			if err := b.fetchSource(context.Background(), Planet); err != nil {
				t.Fatal(err)
			}
			if got, _ := os.ReadFile(path); string(got) != test.want {
				t.Errorf("the file is %q, want %q", got, test.want)
			}
			if _, err := os.Stat(left); err == nil {
				t.Error("the file of the run that was stopped is still there")
			}
		})
	}
}
