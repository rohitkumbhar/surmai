package migrations_test

import (
	"backend/testutil"
	"fmt"
	"net/http"
	"net/url"
	"testing"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// filter returns a URL encoded PocketBase filter matching field to value.
func filter(field, value string) string {
	return url.QueryEscape(fmt.Sprintf("%s=%q", field, value))
}

func TestTripAccessRules(t *testing.T) {
	readers := []actor{owner, collaborator, traveller, superuser}
	editors := []actor{owner, collaborator, superuser}

	expectation{
		allowed:       readers,
		allowedStatus: 200,
		allowedBody:   []string{`"totalItems":1`, tripId},
		deniedStatus:  listFiltered,
		deniedBody:    []string{`"totalItems":0`},
	}.run(t, request{name: "list trips", method: http.MethodGet, url: "/api/collections/trips/records?filter=" + filter("id", tripId)})

	expectation{
		allowed:       readers,
		allowedStatus: 200,
		allowedBody:   []string{tripId},
		deniedStatus:  notFound,
	}.run(t, request{name: "view trip", method: http.MethodGet, url: "/api/collections/trips/records/" + tripId})

	expectation{
		allowed:       editors,
		allowedStatus: 200,
		allowedBody:   []string{`"name":"Renamed"`},
		deniedStatus:  notFound,
	}.run(t, request{
		name: "update trip", method: http.MethodPatch,
		url: "/api/collections/trips/records/" + tripId, body: `{"name":"Renamed"}`,
	})

	expectation{
		allowed:       editors,
		allowedStatus: 204,
		deniedStatus:  notFound,
	}.run(t, request{name: "delete trip", method: http.MethodDelete, url: "/api/collections/trips/records/" + tripId})
}

func TestTripCanUpdateAttribute(t *testing.T) {
	url := "/api/collections/trips/records/" + tripId
	for who, canUpdate := range map[actor]bool{owner: true, collaborator: true, traveller: false} {
		s := scenario(request{name: "canUpdate", method: http.MethodGet, url: url}, who, 200,
			[]string{fmt.Sprintf(`"canUpdate":%v`, canUpdate)})
		s.Test(t)
	}
}

func TestTripChildAccessRules(t *testing.T) {
	readers := []actor{owner, collaborator, traveller, superuser}
	editors := []actor{owner, collaborator, superuser}

	for _, child := range tripChildren {
		t.Run(child.collection, func(t *testing.T) {
			base := "/api/collections/" + child.collection + "/records"

			expectation{
				allowed:       readers,
				allowedStatus: 200,
				allowedBody:   []string{`"totalItems":1`, child.recordId},
				deniedStatus:  listFiltered,
				deniedBody:    []string{`"totalItems":0`},
			}.run(t, request{name: "list", method: http.MethodGet, url: base + "?filter=" + filter("trip", tripId)})

			expectation{
				allowed:       readers,
				allowedStatus: 200,
				allowedBody:   []string{child.recordId},
				deniedStatus:  notFound,
			}.run(t, request{name: "view", method: http.MethodGet, url: base + "/" + child.recordId})

			data := child.data()
			data["trip"] = tripId
			expectation{
				allowed:       editors,
				allowedStatus: 200,
				allowedBody:   []string{tripId},
				deniedStatus:  createDenied,
			}.run(t, request{name: "create", method: http.MethodPost, url: base, body: toJSON(t, data)})

			expectation{
				allowed:       editors,
				allowedStatus: 200,
				allowedBody:   []string{child.recordId},
				deniedStatus:  notFound,
			}.run(t, request{name: "update", method: http.MethodPatch, url: base + "/" + child.recordId, body: child.update})

			expectation{
				allowed:       editors,
				allowedStatus: 204,
				deniedStatus:  notFound,
			}.run(t, request{name: "delete", method: http.MethodDelete, url: base + "/" + child.recordId})
		})
	}
}

func newTripBody(ownerId string) string {
	return fmt.Sprintf(`{"name":"New trip","startDate":"2026-07-01 00:00:00.000Z","endDate":"2026-07-05 00:00:00.000Z","ownerId":%q}`, ownerId)
}

func TestCreateOwnTrip(t *testing.T) {
	for who, id := range map[actor]string{owner: ownerId, stranger: strangerId} {
		s := scenario(request{
			name: "create own trip", method: http.MethodPost,
			url: "/api/collections/trips/records", body: newTripBody(id),
		}, who, 200, []string{`"ownerId":"` + id + `"`, `"canUpdate":true`})
		s.Test(t)
	}
}

func TestCreateTripForAnotherUser(t *testing.T) {

	for _, who := range []actor{anonymous, stranger} {
		s := scenario(request{
			name: "create trip owned by someone else", method: http.MethodPost,
			url: "/api/collections/trips/records", body: newTripBody(ownerId),
		}, who, 400, nil)
		s.Test(t)
	}
}

func TestMoveRecordIntoAnotherUsersTrip(t *testing.T) {

	s := scenario(request{
		name: "move own activity into someone else's trip", method: http.MethodPatch,
		url:  "/api/collections/activities/records/" + strangerActivityId,
		body: fmt.Sprintf(`{"trip":%q}`, tripId),
	}, stranger, 404, nil)
	s.Test(t)
}

func TestTravellerTicksOnlyTheirOwnListEntries(t *testing.T) {
	app := seeded.App(t)
	client := testutil.NewClient(t, app)
	user := func(id string) *core.Record {
		record, err := app.FindRecordById("users", id)
		if err != nil {
			t.Fatal(err)
		}
		return record
	}
	onlyTraveller := user(travellerId)
	entry := func(fields map[string]any) *core.Record {
		fields["trip"], fields["name"] = tripId, "Socks"
		return testutil.CreateRecord(t, app, "trip_list_items", fields)
	}
	send := func(who *core.Record, method string, item *core.Record, body string) int {
		return client.Request(method, records("trip_list_items")+"/"+item.Id, body, who).Code
	}
	mine := entry(map[string]any{"kind": "packing", "traveller": profileId, "quantity": 2, "due": "2026-05-20 00:00:00.000Z"})

	for _, body := range []string{`{"done":true}`, `{"done":false}`, `{"done":true}`} {
		if got := send(onlyTraveller, http.MethodPatch, mine, body); got != http.StatusOK {
			t.Fatalf("ticking their own entry with %s: %d", body, got)
		}
	}
	todo := entry(map[string]any{"kind": "todo", "traveller": profileId})
	if got := send(onlyTraveller, http.MethodPatch, todo, `{"done":true}`); got != http.StatusOK {
		t.Errorf("ticking their own to-do: %d", got)
	}

	// Every other field, alone and together with the tick
	before, err := app.FindRecordById("trip_list_items", mine.Id)
	if err != nil {
		t.Fatal(err)
	}
	values := map[string]string{
		"trip": `"` + strangerTripId + `"`, "kind": `"todo"`, "name": `"Hats"`, "quantity": `9`, "traveller": `""`,
		"due": `"2027-01-01 00:00:00.000Z"`, "link": `"https://example.com"`, "notes": `"x"`, "activity": `"activity0000001"`,
		"position": `9`,
	}
	for _, field := range before.Collection().Fields {
		name := field.GetName()
		if name == "id" || name == "done" || field.Type() == core.FieldTypeAutodate {
			continue
		}
		value, ok := values[name]
		if !ok {
			t.Fatalf("this test does not cover the field %q", name)
		}
		for _, body := range []string{`{"` + name + `":` + value + `}`, `{"done":false,"` + name + `":` + value + `}`} {
			if got := send(onlyTraveller, http.MethodPatch, mine, body); got != http.StatusForbidden && got != http.StatusNotFound {
				t.Errorf("changing it with %s: %d", body, got)
			}
		}
	}
	if got := send(onlyTraveller, http.MethodPatch, mine, `{"quantity+":1}`); got != http.StatusForbidden {
		t.Errorf("adding to the quantity: %d", got)
	}
	if got := send(onlyTraveller, http.MethodDelete, mine, ""); got != http.StatusNotFound {
		t.Errorf("deleting it: %d", got)
	}
	create := client.Request(http.MethodPost, records("trip_list_items"),
		toJSON(t, map[string]any{"trip": tripId, "kind": "packing", "name": "Hat", "traveller": profileId}), onlyTraveller)
	if create.Code != http.StatusBadRequest {
		t.Errorf("creating one for themselves: %d", create.Code)
	}
	after, err := app.FindRecordById("trip_list_items", mine.Id)
	if err != nil {
		t.Fatal(err)
	}
	for name := range values {
		if before.GetString(name) != after.GetString(name) {
			t.Errorf("%s changed from %q to %q", name, before.GetString(name), after.GetString(name))
		}
	}
	if !after.GetBool("done") {
		t.Error("a refused change unticked the entry")
	}

	// What is not theirs
	for name, item := range map[string]*core.Record{
		"someone else's": entry(map[string]any{"kind": "packing", "traveller": kidProfileId}),
		"a shared one":   entry(map[string]any{"kind": "packing"}),
		"an idea":        entry(map[string]any{"kind": "idea", "traveller": profileId}),
	} {
		if got := send(onlyTraveller, http.MethodPatch, item, `{"done":true}`); got != http.StatusNotFound {
			t.Errorf("ticking %s: %d", name, got)
		}
	}

	if got := send(user(strangerId), http.MethodPatch, mine, `{"done":false}`); got != http.StatusNotFound {
		t.Errorf("a stranger ticking it: %d", got)
	}
	if got := send(nil, http.MethodPatch, mine, `{"done":false}`); got != http.StatusNotFound {
		t.Errorf("ticking it without signing in: %d", got)
	}
	if got := send(user(collaboratorId), http.MethodPatch, mine, `{"name":"Warm socks","traveller":""}`); got != http.StatusOK {
		t.Errorf("a collaborator changing it: %d", got)
	}

	// Taken off the trip, though the entry still names them
	left := entry(map[string]any{"kind": "packing", "traveller": profileId})
	trip, err := app.FindRecordById("trips", tripId)
	if err != nil {
		t.Fatal(err)
	}
	trip.Set("travellers", []string{kidProfileId})
	if err := app.Save(trip); err != nil {
		t.Fatal(err)
	}
	if got := send(onlyTraveller, http.MethodPatch, left, `{"done":true}`); got != http.StatusNotFound {
		t.Errorf("ticking it after leaving the trip: %d", got)
	}
}

func TestListEntryCannotNameAnotherTripsActivity(t *testing.T) {
	data := map[string]any{"trip": tripId, "kind": "idea", "name": "Tile museum", "activity": strangerActivityId}
	testScenario(t, request{
		name: "plan an idea as someone else's activity", method: http.MethodPost,
		url: records("trip_list_items"), body: toJSON(t, data),
	}, owner, 400, []string{"The activity is not in this trip."})
}

func TestCollaboratorCannotTakeOwnership(t *testing.T) {

	s := scenario(request{
		name: "take ownership of a trip", method: http.MethodPatch,
		url:  "/api/collections/trips/records/" + tripId,
		body: fmt.Sprintf(`{"ownerId":%q}`, collaboratorId),
	}, collaborator, 404, nil)
	s.Test(t)
}

// Regression tests for the anonymous access hole fixed in
// 1794428024_require_authentication_in_api_rules.go. The trip, activity and
// traveller profile used here have no collaborators and no managers, which is
// what made the "?= @request.auth.id" rules match unauthenticated requests.
func TestAnonymousCannotReachUnsharedRecords(t *testing.T) {
	cases := []struct {
		name string
		url  string
	}{
		{"a trip without collaborators", records("trips") + "/" + strangerTripId},
		{"an activity in that trip", records("activities") + "/" + strangerActivityId},
		{"a traveller profile without managers", records("traveller_profiles") + "/" + kidProfileId},
	}

	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			testScenario(t, request{name: "read", method: http.MethodGet, url: c.url}, anonymous, 404, nil)
			testScenario(t, request{
				name: "change", method: http.MethodPatch, url: c.url, body: `{"name":"changed"}`,
			}, anonymous, 404, nil)
			testScenario(t, request{name: "delete", method: http.MethodDelete, url: c.url}, anonymous, 404, nil)
		})
	}
}

func TestAnonymousCannotListRecords(t *testing.T) {
	for _, collection := range []string{"trips", "traveller_profiles", "activities", "trip_expenses", "trip_list_items"} {
		t.Run(collection, func(t *testing.T) {
			testScenario(t, request{name: "list", method: http.MethodGet, url: records(collection)},
				anonymous, 200, []string{`"totalItems":0`})
		})
	}
}
