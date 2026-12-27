package pois_test

import (
	"backend/explore"
	"backend/pois"
	"backend/testutil"
	"fmt"
	"gazetteer/squares"
	"net/http"
	"net/http/httptest"
	"reflect"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

var now = time.Date(2026, 6, 1, 12, 0, 0, 0, time.UTC)

func at(t time.Time) func() time.Time { return func() time.Time { return t } }

// gazetteer publishes the squares it is given, like the real one.
type gazetteer struct {
	*httptest.Server
	mutex sync.Mutex
	index squares.Index
	files map[string][]byte
	// asked are the paths that were asked for, in order
	asked  []string
	broken bool
}

func newGazetteer(t *testing.T) *gazetteer {
	g := &gazetteer{files: map[string][]byte{}, index: squares.Index{Version: 1, Squares: map[string]string{}}}
	g.Server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		g.mutex.Lock()
		defer g.mutex.Unlock()
		g.asked = append(g.asked, strings.TrimPrefix(r.URL.Path, "/"))
		if g.broken {
			http.Error(w, "busy", http.StatusServiceUnavailable)
			return
		}
		content, ok := g.files[strings.TrimPrefix(r.URL.Path, "/")]
		if strings.HasSuffix(r.URL.Path, "/index.json.gz") {
			content, _ = g.index.Encode()
			etag := fmt.Sprintf("%q", g.index.Updated)
			w.Header().Set("ETag", etag)
			if r.Header.Get("If-None-Match") == etag {
				w.WriteHeader(http.StatusNotModified)
				return
			}
		} else if !ok {
			http.NotFound(w, r)
			return
		}
		_, _ = w.Write(content)
	}))
	t.Cleanup(g.Close)
	return g
}

func (g *gazetteer) publish(t *testing.T, updated string, all ...squares.Poi) {
	t.Helper()
	g.mutex.Lock()
	defer g.mutex.Unlock()
	bySquare := map[squares.Square][]squares.Poi{}
	for _, poi := range all {
		square := squares.At(poi.Lat, poi.Lon)
		bySquare[square] = append(bySquare[square], poi)
	}
	g.index.Updated, g.index.Squares = updated, map[string]string{}
	for square, list := range bySquare {
		content, fingerprint, err := squares.Encode(square, updated, list)
		if err != nil {
			t.Fatal(err)
		}
		g.index.Squares[square.Name()] = fingerprint
		g.files[squares.Path(square.Name(), fingerprint)] = content
	}
}

func (g *gazetteer) takeAsked() []string {
	g.mutex.Lock()
	defer g.mutex.Unlock()
	asked := g.asked
	g.asked = nil
	return asked
}

func (g *gazetteer) setBroken(broken bool) {
	g.mutex.Lock()
	defer g.mutex.Unlock()
	g.broken = broken
}

var (
	louvre = squares.Poi{Id: "relation/1", Name: "Musée du Louvre", NameEn: "Louvre Museum", Lat: 48.8606, Lon: 2.3376,
		Tags: []string{"tourism=attraction", "tourism=museum"}, Fame: 3, Website: "https://louvre.fr"}
	smallMuseum = squares.Poi{Id: "node/2", Name: "Petit musée", Lat: 48.857, Lon: 2.352, Tags: []string{"tourism=museum"}}
	cafe        = squares.Poi{Id: "node/3", Name: "Café de Flore", Lat: 48.854, Lon: 2.3325, Tags: []string{"amenity=cafe"}}
	// In the square east of the one of central Paris
	disneyland = squares.Poi{Id: "way/4", Name: "Disneyland", Lat: 48.8722, Lon: 2.7758, Tags: []string{"tourism=theme_park"}, Fame: 3}
)

type fixture struct {
	app  core.App
	user *core.Record
}

func setUp(t *testing.T, setting map[string]any) fixture {
	t.Helper()
	app := testutil.NewApp(t)
	testutil.SetSetting(t, app, "places_explorer", setting)
	return fixture{app: app, user: testutil.CreateUser(t, app, "owner@example.com")}
}

func withGazetteer(t *testing.T, g *gazetteer) fixture {
	return setUp(t, map[string]any{"enabled": true, "source": "gazetteer", "gazetteerUrl": g.URL + "/"})
}

func (f fixture) trip(t *testing.T, ends time.Time, lat, lon string) *core.Record {
	t.Helper()
	return testutil.CreateTrip(t, f.app, f.user, map[string]any{
		"startDate":    ends.Add(-72 * time.Hour).Format("2006-01-02 15:04:05.000Z"),
		"endDate":      ends.Format("2006-01-02 15:04:05.000Z"),
		"destinations": []map[string]any{{"id": "one", "name": "Somewhere", "latitude": lat, "longitude": lon}},
	})
}

func (f fixture) run(t *testing.T, when time.Time) {
	t.Helper()
	if err := pois.Run(f.app, at(when)); err != nil {
		t.Fatal(err)
	}
}

func (f fixture) search(t *testing.T, when time.Time, search explore.Search) *pois.Result {
	t.Helper()
	search, err := search.Normalize()
	if err != nil {
		t.Fatal(err)
	}
	result, err := pois.Search(f.app, f.user.Id, search, when)
	if err != nil {
		t.Fatal(err)
	}
	return result
}

func ids(result *pois.Result) string {
	var all []string
	for _, place := range result.Places {
		all = append(all, place.Id)
	}
	return strings.Join(all, " ")
}

func paris(categories ...string) explore.Search {
	return explore.Search{Latitude: 48.8566, Longitude: 2.3522, Radius: 5000, Categories: categories}
}

func TestPlacesAreThereBeforeAnyoneExplores(t *testing.T) {
	g := newGazetteer(t)
	g.publish(t, "one", louvre, smallMuseum, cafe, disneyland)
	f := withGazetteer(t, g)
	f.trip(t, now.Add(240*time.Hour), "48.8566", "2.3522")
	f.run(t, now)

	asked := g.takeAsked()
	if len(asked) != 3 || asked[0] != squares.IndexPath || !strings.Contains(asked[1], "/48.5_2.0.") {
		t.Errorf("asked for %v, want the index, the square of the city, and the other one with places", asked)
	}

	result := f.search(t, now, paris("attractions", "food_drink"))
	if result.Preparing || result.Failing || result.Uncovered {
		t.Errorf("result = %+v, want it complete", result)
	}
	// Well-known ones first, although another is nearer
	if got := ids(result); got != "relation/1 node/2 node/3" {
		t.Errorf("found %s", got)
	}
	first := result.Places[0]
	if first.Kind != "museum" || first.Category != "attractions" || first.NameEn != "Louvre Museum" || first.Fame != 3 {
		t.Errorf("first = %+v", first)
	}

	wide := paris("attractions")
	wide.Radius = 40000
	if got := ids(f.search(t, now, wide)); !strings.Contains(got, "way/4") {
		t.Errorf("a wide search found %s, want the neighbouring square too", got)
	}
}

func TestDetailsAndOtherNames(t *testing.T) {
	g := newGazetteer(t)
	flore := cafe
	flore.Cuisine, flore.Vegetarian, flore.Wheelchair = []string{"french", "coffee_shop"}, "yes", "limited"
	tower := squares.Poi{Id: "way/5", Name: "Tour Eiffel", NameEn: "Eiffel Tower", Lat: 48.8584, Lon: 2.2945, Fee: "yes", Charge: "36 EUR",
		Tags: []string{"tourism=attraction"}, Names: map[string]string{"de": "Eiffelturm", "ja": "エッフェル塔"}}
	g.publish(t, "one", flore, tower, smallMuseum)
	f := withGazetteer(t, g)
	f.trip(t, now, "48.8566", "2.3522")
	f.run(t, now)

	found := map[string]explore.Details{}
	for _, place := range f.search(t, now, paris("attractions", "food_drink")).Places {
		found[place.Id] = place.Details
	}
	want := map[string]explore.Details{
		"node/3": {Cuisine: []string{"french", "coffee_shop"}, Vegetarian: "yes", Wheelchair: "limited"},
		"way/5":  {Fee: "yes", Charge: "36 EUR", Names: tower.Names},
		"node/2": {},
	}
	if !reflect.DeepEqual(found, want) {
		t.Errorf("details = %+v, want %+v", found, want)
	}
	for _, name := range []string{"eiffelturm", "エッフェル塔", "eiffel tower", "tour eiffel"} {
		named := paris("attractions")
		named.Name = name
		if got := ids(f.search(t, now, named)); got != "way/5" {
			t.Errorf("%s = %q", name, got)
		}
	}

	// An update of Surmai compares names in another way, and forgets none
	for _, statement := range []string{"UPDATE explorer_pois SET fold = name", "UPDATE explorer_meta SET value = 'before' WHERE key = 'kinds'"} {
		if _, err := f.app.DB().NewQuery(statement).Execute(); err != nil {
			t.Fatal(err)
		}
	}
	f.app.Store().Remove(pois.StoreKey)
	named := paris("attractions")
	named.Name = "eiffelturm"
	if got := ids(f.search(t, now, named)); got != "way/5" {
		t.Errorf("after an update = %q", got)
	}
}

func TestSearchCanBeNarrowed(t *testing.T) {
	g := newGazetteer(t)
	park := squares.Poi{Id: "relation/9", Name: "Parc national", Lat: 48.86, Lon: 2.35, Tags: []string{"boundary=national_park", "leisure=nature_reserve"}}
	garden := squares.Poi{Id: "way/8", Name: "Jardin", Lat: 48.86, Lon: 2.36, Tags: []string{"leisure=garden"}}
	g.publish(t, "one", louvre, smallMuseum, park, garden)
	f := withGazetteer(t, g)
	f.trip(t, now, "48.8566", "2.3522")
	f.run(t, now)

	narrow := paris("outdoors")
	narrow.Kinds = []string{"national_parks"}
	result := f.search(t, now, narrow)
	if ids(result) != "relation/9" || result.Places[0].Kind != "national_park" {
		t.Errorf("national parks = %+v", result.Places)
	}

	// By the English name, in any case
	named := paris("attractions")
	named.Name = "louvre museum"
	if got := ids(f.search(t, now, named)); got != "relation/1" {
		t.Errorf("found %q by the English name", got)
	}
	named.Name = "MUSÉE"
	if got := ids(f.search(t, now, named)); got != "relation/1 node/2" {
		t.Errorf("found %q in another case", got)
	}
}

func TestLibrariesAreFoundWhenAskedFor(t *testing.T) {
	g := newGazetteer(t)
	theatre := squares.Poi{Id: "way/20", Name: "Opéra", Lat: 48.857, Lon: 2.353, Tags: []string{"amenity=theatre", "tourism=attraction"}}
	library := squares.Poi{Id: "way/21", Name: "Bibliothèque", Lat: 48.858, Lon: 2.354, Tags: []string{"amenity=library"}}
	g.publish(t, "one", theatre, library)
	f := withGazetteer(t, g)
	f.trip(t, now, "48.8566", "2.3522")
	f.run(t, now)

	result := f.search(t, now, paris("attractions"))
	if ids(result) != "way/20" || result.Places[0].Kind != "theatre" {
		t.Errorf("places = %+v, want only the theatre", result.Places)
	}
	kind := paris("attractions")
	kind.Kinds = []string{"libraries"}
	if got := ids(f.search(t, now, kind)); got != "way/21" {
		t.Errorf("found %q among the libraries", got)
	}
	named := paris("attractions")
	named.Name = "biblio"
	if got := ids(f.search(t, now, named)); got != "way/21" {
		t.Errorf("found %q by name", got)
	}
}

// An update of Surmai can change the categories, and with them the bits.
func TestPlacesAreSortedAgainAfterAnUpdate(t *testing.T) {
	g := newGazetteer(t)
	g.publish(t, "one", louvre, cafe)
	f := withGazetteer(t, g)
	f.trip(t, now, "48.8566", "2.3522")
	f.run(t, now)
	g.takeAsked()

	for _, statement := range []string{
		"UPDATE explorer_pois SET kinds = 0, fold = 'before'",
		"UPDATE explorer_meta SET value = 'before' WHERE key = 'kinds'",
	} {
		result, err := f.app.DB().NewQuery(statement).Execute()
		if err != nil {
			t.Fatal(err)
		}
		if changed, _ := result.RowsAffected(); changed == 0 {
			t.Fatalf("%s changed nothing", statement)
		}
	}
	// As when it starts
	f.app.Store().Remove("surmai-pois")

	if got := ids(f.search(t, now, paris("attractions", "food_drink"))); got != "relation/1 node/3" {
		t.Errorf("found %q", got)
	}
	named := paris("food_drink")
	named.Name = "cafe de"
	if got := ids(f.search(t, now, named)); got != "node/3" {
		t.Errorf("found %q by name", got)
	}
	if asked := g.takeAsked(); len(asked) != 0 {
		t.Errorf("asked for %v, want nothing fetched again", asked)
	}
}

func TestExploringSomewhereNewFetchesItFirst(t *testing.T) {
	g := newGazetteer(t)
	g.publish(t, "one", louvre, squares.Poi{Id: "node/7", Name: "Duomo", Lat: 45.4641, Lon: 9.1919, Tags: []string{"tourism=attraction"}})
	f := withGazetteer(t, g)
	f.trip(t, now, "45.4642", "9.19")

	// Nobody planned to go to Paris
	result := f.search(t, now, paris("attractions"))
	if !result.Preparing || len(result.Places) != 0 {
		t.Errorf("result = %+v, want it to be preparing", result)
	}
	f.run(t, now)
	if asked := g.takeAsked(); len(asked) != 3 || !strings.Contains(asked[1], "/48.5_2.0.") {
		t.Errorf("asked for %v, want what a user waits for first", asked)
	}
	result = f.search(t, now, paris("attractions"))
	if result.Preparing || ids(result) != "relation/1" {
		t.Errorf("result = %+v, want the Louvre", result)
	}
}

func TestOnlyChangedSquaresAreFetchedAgain(t *testing.T) {
	g := newGazetteer(t)
	g.publish(t, "one", louvre, disneyland)
	f := withGazetteer(t, g)
	f.trip(t, now.Add(1000*time.Hour), "48.8566", "2.3522")
	f.run(t, now)
	g.takeAsked()

	// Within a day nobody asks, and after it only whether there is anything new
	f.run(t, now.Add(time.Hour))
	if asked := g.takeAsked(); len(asked) != 0 {
		t.Errorf("asked for %v within a day", asked)
	}
	f.run(t, now.Add(25*time.Hour))
	if asked := g.takeAsked(); len(asked) != 1 {
		t.Errorf("asked for %v, want only the index", asked)
	}

	closed := louvre
	closed.Hours = "closed"
	g.publish(t, "two", closed, disneyland)
	later := now.Add(50 * time.Hour)
	if got := f.search(t, later, paris("attractions")); got.Preparing || got.Places[0].OpeningHours != "" {
		t.Errorf("result = %+v, want what is there until the new content has arrived", got)
	}
	f.run(t, later)
	if asked := g.takeAsked(); len(asked) != 2 || !strings.Contains(asked[1], "/48.5_2.0.") {
		t.Errorf("asked for %v, want the index and the square that changed", asked)
	}
	if got := f.search(t, later, paris("attractions")); got.Places[0].OpeningHours != "closed" {
		t.Errorf("result = %+v, want the new content", got)
	}

	// A square with nothing left in it is not in the index any more
	g.publish(t, "three", disneyland)
	f.run(t, now.Add(100*time.Hour))
	if got := f.search(t, now.Add(100*time.Hour), paris("attractions")); got.Preparing || len(got.Places) != 0 {
		t.Errorf("result = %+v, want nothing left", got)
	}
}

func TestSourceThatDoesNotAnswer(t *testing.T) {
	g := newGazetteer(t)
	g.publish(t, "one", louvre)
	g.setBroken(true)
	f := withGazetteer(t, g)
	f.trip(t, now, "48.8566", "2.3522")
	store, err := pois.For(f.app)
	if err != nil {
		t.Fatal(err)
	}

	for range 2 {
		f.search(t, now, paris("attractions"))
		if err := pois.Run(f.app, at(now)); err == nil {
			t.Fatal("a run without an answer reported no error")
		}
		// It is left alone for a while
		g.takeAsked()
		f.run(t, now)
		if asked := g.takeAsked(); len(asked) != 0 {
			t.Errorf("asked for %v right after a failure", asked)
		}
		store.Later()
	}
	if got := f.search(t, now, paris("attractions")); !got.Preparing || !got.Failing {
		t.Errorf("result = %+v, want it to say that the source fails", got)
	}
	if status, _ := pois.GetStatus(f.app); !strings.Contains(status.Error, "503") {
		t.Errorf("status = %+v, want the reason", status)
	}

	g.setBroken(false)
	f.run(t, now)
	if got := f.search(t, now, paris("attractions")); got.Preparing || got.Failing || len(got.Places) != 1 {
		t.Errorf("result = %+v, want it to have recovered", got)
	}

	// With places there, an outage goes unnoticed
	g.setBroken(true)
	f.run(t, now.Add(48*time.Hour))
	if got := f.search(t, now.Add(48*time.Hour), paris("attractions")); got.Preparing || len(got.Places) != 1 {
		t.Errorf("result = %+v, want the places from before", got)
	}
}

func TestRefresh(t *testing.T) {
	g := newGazetteer(t)
	hotel := squares.Poi{Id: "way/9", Name: "Hôtel Regina", Lat: 48.864, Lon: 2.3323, Tags: []string{"tourism=hotel"}}
	g.publish(t, "one", louvre, hotel)
	f := withGazetteer(t, g)
	f.trip(t, now.Add(240*time.Hour), "48.8566", "2.3522")
	f.run(t, now)

	// As when a Surmai that knew no hotels had fetched the same files
	for _, statement := range []string{
		"DELETE FROM explorer_pois_area WHERE id IN (SELECT id FROM explorer_pois WHERE osm = 'way/9')",
		"DELETE FROM explorer_pois WHERE osm = 'way/9'",
	} {
		if _, err := f.app.DB().NewQuery(statement).Execute(); err != nil {
			t.Fatal(err)
		}
	}
	f.run(t, now.Add(25*time.Hour))
	status, _ := pois.GetStatus(f.app)
	if status.Places != 1 || status.Waiting != 0 || status.Checked != "2026-06-02T13:00:00Z" || status.Fetched != "2026-06-01T12:00:00Z" {
		t.Errorf("status = %+v, want it checked a day later with nothing new", status)
	}

	later := now.Add(26 * time.Hour)
	if err := pois.Refresh(f.app, later); err != nil {
		t.Fatal(err)
	}
	if status, _ := pois.GetStatus(f.app); status.Waiting != 11 || status.Places != 1 {
		t.Errorf("status = %+v, want all squares on their way and the places still there", status)
	}
	if got := f.search(t, later, paris("attractions")); got.Preparing || len(got.Places) != 1 {
		t.Errorf("result = %+v, want the places in use meanwhile", got)
	}
	f.run(t, later)
	status, _ = pois.GetStatus(f.app)
	if status.Places != 2 || status.Waiting != 0 || status.Checked != "2026-06-02T14:00:00Z" || status.Fetched != "2026-06-02T14:00:00Z" {
		t.Errorf("status = %+v, want everything fetched again", status)
	}

	// A Gazetteer that is down is reported, and costs no places
	g.setBroken(true)
	if err := pois.Refresh(f.app, later); err != nil {
		t.Fatal(err)
	}
	if err := pois.Run(f.app, at(later)); err == nil {
		t.Error("a run without an answer reported no error")
	}
	if status, _ := pois.GetStatus(f.app); status.Places != 2 || !strings.Contains(status.Error, "503") || status.Checked != "2026-06-02T14:00:00Z" {
		t.Errorf("status = %+v, want the reason and the places from before", status)
	}
}

func TestStatusTellsThatTheIndexCannotBeRead(t *testing.T) {
	g := newGazetteer(t)
	g.publish(t, "one", louvre)
	f := withGazetteer(t, g)
	f.trip(t, now.Add(240*time.Hour), "48.8566", "2.3522")
	f.run(t, now)

	// Nothing has to be fetched, so only the index is asked for
	g.setBroken(true)
	f.run(t, now.Add(25*time.Hour))
	if status, _ := pois.GetStatus(f.app); !strings.Contains(status.Error, "503") || status.Checked != "2026-06-01T12:00:00Z" {
		t.Errorf("status = %+v, want the reason and the last time it answered", status)
	}
	g.setBroken(false)
	f.run(t, now.Add(27*time.Hour))
	if status, _ := pois.GetStatus(f.app); status.Error != "" || status.Checked != "2026-06-02T15:00:00Z" {
		t.Errorf("status = %+v, want it to have recovered", status)
	}
}

func TestDamagedAndMissingFiles(t *testing.T) {
	g := newGazetteer(t)
	g.publish(t, "one", louvre)
	path := squares.Path("48.5_2.0", g.index.Squares["48.5_2.0"])
	good := g.files[path]
	changed := louvre
	changed.Name = "Something else"
	g.files[path], _, _ = squares.Encode(squares.At(louvre.Lat, louvre.Lon), "one", []squares.Poi{changed})

	f := withGazetteer(t, g)
	f.trip(t, now, "48.8566", "2.3522")
	if err := pois.Run(f.app, at(now)); err == nil || !strings.Contains(err.Error(), "fingerprint") {
		t.Errorf("err = %v, want the damage noticed", err)
	}
	store, _ := pois.For(f.app)
	store.Later()

	// The file of an old index may be gone. The index is read again then.
	delete(g.files, path)
	soon := now.Add(time.Minute)
	if err := pois.Run(f.app, at(soon)); err == nil {
		t.Error("a missing file was not noticed")
	}
	store.Later()
	g.files[path] = good
	g.takeAsked()
	f.run(t, soon.Add(time.Hour))
	if asked := g.takeAsked(); len(asked) != 2 || asked[0] != squares.IndexPath {
		t.Errorf("asked for %v, want the index again", asked)
	}
	if got := f.search(t, soon.Add(time.Hour), paris("attractions")); ids(got) != "relation/1" {
		t.Errorf("result = %+v", got)
	}
}

func TestAreaThatIsNotCovered(t *testing.T) {
	g := newGazetteer(t)
	g.publish(t, "one", louvre)
	g.index.Covered = []string{"48.5_2.0", "49.0_2.0"}
	g.index.Partial = []string{"48.5_2.5"}
	f := withGazetteer(t, g)

	rome := explore.Search{Latitude: 41.9, Longitude: 12.5, Categories: []string{"attractions"}}
	f.search(t, now, rome)
	f.search(t, now, paris("attractions"))
	f.run(t, now)
	if got := f.search(t, now, rome); !got.Uncovered || got.Preparing {
		t.Errorf("Rome = %+v, want it not covered", got)
	}
	if got := f.search(t, now, paris("attractions")); got.Uncovered || ids(got) != "relation/1" {
		t.Errorf("Paris = %+v, want it covered", got)
	}

	// The Gazetteer has more of the world now
	g.index.Covered = append([]string{"41.5_12.5"}, g.index.Covered...)
	g.publish(t, "two", louvre, squares.Poi{Id: "way/5", Name: "Colosseo", Lat: 41.8902, Lon: 12.5, Tags: []string{"tourism=attraction"}})
	g.index.Covered = []string{"41.5_12.0", "41.5_12.5", "48.5_2.0"}
	next := now.Add(25 * time.Hour)
	f.run(t, next)
	f.search(t, next, rome)
	f.run(t, next)
	if got := f.search(t, next, rome); got.Uncovered || ids(got) != "way/5" {
		t.Errorf("Rome = %+v, want it covered now", got)
	}
}

func TestSavingTheSettingsAsksForNewsAtOnce(t *testing.T) {
	g := newGazetteer(t)
	g.publish(t, "one", louvre)
	g.index.Covered = []string{"48.5_2.0"}
	f := withGazetteer(t, g)
	f.trip(t, now.Add(1000*time.Hour), "41.9", "12.5")
	rome := explore.Search{Latitude: 41.9, Longitude: 12.5, Categories: []string{"attractions"}}
	f.run(t, now)
	if got := f.search(t, now, rome); !got.Uncovered {
		t.Fatalf("Rome = %+v, want it not covered", got)
	}

	// The Gazetteer has the whole world a few minutes later
	g.index.Areas, g.index.Covered = []string{"planet"}, nil
	g.publish(t, "two", louvre, squares.Poi{Id: "way/5", Name: "Colosseo", Lat: 41.8902, Lon: 12.5, Tags: []string{"tourism=attraction"}})
	soon := now.Add(10 * time.Minute)
	f.run(t, soon)
	if got := f.search(t, soon, rome); !got.Uncovered {
		t.Fatalf("Rome = %+v, want it to stay as it is within the day", got)
	}
	testutil.SetSetting(t, f.app, "places_explorer", map[string]any{"enabled": true, "source": "gazetteer", "gazetteerUrl": g.URL})
	f.run(t, soon)
	if got := f.search(t, soon, rome); got.Uncovered || ids(got) != "way/5" {
		t.Errorf("Rome = %+v, want it there after the settings were saved", got)
	}
}

func TestOnlyCurrentAndUpcomingTripsCount(t *testing.T) {
	g := newGazetteer(t)
	g.publish(t, "one", louvre)
	f := withGazetteer(t, g)
	f.trip(t, now.Add(-240*time.Hour), "48.8566", "2.3522")
	f.run(t, now)
	if status, _ := pois.GetStatus(f.app); status.Squares != 0 {
		t.Errorf("status = %+v, want nothing for a trip that is over", status)
	}

	trip := f.trip(t, now.Add(24*time.Hour), "48.8566", "2.3522")
	f.run(t, now)
	status, _ := pois.GetStatus(f.app)
	if status.Squares != 11 || status.Places != 1 || status.Waiting != 0 || status.Updated != "one" {
		t.Errorf("status = %+v, want the 11 squares within 50 km", status)
	}

	// Without the trip they go once nobody has used them for a month
	if err := f.app.Delete(trip); err != nil {
		t.Fatal(err)
	}
	f.run(t, now.Add(20*24*time.Hour))
	if status, _ := pois.GetStatus(f.app); status.Squares != 11 {
		t.Errorf("status = %+v, want them kept for a while", status)
	}
	f.run(t, now.Add(32*24*time.Hour))
	if status, _ := pois.GetStatus(f.app); status.Squares != 0 || status.Places != 0 {
		t.Errorf("status = %+v, want them gone", status)
	}
}

func TestRadiusIsConfigurable(t *testing.T) {
	g := newGazetteer(t)
	g.publish(t, "one", louvre)
	f := setUp(t, map[string]any{"enabled": true, "source": "gazetteer", "gazetteerUrl": g.URL, "radiusKm": 10})
	f.trip(t, now, "48.8566", "2.3522")
	f.run(t, now)
	if status, _ := pois.GetStatus(f.app); status.Squares != 1 {
		t.Errorf("status = %+v, want one square within 10 km", status)
	}
}

func TestOffMeansNothingIsFetched(t *testing.T) {
	g := newGazetteer(t)
	g.publish(t, "one", louvre)
	f := setUp(t, map[string]any{"enabled": false, "source": "gazetteer", "gazetteerUrl": g.URL})
	f.trip(t, now, "48.8566", "2.3522")
	f.run(t, now)
	if asked := g.takeAsked(); len(asked) != 0 {
		t.Errorf("asked for %v while the explorer is off", asked)
	}
}

func TestAcrossThe180thMeridian(t *testing.T) {
	g := newGazetteer(t)
	g.publish(t, "one",
		squares.Poi{Id: "node/1", Name: "West", Lat: -16.8, Lon: 179.98, Tags: []string{"natural=beach"}},
		squares.Poi{Id: "node/2", Name: "East", Lat: -16.8, Lon: -179.98, Tags: []string{"natural=beach"}})
	f := withGazetteer(t, g)
	search := explore.Search{Latitude: -16.8, Longitude: 179.99, Radius: 5000, Categories: []string{"outdoors"}}
	f.search(t, now, search)
	f.run(t, now)
	if got := ids(f.search(t, now, search)); got != "node/1 node/2" {
		t.Errorf("found %q, want both sides", got)
	}
}

func TestOverpassStillWorks(t *testing.T) {
	defer pois.NoGap()()
	var mutex sync.Mutex
	var queries []string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = r.ParseForm()
		mutex.Lock()
		queries = append(queries, r.PostForm.Get("data"))
		mutex.Unlock()
		if !strings.HasPrefix(r.UserAgent(), "Surmai") {
			w.WriteHeader(http.StatusNotAcceptable)
			return
		}
		_, _ = w.Write([]byte(`{"elements":[
			{"type":"relation","id":1,"center":{"lat":48.8606,"lon":2.3376},"tags":{"name":"Louvre","tourism":"museum"}},
			{"type":"node","id":2,"lat":51.5,"lon":0,"tags":{"name":"In London","tourism":"museum"}},
			{"type":"node","id":3,"lat":48.86,"lon":2.34,"tags":{"name":"A shop","shop":"bakery"}}]}`))
	}))
	defer server.Close()

	// As saved before there was a choice of sources
	f := setUp(t, map[string]any{"enabled": true, "overpassUrl": server.URL})
	f.search(t, now, paris("attractions"))
	f.run(t, now)
	if got := ids(f.search(t, now, paris("attractions"))); got != "relation/1" {
		t.Errorf("found %q, want the one place in the square", got)
	}
	if len(queries) != 1 || !strings.Contains(queries[0], "[bbox:48.5,2.0,49.0,2.5]") ||
		!strings.Contains(queries[0], `nwr["name"]["tourism"~"^(apartment|aquarium|attraction|gallery|guest_house|hostel|hotel|motel|museum|theme_park|viewpoint|zoo)$"]`) {
		t.Errorf("queries = %v", queries)
	}

	// It cannot tell what changed, so it is asked again after a month
	f.trip(t, now.Add(60*24*time.Hour), "48.75", "2.25")
	f.run(t, now.Add(10*24*time.Hour))
	queries = nil
	f.run(t, now.Add(29*24*time.Hour))
	if slices.ContainsFunc(queries, func(q string) bool { return strings.Contains(q, "[bbox:48.5,2.0,") }) {
		t.Error("asked again within a month")
	}
	f.run(t, now.Add(31*24*time.Hour))
	if !slices.ContainsFunc(queries, func(q string) bool { return strings.Contains(q, "[bbox:48.5,2.0,") }) {
		t.Error("did not ask again after a month")
	}

	// Unless an update of Surmai asks for something else
	if _, err := f.app.DB().NewQuery("UPDATE explorer_squares SET version = 'overpass-before'").Execute(); err != nil {
		t.Fatal(err)
	}
	queries = nil
	f.run(t, now.Add(33*24*time.Hour))
	if !slices.ContainsFunc(queries, func(q string) bool { return strings.Contains(q, "[bbox:48.5,2.0,") }) {
		t.Error("did not ask again after an update")
	}
}
