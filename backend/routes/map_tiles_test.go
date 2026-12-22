package routes_test

import (
	"backend/testutil"
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

func writeSetting(t testing.TB, app core.App, key string, value map[string]any) {
	t.Helper()

	record, err := app.FindRecordById("surmai_settings", key)
	if err != nil {
		t.Fatal(err)
	}
	data, err := json.Marshal(value)
	if err != nil {
		t.Fatal(err)
	}
	record.Set("value", string(data))
	if err := app.Save(record); err != nil {
		t.Fatal(err)
	}
}

func TestSiteSettingsIncludeTheMapTiles(t *testing.T) {
	app := testutil.NewApp(t)
	client := testutil.NewClient(t, app)

	body := testutil.Body(t, client.Request(http.MethodGet, "/site-settings.json", "", nil))
	for _, want := range []string{`"url":"https://tile.openstreetmap.org/{z}/{x}/{y}.png"`, `OpenStreetMap`} {
		if !strings.Contains(body, want) {
			t.Errorf("site settings are missing %q: %s", want, body)
		}
	}

	writeSetting(t, app, "map_tiles", map[string]any{"url": "https://tiles.example.org/{z}/{x}/{y}.png", "attribution": "Example"})
	body = testutil.Body(t, client.Request(http.MethodGet, "/site-settings.json", "", nil))
	for _, want := range []string{`"url":"https://tiles.example.org/{z}/{x}/{y}.png"`, `"attribution":"Example"`} {
		if !strings.Contains(body, want) {
			t.Errorf("site settings are missing %q: %s", want, body)
		}
	}

	// a stored template that cannot be used falls back to the default
	writeSetting(t, app, "map_tiles", map[string]any{"url": "javascript:alert(1)//{z}/{x}/{y}", "attribution": "x"})
	body = testutil.Body(t, client.Request(http.MethodGet, "/site-settings.json", "", nil))
	if !strings.Contains(body, "tile.openstreetmap.org") || strings.Contains(body, "javascript") {
		t.Errorf("an invalid tile template was served: %s", body)
	}
}

func TestMapTilesSettingIsForAdministratorsOnly(t *testing.T) {
	assertSettingIsForAdministratorsOnly(t, "map_tiles")
}

// assertSettingIsForAdministratorsOnly checks a signed-in user can neither read nor change a stored setting.
func assertSettingIsForAdministratorsOnly(t *testing.T, key string) {
	t.Helper()

	app := testutil.NewApp(t)
	user := testutil.CreateUser(t, app, "user@example.com")
	client := testutil.NewClient(t, app)

	recorder := client.Request(http.MethodGet, "/api/collections/surmai_settings/records/"+key, "", user)
	if recorder.Code == http.StatusOK {
		t.Errorf("a user could read %s: %s", key, testutil.Body(t, recorder))
	}
	recorder = client.Request(http.MethodPatch, "/api/collections/surmai_settings/records/"+key, `{"value":{}}`, user)
	if recorder.Code == http.StatusOK {
		t.Errorf("a user could change %s", key)
	}
}
