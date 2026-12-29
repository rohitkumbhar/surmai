package routes_test

import (
	"backend/datasets"
	"backend/testutil"
	"encoding/json"
	"net/http"
	"net/url"
	"strconv"
	"testing"
)

type placesFound struct {
	Items []struct{ Name, StateName, CountryName, Latitude, TimeZone string }
	More  bool
}

func TestFindPlaces(t *testing.T) {
	app := testutil.NewApp(t)
	// The best known first, as in the bundled list
	places := []datasets.Place{
		{Name: "Paris", CountryName: "France"},
		{Name: "Ho Chi Minh City", CountryName: "Vietnam", OtherNames: []string{"Saigon", "Sài Gòn"}},
		{Name: "Hanoi", CountryName: "Vietnam", Translations: map[string]string{"local": "Hà Nội"}},
		{Name: "Tokyo", CountryName: "Japan", Translations: map[string]string{"ja": "東京"}},
		{Name: "Seyssinet-Pariset", CountryName: "France"},
		{Name: "Port San Francisco", CountryName: "Honduras"},
		{Name: "San Francisco", CountryName: "United States"},
		{Name: "Balikpapan", CountryName: "Indonesia"},
		{Name: "Bali Island", CountryName: "Indonesia", Translations: map[string]string{"de": "Bali"}},
		{Name: "Tromsø", CountryName: "Norway"},
		{Name: "Paris", StateName: "Texas", CountryName: "United States"},
	}
	for i := range 45 {
		places = append(places, datasets.Place{Name: "Sandy Cove", StateName: strconv.Itoa(i), CountryName: "Canada"})
	}
	testutil.LoadPlaces(t, app, places)
	client := testutil.NewClient(t, app)
	user := testutil.CreateUser(t, app, "finder@surmai.test")
	find := func(text, page string) (found placesFound) {
		t.Helper()
		response := client.Request(http.MethodGet, "/api/surmai/places?query="+url.QueryEscape(text)+"&page="+page, "", user)
		if body := testutil.Body(t, response); response.Code != http.StatusOK || json.Unmarshal([]byte(body), &found) != nil {
			t.Fatalf("searching %q: %d %s", text, response.Code, body)
		}
		return found
	}

	for text, want := range map[string][2]string{
		"Paris": {"Paris", "France"}, "hanoi": {"Hanoi", "Vietnam"}, "Hà Nội": {"Hanoi", "Vietnam"},
		"Saigon": {"Ho Chi Minh City", "Vietnam"}, "Sài Gòn": {"Ho Chi Minh City", "Vietnam"}, "sai gon": {"Ho Chi Minh City", "Vietnam"},
		"東京": {"Tokyo", "Japan"}, "tromso": {"Tromsø", "Norway"}, "san fran": {"San Francisco", "United States"},
		"bali": {"Bali Island", "Indonesia"},
	} {
		found := find(text, "1").Items
		if len(found) == 0 || found[0].Name != want[0] || found[0].CountryName != want[1] {
			t.Errorf("%q finds %.4v first, want %v", text, found, want)
		}
	}

	first, second := find("sandy", "1"), find("sandy", "2")
	if !first.More || len(first.Items) != 20 || len(second.Items) != 20 || first.Items[0] == second.Items[0] {
		t.Errorf("the pages of a long result are %d and %d long, more %v", len(first.Items), len(second.Items), first.More)
	}
	for _, text := range []string{"", "  ", "%", "|", "' OR 1=1 --", "no such place"} {
		if found := find(text, ""); len(found.Items) > 0 || found.More {
			t.Errorf("%q finds %.3v", text, found.Items)
		}
	}
	if response := client.Request(http.MethodGet, "/api/surmai/places?query=paris", "", nil); response.Code != http.StatusUnauthorized {
		t.Errorf("without an account: %d", response.Code)
	}
}

// Before an administrator loads the new list, the old one still has to work.
func TestFindPlacesOfAnOlderList(t *testing.T) {
	app := testutil.NewApp(t)
	for _, name := range []string{"Le Touquet-Paris-Plage", "Paris"} {
		testutil.CreateRecord(t, app, "places", map[string]any{"name": name, "asciiName": name})
	}
	testutil.CreateRecord(t, app, "places", map[string]any{"name": "Tromsø", "asciiName": "Tromsø"})
	client := testutil.NewClient(t, app)
	user := testutil.CreateUser(t, app, "finder@surmai.test")
	for text, want := range map[string]string{"paris": "Paris", "Tromsø": "Tromsø"} {
		var found placesFound
		_ = json.Unmarshal([]byte(testutil.Body(t, client.Request(http.MethodGet, "/api/surmai/places?query="+url.QueryEscape(text), "", user))), &found)
		if len(found.Items) == 0 || found.Items[0].Name != want {
			t.Errorf("%q finds %v, want %s first", text, found.Items, want)
		}
	}
}
