package datasets_test

import (
	"backend/datasets"
	"backend/testutil"
	"testing"
)

func TestMain(m *testing.M) { testutil.Main(m) }

// The dataset files sit next to this package's source.
func useBundledFiles(t testing.TB) {
	t.Helper()

	previous := datasets.Dir
	datasets.Dir = "."
	t.Cleanup(func() { datasets.Dir = previous })
}

func TestLoadAirlinesDataset(t *testing.T) {
	useBundledFiles(t)
	app := testutil.NewApp(t)

	count, err := datasets.LoadAirlinesDataset(app)
	if err != nil {
		t.Fatal(err)
	}
	if count == 0 {
		t.Fatal("no airlines were loaded")
	}

	stored, err := app.CountRecords("airlines")
	if err != nil {
		t.Fatal(err)
	}
	if stored != count {
		t.Errorf("reported %d airlines but stored %d", count, stored)
	}

	sample, err := app.FindFirstRecordByData("airlines", "code", "AA")
	if err != nil {
		t.Fatalf("American Airlines is missing from the dataset: %v", err)
	}
	if sample.GetString("name") == "" {
		t.Error("the loaded airline has no name")
	}
}

// The bundled list: a code can be there twice, but not for the same airline.
func TestAirlinesOfACode(t *testing.T) {
	useBundledFiles(t)
	app := testutil.NewApp(t)
	// A server that has the list from before
	testutil.CreateRecord(t, app, "airlines", map[string]any{"code": "AZ", "name": "Alitalia"})

	if _, err := datasets.LoadAirlinesDataset(app); err != nil {
		t.Fatal(err)
	}
	airlines, err := app.FindAllRecords("airlines")
	if err != nil {
		t.Fatal(err)
	}
	seen := map[string]bool{}
	for _, airline := range airlines {
		entry := airline.GetString("code") + " " + airline.GetString("name")
		if seen[entry] || airline.GetString("code") == "" {
			t.Errorf("%q is there twice, or has no code", entry)
		}
		seen[entry] = true
	}

	for _, c := range []struct{ code, day, want string }{
		{"AZ", "2011-06-01", "Alitalia"},
		{"AZ", "2021-10-15", "Alitalia"},
		{"AZ", "2021-10-16", "ITA Airways"},
		{"AZ", "", "ITA Airways"},
		{"EC", "", "easyJet Europe"},
		{"W4", "", "Wizz Air Malta"},
		{"VL", "", "Lufthansa City Airlines"},
		{"4Y", "", "Discover Airlines"},
		{"LA", "2011-06-01", "LAN Airlines"},
		{"CO", "2011-06-01", "Continental Airlines"},
		{"AB", "2011-06-01", "Air Berlin"},
		{"UK", "", ""}, // nobody has it
		{"EJ", "", ""}, // two airlines have it
		{"", "", ""},
	} {
		got := ""
		if airline := datasets.FindAirline(app, c.code, c.day); airline != nil {
			got = airline.GetString("name")
		}
		if got != c.want {
			t.Errorf("%s on %q is %q, want %q", c.code, c.day, got, c.want)
		}
	}
}

func TestLoadAirportsDataset(t *testing.T) {
	useBundledFiles(t)
	app := testutil.NewApp(t)

	count, err := datasets.LoadAirportsDataset(app, testutil.TimezoneFinder())
	if err != nil {
		t.Fatal(err)
	}
	if count == 0 {
		t.Fatal("no airports were loaded")
	}

	jfk, err := app.FindFirstRecordByData("airports", "iataCode", "JFK")
	if err != nil {
		t.Fatalf("JFK is missing from the dataset: %v", err)
	}
	// the loader fills the time zone in from the coordinates
	if got := jfk.GetString("timezone"); got != "America/New_York" {
		t.Errorf("JFK timezone = %q, want America/New_York", got)
	}
}

// A server that has airports gets the new ones too, and loses none it needs.
func TestLoadingAirportsAgain(t *testing.T) {
	useBundledFiles(t)
	app := testutil.NewApp(t)
	add := func(name, code string) string {
		return testutil.CreateRecord(t, app, "airports", map[string]any{"name": name, "iataCode": code, "timezone": "UTC"}).Id
	}
	jfk, own, nameless := add("Idlewild", "JFK"), add("Our airstrip", "ZZZ"), add("Without a code", "")

	first, err := datasets.LoadAirportsDataset(app, testutil.TimezoneFinder())
	if err != nil {
		t.Fatal(err)
	}
	if renewed, err := app.FindRecordById("airports", jfk); err != nil || renewed.GetString("name") == "Idlewild" ||
		renewed.GetString("timezone") != "America/New_York" {
		t.Errorf("JFK = %v, error %v, want it renewed in place", renewed, err)
	}
	if _, err := app.FindRecordById("airports", own); err != nil {
		t.Errorf("an airport somebody added is gone: %v", err)
	}
	if _, err := app.FindRecordById("airports", nameless); err == nil {
		t.Error("an airport without a code is still there")
	}
	// Palm Beach has a new code, and flights from before have the old one
	for _, code := range []string{"DJT", "PBI", "KTI"} {
		if _, err := app.FindFirstRecordByData("airports", "iataCode", code); err != nil {
			t.Errorf("%s is missing: %v", code, err)
		}
	}

	second, err := datasets.LoadAirportsDataset(app, testutil.TimezoneFinder())
	if err != nil || second != first {
		t.Errorf("loading again gives %d airports, error %v, want %d", second, err, first)
	}
	if again, err := app.FindFirstRecordByData("airports", "iataCode", "JFK"); err != nil || again.Id != jfk {
		t.Errorf("JFK is another record now, error %v", err)
	}
}

// Loading is idempotent: running it twice must not duplicate rows.
func TestLoadingADatasetTwice(t *testing.T) {
	useBundledFiles(t)
	app := testutil.NewApp(t)

	if _, err := datasets.LoadAirlinesDataset(app); err != nil {
		t.Fatal(err)
	}
	first, err := app.CountRecords("airlines")
	if err != nil {
		t.Fatal(err)
	}

	if _, err := datasets.LoadAirlinesDataset(app); err != nil {
		t.Fatal(err)
	}
	second, _ := app.CountRecords("airlines")

	if second != first {
		t.Errorf("airlines went from %d to %d, want loading to be idempotent", first, second)
	}
}

// A dataset file that is missing or unreadable must be reported, not fatal.
// These run from a superuser request, so exiting would take the server down.
func TestLoadingDatasetsWithoutTheFiles(t *testing.T) {
	previous := datasets.Dir
	datasets.Dir = t.TempDir() // empty
	t.Cleanup(func() { datasets.Dir = previous })

	app := testutil.NewApp(t)

	if _, err := datasets.LoadAirlinesDataset(app); err == nil {
		t.Error("expected an error for the missing airlines file")
	}
	if _, err := datasets.LoadAirportsDataset(app, testutil.TimezoneFinder()); err == nil {
		t.Error("expected an error for the missing airports file")
	}
	if _, err := datasets.LoadPlacesDataset(app); err == nil {
		t.Error("expected an error for the missing places file")
	}
}

// Loading the places again replaces the ones from before.
func TestLoadingPlacesAgain(t *testing.T) {
	app := testutil.NewApp(t)
	testutil.LoadPlaces(t, app, []datasets.Place{{Name: "On the old list", CountryName: "Vietnam"}})
	testutil.LoadPlaces(t, app, []datasets.Place{{Name: "Hanoi", CountryName: "Vietnam", TimeZone: "Asia/Ho_Chi_Minh"}})

	places, err := app.FindAllRecords("places")
	if err != nil || len(places) != 1 || places[0].GetString("name") != "Hanoi" || places[0].GetString("timezone") != "Asia/Ho_Chi_Minh" {
		t.Errorf("the places are %v, error %v", places, err)
	}
}

func TestSearchText(t *testing.T) {
	for name, want := range map[string]string{
		"Sài Gòn": "sai gon", "Tromsø": "tromso", "Łódź": "lodz", "Đà Nẵng": "da nang", "Iğdır": "igdir", "İzmir": "izmir", "東京": "東京", "Weißenhaus": "weissenhaus",
	} {
		if got := datasets.SearchText(name); got != want {
			t.Errorf("SearchText(%q) = %q, want %q", name, got, want)
		}
	}
}
