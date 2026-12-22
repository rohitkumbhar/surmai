package routes_test

import (
	"encoding/json"
	"net/http"
	"testing"

	"backend/testutil"
)

const adminTravellersUrl = "/api/surmai/settings/travellers"

func TestTravellerAdministrationIsForAdministrators(t *testing.T) {
	app := testutil.NewApp(t)
	client := testutil.NewClient(t, app)
	owner := testutil.CreateUser(t, app, "owner@example.com")
	profile := func(email string) string {
		return testutil.CreateRecord(t, app, "traveller_profiles", map[string]any{
			"email": email, "legalName": email, "ownerId": owner.Id,
		}).Id
	}
	keep, remove := profile("one@example.com"), profile("two@example.com")
	body := `{"keep":"` + keep + `","remove":["` + remove + `"],"version":"x"}`

	for _, request := range []struct{ method, path, body string }{
		{http.MethodGet, "", ""},
		{http.MethodPost, "/merge/preview", body},
		{http.MethodPost, "/merge", body},
		{http.MethodGet, "/" + remove + "/deletion", ""},
		{http.MethodDelete, "/" + remove + "?version=x", ""},
	} {
		// not even for the owner of both profiles
		if got := client.Request(request.method, adminTravellersUrl+request.path, request.body, owner).Code; got != http.StatusForbidden {
			t.Errorf("%s %s as a user = %d, want 403", request.method, request.path, got)
		}
		if got := client.Request(request.method, adminTravellersUrl+request.path, request.body, nil).Code; got != http.StatusUnauthorized {
			t.Errorf("%s %s signed out = %d, want 401", request.method, request.path, got)
		}
	}
	if got := client.Request(http.MethodGet, "/api/collections/merged_travellers/records", "", owner).Code; got != http.StatusForbidden {
		t.Errorf("listing merged profiles as a user = %d, want 403", got)
	}
	if count, _ := app.CountRecords("traveller_profiles"); count != 2 {
		t.Errorf("%d profiles are left, want 2", count)
	}
}

func TestAdministratorMergesAndDeletesTravellers(t *testing.T) {
	app := testutil.NewApp(t)
	client := testutil.NewClient(t, app)
	admin := testutil.Superuser(t, app)
	owner := testutil.CreateUser(t, app, "owner@example.com")
	profile := func(email string) string {
		return testutil.CreateRecord(t, app, "traveller_profiles", map[string]any{
			"email": email, "legalName": email, "ownerId": owner.Id,
		}).Id
	}
	keep, remove := profile("one@example.com"), profile("two@example.com")
	trip := testutil.CreateTrip(t, app, owner, map[string]any{"travellers": []string{remove}})

	call := func(method, path string, body any, want int) map[string]any {
		t.Helper()
		encoded := ""
		if body != nil {
			raw, _ := json.Marshal(body)
			encoded = string(raw)
		}
		response := client.Request(method, adminTravellersUrl+path, encoded, admin)
		if response.Code != want {
			t.Fatalf("%s %s = %d, want %d: %s", method, path, response.Code, want, testutil.Body(t, response))
		}
		answer := map[string]any{}
		_ = json.Unmarshal(response.Body.Bytes(), &answer)
		return answer
	}

	if listed := call(http.MethodGet, "", nil, http.StatusOK)["travellers"].([]any); len(listed) != 2 {
		t.Errorf("listed %d profiles, want 2", len(listed))
	}

	request := map[string]any{"keep": keep, "remove": []string{remove}}
	call(http.MethodPost, "/merge", request, http.StatusConflict) // not without the plan
	request["version"] = call(http.MethodPost, "/merge/preview", request, http.StatusOK)["version"]
	call(http.MethodPost, "/merge", request, http.StatusOK)
	call(http.MethodPost, "/merge", request, http.StatusNotFound)
	call(http.MethodPost, "/merge", "nonsense", http.StatusBadRequest)
	call(http.MethodPost, "/merge/preview", "nonsense", http.StatusBadRequest)

	// the web app of the trip's owner reads the kept profile
	reloaded, err := app.FindRecordById("trips", trip.Id)
	if err != nil {
		t.Fatal(err)
	}
	if got := reloaded.GetStringSlice("travellers"); len(got) != 1 || got[0] != keep {
		t.Errorf("travellers = %v, want %s", got, keep)
	}
	// a tab opened before the merge can still save the trip
	stale := `{"name":"Renamed","travellers":["` + remove + `"]}`
	if response := client.Request(http.MethodPatch, "/api/collections/trips/records/"+trip.Id, stale, owner); response.Code != http.StatusOK {
		t.Errorf("a late save = %d: %s", response.Code, testutil.Body(t, response))
	}

	version, _ := call(http.MethodGet, "/"+keep+"/deletion", nil, http.StatusOK)["version"].(string)
	call(http.MethodDelete, "/"+keep, nil, http.StatusConflict)
	call(http.MethodDelete, "/"+keep+"?version="+version, nil, http.StatusNoContent)
	call(http.MethodGet, "/"+keep+"/deletion", nil, http.StatusNotFound)
}
