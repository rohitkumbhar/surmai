package routes_test

import (
	"backend/routes"
	"backend/testutil"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tests"
)

// fakeOverpass records the queries it is sent and answers with a fixed response.
// Like overpass-api.de, it refuses generic client names such as Go's default
// with 406 Not Acceptable.
type fakeOverpass struct {
	*httptest.Server
	mu         sync.Mutex
	queries    []string
	userAgents []string
}

func newFakeOverpass(t testing.TB, status int, body string) *fakeOverpass {
	fake := &fakeOverpass{}
	fake.Server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = r.ParseForm()
		fake.mu.Lock()
		fake.queries = append(fake.queries, r.PostForm.Get("data"))
		fake.userAgents = append(fake.userAgents, r.UserAgent())
		fake.mu.Unlock()
		if agent := r.UserAgent(); agent == "" || strings.HasPrefix(agent, "Go-http-client") {
			w.WriteHeader(http.StatusNotAcceptable)
			return
		}
		w.WriteHeader(status)
		_, _ = w.Write([]byte(body))
	}))
	t.Cleanup(fake.Close)
	return fake
}

func (f *fakeOverpass) Queries() []string {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([]string{}, f.queries...)
}

const overpassPlaces = `{"elements":[
  {"type":"node","id":42,"lat":48.8606,"lon":2.3376,"tags":{"name":"Louvre","tourism":"museum"}},
  {"type":"way","id":7,"center":{"lat":48.8635,"lon":2.3275},"tags":{"name":"Jardin des Tuileries","leisure":"garden"}}
]}`

type exploreFixture struct {
	app      *tests.TestApp
	client   *testutil.Client
	owner    *core.Record
	trip     *core.Record
	overpass *fakeOverpass
}

func newExploreFixture(t *testing.T, status int, body string) exploreFixture {
	app := testutil.NewApp(t)
	owner := testutil.CreateUser(t, app, "owner@example.com")
	trip := testutil.CreateTrip(t, app, owner, map[string]any{
		"destinations": []map[string]any{
			{"id": "paris", "name": "Paris", "latitude": "48.8566", "longitude": "2.3522"},
			{"id": "nowhere", "name": "Nowhere"},
		},
	})
	overpass := newFakeOverpass(t, status, body)
	writeSetting(t, app, "places_explorer", map[string]any{"enabled": true, "overpassUrl": overpass.URL})
	return exploreFixture{app: app, client: testutil.NewClient(t, app), owner: owner, trip: trip, overpass: overpass}
}

func (f exploreFixture) explore(body string, as *core.Record) *httptest.ResponseRecorder {
	return f.client.Request(http.MethodPost, "/api/surmai/trip/"+f.trip.Id+"/explore-places", body, as)
}

func TestExplorePlacesAroundADestination(t *testing.T) {
	f := newExploreFixture(t, http.StatusOK, overpassPlaces)

	// a raw query in the request is ignored: the server builds its own
	body := `{"destinationId":"paris","radius":2000,"categories":["attractions","outdoors"],
	          "query":"[out:json];node(1,1,2,2);out;"}`
	recorder := f.explore(body, f.owner)
	if recorder.Code != http.StatusOK {
		t.Fatalf("status = %d: %s", recorder.Code, testutil.Body(t, recorder))
	}

	var response struct {
		Places []struct {
			Id, Name, Category string
			Latitude           float64
		}
	}
	if err := json.Unmarshal(recorder.Body.Bytes(), &response); err != nil {
		t.Fatal(err)
	}
	if len(response.Places) != 2 || response.Places[0].Name != "Louvre" || response.Places[1].Category != "outdoors" {
		t.Errorf("places = %+v", response.Places)
	}

	queries := f.overpass.Queries()
	if len(queries) != 1 {
		t.Fatalf("overpass was called %d times, want 1", len(queries))
	}
	if agent := f.overpass.userAgents[0]; !strings.HasPrefix(agent, "Surmai") {
		t.Errorf("overpass was sent User-Agent %q, want Surmai's own", agent)
	}
	query := queries[0]
	if !strings.Contains(query, "(around:2000,48.8566,2.3522)") || !strings.Contains(query, "[timeout:25]") {
		t.Errorf("query was not built from the destination with limits: %s", query)
	}
	if strings.Contains(query, "node(1,1,2,2)") {
		t.Errorf("the request's raw query reached overpass: %s", query)
	}

	// the same search again comes from the cache
	f.explore(`{"destinationId":"paris","radius":2000,"categories":["outdoors","attractions"]}`, f.owner)
	if got := len(f.overpass.Queries()); got != 1 {
		t.Errorf("overpass was called %d times, want 1 (the repeat should be cached)", got)
	}
}

func TestExplorePlacesAroundCoordinates(t *testing.T) {
	f := newExploreFixture(t, http.StatusOK, overpassPlaces)

	recorder := f.explore(`{"latitude":35.6812,"longitude":139.7671,"categories":["food_drink"],"name":"Ramen"}`, f.owner)
	if recorder.Code != http.StatusOK {
		t.Fatalf("status = %d: %s", recorder.Code, testutil.Body(t, recorder))
	}
	query := f.overpass.Queries()[0]
	if !strings.Contains(query, `["name"~"Ramen",i]`) || !strings.Contains(query, "(around:1500,35.6812,139.7671)") {
		t.Errorf("query = %s", query)
	}
	// nothing outside the searched categories
	if got := testutil.Body(t, recorder); got != `{"places":[]}` && !strings.Contains(got, `"places":[]`) {
		t.Errorf("body = %s, want no places (the fake answers with attractions and parks only)", got)
	}
}

func TestExplorePlacesRejectsInvalidSearches(t *testing.T) {
	f := newExploreFixture(t, http.StatusOK, overpassPlaces)

	cases := map[string]string{
		"no location":             `{"categories":["culture"]}`,
		"unknown category":        `{"destinationId":"paris","categories":["nightlife"]}`,
		"no categories":           `{"destinationId":"paris","categories":[]}`,
		"radius too large":        `{"destinationId":"paris","radius":50000,"categories":["culture"]}`,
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
	if got := len(f.overpass.Queries()); got != 0 {
		t.Errorf("overpass was called %d times for invalid searches", got)
	}
}

func TestExplorePlacesRequiresTripAccess(t *testing.T) {
	f := newExploreFixture(t, http.StatusOK, overpassPlaces)
	stranger := testutil.CreateUser(t, f.app, "stranger@example.com")
	body := `{"destinationId":"paris","categories":["culture"]}`

	if recorder := f.explore(body, nil); recorder.Code < 400 || recorder.Code >= 500 {
		t.Errorf("anonymous status = %d, want a 4xx", recorder.Code)
	}
	if recorder := f.explore(body, stranger); recorder.Code < 400 || recorder.Code >= 500 {
		t.Errorf("stranger status = %d, want a 4xx", recorder.Code)
	}
	if got := len(f.overpass.Queries()); got != 0 {
		t.Errorf("overpass was called %d times for users without access", got)
	}
}

func TestExplorePlacesWhenDisabled(t *testing.T) {
	f := newExploreFixture(t, http.StatusOK, overpassPlaces)
	writeSetting(t, f.app, "places_explorer", map[string]any{"enabled": false, "overpassUrl": f.overpass.URL})

	recorder := f.explore(`{"destinationId":"paris","categories":["culture"]}`, f.owner)
	if recorder.Code != http.StatusServiceUnavailable {
		t.Errorf("status = %d, want 503", recorder.Code)
	}
	if got := len(f.overpass.Queries()); got != 0 {
		t.Errorf("overpass was called %d times while disabled", got)
	}
}

func TestExplorePlacesWhenOverpassFails(t *testing.T) {
	f := newExploreFixture(t, http.StatusTooManyRequests, "rate limited")

	recorder := f.explore(`{"destinationId":"paris","categories":["culture"]}`, f.owner)
	if recorder.Code != http.StatusBadGateway {
		t.Errorf("status = %d, want 502", recorder.Code)
	}
	if strings.Contains(testutil.Body(t, recorder), "rate limited") {
		t.Error("the upstream error body was passed to the user")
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

// Overpass answers 200 to a query it had to stop, with the reason in a remark.
func TestExplorePlacesDoesNotKeepAStoppedQuery(t *testing.T) {
	f := newExploreFixture(t, http.StatusOK,
		`{"version":0.6,"elements":[],"remark":"runtime error: Query timed out in \"query\" at line 1 after 26 seconds."}`)

	for range 2 {
		recorder := f.explore(`{"destinationId":"paris","categories":["attractions"]}`, f.owner)
		if recorder.Code != http.StatusBadGateway {
			t.Errorf("status = %d, want 502: %s", recorder.Code, testutil.Body(t, recorder))
		}
	}
	if sent := len(f.overpass.Queries()); sent != 2 {
		t.Errorf("overpass was asked %d times, want 2: the failure was kept", sent)
	}
}

func TestExplorePlacesLimitsSearches(t *testing.T) {
	f := newExploreFixture(t, http.StatusOK, overpassPlaces)
	search := func(i int, as *core.Record) int {
		return f.explore(fmt.Sprintf(`{"latitude":%d,"longitude":2,"categories":["attractions"]}`, i), as).Code
	}

	for i := range routes.ExploreSearchesPerMinute {
		if code := search(i, f.owner); code != http.StatusOK {
			t.Fatalf("search %d = %d, want 200", i+1, code)
		}
	}
	if code := search(80, f.owner); code != http.StatusTooManyRequests {
		t.Errorf("one search too many = %d, want 429", code)
	}
	// one that was asked before costs Overpass nothing
	if code := search(0, f.owner); code != http.StatusOK {
		t.Errorf("a search from the cache = %d, want 200", code)
	}
}
