package routes_test

import (
	"backend/pois"
	"backend/testutil"
	"encoding/json"
	"fmt"
	"gazetteer/squares"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tests"
)

// fakeGazetteer publishes a few places in Paris.
func fakeGazetteer(t testing.TB) *httptest.Server {
	paris := squares.At(48.8566, 2.3522)
	content, fingerprint, err := squares.Encode(paris, "2026-12-20T00:00:00Z", []squares.Poi{
		{Id: "node/42", Name: "Louvre", Lat: 48.8606, Lon: 2.3376, Tags: []string{"tourism=museum"}, Fame: 3},
		{Id: "way/7", Name: "Jardin des Tuileries", Lat: 48.8635, Lon: 2.3275, Tags: []string{"leisure=garden"}},
		{Id: "way/9", Name: "Hôtel Regina Louvre", Lat: 48.8640, Lon: 2.3323, Tags: []string{"tourism=hotel"}, Address: "2 Place des Pyramides, Paris"},
		{Id: "node/8", Name: "Café de Flore", Lat: 48.854, Lon: 2.3325, Tags: []string{"amenity=cafe"}},
	})
	if err != nil {
		t.Fatal(err)
	}
	index, err := (&squares.Index{Version: squares.Version, Updated: "2026-12-20T00:00:00Z", Areas: []string{"planet"},
		Squares: map[string]string{paris.Name(): fingerprint}}).Encode()
	if err != nil {
		t.Fatal(err)
	}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/" + squares.IndexPath:
			_, _ = w.Write(index)
		case "/" + squares.Path(paris.Name(), fingerprint):
			_, _ = w.Write(content)
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(server.Close)
	return server
}

type exploreFixture struct {
	app       *tests.TestApp
	client    *testutil.Client
	owner     *core.Record
	trip      *core.Record
	gazetteer *httptest.Server
}

func newExploreFixture(t *testing.T) exploreFixture {
	app := testutil.NewApp(t)
	owner := testutil.CreateUser(t, app, "owner@example.com")
	server := fakeGazetteer(t)
	writeSetting(t, app, "places_explorer", map[string]any{"enabled": true, "source": "gazetteer", "gazetteerUrl": server.URL})
	trip := testutil.CreateTrip(t, app, owner, map[string]any{
		"endDate": time.Now().Add(240 * time.Hour).UTC().Format("2006-01-02 15:04:05.000Z"),
		"destinations": []map[string]any{
			{"id": "paris", "name": "Paris", "latitude": "48.8566", "longitude": "2.3522"},
			{"id": "nowhere", "name": "Nowhere"},
		},
	})
	return exploreFixture{app: app, client: testutil.NewClient(t, app), owner: owner, trip: trip, gazetteer: server}
}

func (f exploreFixture) explore(body string, as *core.Record) *httptest.ResponseRecorder {
	return f.client.Request(http.MethodPost, "/api/surmai/trip/"+f.trip.Id+"/explore-places", body, as)
}

type exploreAnswer struct {
	Preparing bool
	Places    []struct {
		Id, Name, Category, Kind string
		Latitude                 float64
	}
}

func (f exploreFixture) places(t *testing.T, body string) exploreAnswer {
	t.Helper()
	recorder := f.explore(body, f.owner)
	if recorder.Code != http.StatusOK {
		t.Fatalf("status = %d: %s", recorder.Code, testutil.Body(t, recorder))
	}
	var answer exploreAnswer
	if err := json.Unmarshal(recorder.Body.Bytes(), &answer); err != nil {
		t.Fatal(err)
	}
	return answer
}

func TestExplorePlacesAroundADestination(t *testing.T) {
	f := newExploreFixture(t)
	body := `{"destinationId":"paris","radius":3000,"categories":["attractions","outdoors"]}`

	// Asking for places that are not there yet is no error
	if got := f.places(t, body); !got.Preparing || len(got.Places) != 0 {
		t.Errorf("answer = %+v, want it to be preparing", got)
	}
	if err := pois.Run(f.app, time.Now); err != nil {
		t.Fatal(err)
	}
	got := f.places(t, body)
	if got.Preparing || len(got.Places) != 2 || got.Places[0].Name != "Louvre" || got.Places[1].Category != "outdoors" {
		t.Errorf("answer = %+v", got)
	}

	narrowed := f.places(t, `{"latitude":48.8566,"longitude":2.3522,"radius":3000,"categories":["food_drink"],"kinds":["cafes"],"name":"flore"}`)
	if len(narrowed.Places) != 1 || narrowed.Places[0].Kind != "cafe" {
		t.Errorf("answer = %+v, want the one café", narrowed)
	}
}

func TestExplorePlacesLeavesOutHiddenCategories(t *testing.T) {
	f := newExploreFixture(t)
	writeSetting(t, f.app, "places_explorer", map[string]any{
		"enabled": true, "source": "gazetteer", "gazetteerUrl": f.gazetteer.URL, "hiddenCategories": []string{"food_drink"},
	})
	if err := pois.Run(f.app, time.Now); err != nil {
		t.Fatal(err)
	}
	if got := f.places(t, `{"destinationId":"paris","radius":3000,"categories":["attractions","food_drink"]}`); len(got.Places) != 1 {
		t.Errorf("answer = %+v, want no food and drink", got)
	}
	if got := f.places(t, `{"destinationId":"paris","radius":3000,"categories":["food_drink"]}`); len(got.Places) != 0 {
		t.Errorf("answer = %+v, want nothing", got)
	}
}

func TestExplorePlacesRejectsInvalidSearches(t *testing.T) {
	f := newExploreFixture(t)

	cases := map[string]string{
		"no location":             `{"categories":["culture"]}`,
		"unknown category":        `{"destinationId":"paris","categories":["nightlife"]}`,
		"kind of another":         `{"destinationId":"paris","categories":["outdoors"],"kinds":["museums"]}`,
		"no categories":           `{"destinationId":"paris","categories":[]}`,
		"radius too large":        `{"destinationId":"paris","radius":60000,"categories":["culture"]}`,
		"injection in the name":   `{"destinationId":"paris","categories":["culture"],"name":"x\"];way(1,1,2,2);out;"}`,
		"another trip's place":    `{"destinationId":"rome","categories":["culture"]}`,
		"destination without gps": `{"destinationId":"nowhere","categories":["culture"]}`,
		"bad coordinates":         `{"latitude":123,"longitude":0,"categories":["culture"]}`,
	}
	for name, body := range cases {
		t.Run(name, func(t *testing.T) {
			if recorder := f.explore(body, f.owner); recorder.Code != http.StatusBadRequest {
				t.Errorf("status = %d, want 400: %s", recorder.Code, testutil.Body(t, recorder))
			}
		})
	}
}

func TestExplorePlacesRequiresTripAccess(t *testing.T) {
	f := newExploreFixture(t)
	stranger := testutil.CreateUser(t, f.app, "stranger@example.com")
	body := `{"destinationId":"paris","categories":["culture"]}`

	if recorder := f.explore(body, nil); recorder.Code < 400 || recorder.Code >= 500 {
		t.Errorf("anonymous status = %d, want a 4xx", recorder.Code)
	}
	if recorder := f.explore(body, stranger); recorder.Code < 400 || recorder.Code >= 500 {
		t.Errorf("stranger status = %d, want a 4xx", recorder.Code)
	}
}

func TestExplorePlacesWhenDisabled(t *testing.T) {
	f := newExploreFixture(t)
	writeSetting(t, f.app, "places_explorer", map[string]any{"enabled": false, "source": "gazetteer", "gazetteerUrl": f.gazetteer.URL})

	recorder := f.explore(`{"destinationId":"paris","categories":["culture"]}`, f.owner)
	if recorder.Code != http.StatusServiceUnavailable {
		t.Errorf("status = %d, want 503", recorder.Code)
	}
}

func TestExplorePlacesIsOffByDefault(t *testing.T) {
	app := testutil.NewApp(t)
	owner := testutil.CreateUser(t, app, "owner@example.com")
	trip := testutil.CreateTrip(t, app, owner, nil)

	recorder := testutil.NewClient(t, app).Request(http.MethodPost,
		"/api/surmai/trip/"+trip.Id+"/explore-places", `{"latitude":1,"longitude":1,"categories":["culture"]}`, owner)
	if recorder.Code != http.StatusServiceUnavailable {
		t.Errorf("status = %d, want 503 until an administrator enables the explorer", recorder.Code)
	}
}

func TestSiteSettingsSayWhetherTheExplorerIsEnabled(t *testing.T) {
	app := testutil.NewApp(t)
	client := testutil.NewClient(t, app)

	body := testutil.Body(t, client.Request(http.MethodGet, "/site-settings.json", "", nil))
	if !strings.Contains(body, `"placesExplorerEnabled":false`) {
		t.Errorf("site settings do not say the explorer is off: %s", body)
	}

	writeSetting(t, app, "places_explorer", map[string]any{"enabled": true, "overpassUrl": "https://overpass.example.org/api/interpreter"})
	body = testutil.Body(t, client.Request(http.MethodGet, "/site-settings.json", "", nil))
	if !strings.Contains(body, `"placesExplorerEnabled":true`) {
		t.Errorf("site settings do not say the explorer is on: %s", body)
	}
	if strings.Contains(body, "overpass.example.org") {
		t.Errorf("site settings expose the Overpass endpoint: %s", body)
	}
}

func TestExplorerSettingsAreForAdministratorsOnly(t *testing.T) {
	assertSettingIsForAdministratorsOnly(t, "places_explorer")
}

func TestExplorerStatusIsForAdministratorsOnly(t *testing.T) {
	f := newExploreFixture(t)
	const url = "/api/surmai/settings/places-explorer"
	if code := f.client.Request(http.MethodGet, url, "", f.owner).Code; code < 400 {
		t.Errorf("a user got %d", code)
	}
	if err := pois.Run(f.app, time.Now); err != nil {
		t.Fatal(err)
	}
	body := testutil.Body(t, f.client.Request(http.MethodGet, url, "", testutil.Superuser(t, f.app)))
	if !strings.Contains(body, `"squares":11`) || !strings.Contains(body, `"places":4`) || !strings.Contains(body, `"areas":["planet"]`) {
		t.Errorf("status = %s", body)
	}
}

func TestRefreshPlacesExplorer(t *testing.T) {
	f := newExploreFixture(t)
	if err := pois.Run(f.app, time.Now); err != nil {
		t.Fatal(err)
	}
	const url = "/api/surmai/settings/places-explorer/refresh"
	for name, as := range map[string]*core.Record{"anonymous": nil, "a user": f.owner} {
		if code := f.client.Request(http.MethodPost, url, "", as).Code; code < 400 || code >= 500 {
			t.Errorf("%s got %d, want a 4xx", name, code)
		}
	}
	admin := testutil.Superuser(t, f.app)
	recorder := f.client.Request(http.MethodPost, url, "", admin)
	if body := testutil.Body(t, recorder); recorder.Code != http.StatusOK || !strings.Contains(body, `"waiting":11`) || !strings.Contains(body, `"places":4`) {
		t.Errorf("answer = %d %s, want all squares on their way", recorder.Code, body)
	}

	for name, setting := range map[string]map[string]any{
		"Overpass": {"enabled": true, "source": "overpass", "overpassUrl": "https://overpass.example.org/api"},
		"off":      {"enabled": false, "source": "gazetteer", "gazetteerUrl": f.gazetteer.URL},
	} {
		writeSetting(t, f.app, "places_explorer", setting)
		if code := f.client.Request(http.MethodPost, url, "", admin).Code; code != http.StatusBadRequest {
			t.Errorf("%s: status = %d, want 400", name, code)
		}
	}
}

func TestExplorePlacesLimitsNewAreas(t *testing.T) {
	f := newExploreFixture(t)
	last := 0
	for i := 0; i < pois.SquaresPerHour+5 && last != http.StatusTooManyRequests; i++ {
		last = f.explore(fmt.Sprintf(`{"latitude":%.2f,"longitude":%.2f,"categories":["culture"]}`,
			float64(i%100)*0.5+0.25, float64(i/100)*0.5+10.25), f.owner).Code
	}
	if last != http.StatusTooManyRequests {
		t.Errorf("the last new area = %d, want 429", last)
	}
	// What is there or on its way costs nothing more
	if code := f.explore(`{"latitude":0.25,"longitude":10.25,"categories":["culture"]}`, f.owner).Code; code != http.StatusOK {
		t.Errorf("an area from before = %d, want 200", code)
	}
}

func TestSearchPlacesByName(t *testing.T) {
	f := newExploreFixture(t)
	if err := pois.Run(f.app, time.Now); err != nil {
		t.Fatal(err)
	}
	url := "/api/surmai/trip/" + f.trip.Id + "/search-places"
	body := `{"text":"hotel reg","destinationId":"paris","stays":true}`

	recorder := f.client.Request(http.MethodPost, url, body, f.owner)
	want := `{"places":[{"id":"way/9","name":"Hôtel Regina Louvre","kind":"hotel","latitude":48.864,"longitude":2.3323,` +
		`"address":"2 Place des Pyramides, Paris","destinationId":"paris"}],"preparing":false}`
	if got := strings.TrimSpace(testutil.Body(t, recorder)); recorder.Code != http.StatusOK || got != want {
		t.Errorf("answer = %d %s, want %s", recorder.Code, got, want)
	}
	if got := strings.TrimSpace(testutil.Body(t, f.client.Request(http.MethodPost, url, `{"text":""}`, f.owner))); got != `{"places":[],"preparing":false}` {
		t.Errorf("answer to nothing = %s", got)
	}
	// The same hotel is no station
	if got := strings.TrimSpace(testutil.Body(t, f.client.Request(http.MethodPost, url, `{"text":"hotel reg","stations":true}`, f.owner))); got != `{"places":[],"preparing":false}` {
		t.Errorf("stations = %s, want none", got)
	}
	if code := f.client.Request(http.MethodPost, url, `{"text":5}`, f.owner).Code; code != http.StatusBadRequest {
		t.Errorf("status = %d, want 400", code)
	}
	for name, as := range map[string]*core.Record{"anonymous": nil, "a stranger": testutil.CreateUser(t, f.app, "stranger@example.com")} {
		if code := f.client.Request(http.MethodPost, url, body, as).Code; code < 400 || code >= 500 {
			t.Errorf("%s got %d, want a 4xx", name, code)
		}
	}

	writeSetting(t, f.app, "places_explorer", map[string]any{"enabled": false, "source": "gazetteer", "gazetteerUrl": f.gazetteer.URL})
	if code := f.client.Request(http.MethodPost, url, body, f.owner).Code; code != http.StatusServiceUnavailable {
		t.Errorf("status = %d, want 503", code)
	}
}
