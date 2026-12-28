package routes_test

import (
	"backend/routes"
	"backend/testutil"
	"backend/travellers"
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tests"
)

type syncResult struct {
	Id        string `json:"id"`
	Status    string `json:"status"`
	Deleted   bool   `json:"deleted"`
	Message   string `json:"message"`
	Conflicts []struct {
		Field  string `json:"field"`
		Old    any    `json:"old"`
		Mine   any    `json:"mine"`
		Theirs any    `json:"theirs"`
	} `json:"conflicts"`
	Record map[string]any `json:"record"`
}

// postSync sends changes to the sync route and returns the status and results.
func postSync(t testing.TB, app *tests.TestApp, tripId string, user *core.Record, changes ...map[string]any) (int, []syncResult) {
	t.Helper()

	body, err := json.Marshal(map[string]any{"changes": changes})
	if err != nil {
		t.Fatal(err)
	}

	client := testutil.NewClient(t, app)
	recorder := client.Request(http.MethodPost, "/api/surmai/trip/"+tripId+"/sync", string(body), user)
	if recorder.Code != http.StatusOK {
		return recorder.Code, nil
	}

	var response struct {
		Results []syncResult `json:"results"`
	}
	if err := json.Unmarshal([]byte(testutil.Body(t, recorder)), &response); err != nil {
		t.Fatal(err)
	}
	if len(response.Results) != len(changes) {
		t.Fatalf("got %d results for %d changes", len(response.Results), len(changes))
	}
	return recorder.Code, response.Results
}

func mustSync(t testing.TB, app *tests.TestApp, tripId string, user *core.Record, changes ...map[string]any) []syncResult {
	t.Helper()
	status, results := postSync(t, app, tripId, user, changes...)
	if status != http.StatusOK {
		t.Fatalf("sync returned %d", status)
	}
	return results
}

func expectStatus(t testing.TB, result syncResult, want string) {
	t.Helper()
	if result.Status != want {
		t.Fatalf("change %s: status = %q (%s), want %q", result.Id, result.Status, result.Message, want)
	}
}

const expenseId = "exp000000000001"

func createExpenseChange(id string) map[string]any {
	return map[string]any{
		"id": "op-create", "collection": "trip_expenses", "recordId": id, "action": "create",
		"data": map[string]any{
			"name":       "Taxi",
			"cost":       map[string]any{"value": 25, "currency": "EUR"},
			"occurredOn": "2026-06-02T00:00:00Z",
			"category":   "transportation",
		},
	}
}

func updateChange(collection, recordId string, fields map[string]any) map[string]any {
	return map[string]any{"id": "op-update", "collection": collection, "recordId": recordId, "action": "update", "fields": fields}
}

func change(old, new any) map[string]any {
	return map[string]any{"old": old, "new": new}
}

func syncFixture(t testing.TB) (*tests.TestApp, *core.Record, *core.Record) {
	app := testutil.NewApp(t)
	owner := testutil.CreateUser(t, app, "owner@example.com")
	trip := testutil.CreateTrip(t, app, owner, nil)
	// Built here, so subtests share the router instead of building it again
	testutil.NewClient(t, app)
	return app, owner, trip
}

func countExpenses(t testing.TB, app core.App) int64 {
	t.Helper()
	count, err := app.CountRecords("trip_expenses")
	if err != nil {
		t.Fatal(err)
	}
	return count
}

func TestSyncCreatesARecordWithTheIdChosenOnTheDevice(t *testing.T) {
	app, owner, trip := syncFixture(t)

	results := mustSync(t, app, trip.Id, owner, createExpenseChange(expenseId))
	expectStatus(t, results[0], "applied")
	if results[0].Id != "op-create" {
		t.Errorf("result id = %q, want the change id", results[0].Id)
	}

	expense, err := app.FindRecordById("trip_expenses", expenseId)
	if err != nil {
		t.Fatal(err)
	}
	if got := expense.GetString("trip"); got != trip.Id {
		t.Errorf("trip = %q, want %q", got, trip.Id)
	}
	if got := expense.GetString("name"); got != "Taxi" {
		t.Errorf("name = %q, want Taxi", got)
	}
}

func TestSyncCreateCanBeSentAgain(t *testing.T) {
	app, owner, trip := syncFixture(t)

	mustSync(t, app, trip.Id, owner, createExpenseChange(expenseId))
	// The answer was lost and the device sends the same change again
	results := mustSync(t, app, trip.Id, owner, createExpenseChange(expenseId))

	expectStatus(t, results[0], "applied")
	if got := countExpenses(t, app); got != 1 {
		t.Errorf("there are %d expenses, want 1", got)
	}
}

func TestSyncAppliesChangesInOrder(t *testing.T) {
	app, owner, trip := syncFixture(t)

	// The transportation refers to the expense created just before it
	results := mustSync(t, app, trip.Id, owner,
		createExpenseChange(expenseId),
		map[string]any{
			"id": "op-flight", "collection": "transportations", "recordId": "flt000000000001", "action": "create",
			"data": map[string]any{
				"type": "flight", "origin": "JFK", "destination": "CDG",
				"departureTime": "2026-06-01 10:00:00.000Z", "arrivalTime": "2026-06-01 22:00:00.000Z",
				"expenseId": expenseId,
			},
		},
		updateChange("trip_expenses", expenseId, map[string]any{"name": change("Taxi", "Flight")}),
	)
	for _, result := range results {
		expectStatus(t, result, "applied")
	}

	flight, err := app.FindRecordById("transportations", "flt000000000001")
	if err != nil {
		t.Fatal(err)
	}
	if got := flight.GetString("expenseId"); got != expenseId {
		t.Errorf("expenseId = %q, want %q", got, expenseId)
	}
	expense, _ := app.FindRecordById("trip_expenses", expenseId)
	if got := expense.GetString("name"); got != "Flight" {
		t.Errorf("name = %q, want Flight", got)
	}
}

func TestSyncUpdateMergesChangesToDifferentFields(t *testing.T) {
	app, owner, trip := syncFixture(t)
	mustSync(t, app, trip.Id, owner, createExpenseChange(expenseId))

	// Someone else renames the expense while the device is offline
	expense, _ := app.FindRecordById("trip_expenses", expenseId)
	expense.Set("name", "Airport taxi")
	if err := app.Save(expense); err != nil {
		t.Fatal(err)
	}

	// The device changed the category only
	results := mustSync(t, app, trip.Id, owner, updateChange("trip_expenses", expenseId, map[string]any{
		"category": change("transportation", "other"),
	}))
	expectStatus(t, results[0], "applied")

	expense, _ = app.FindRecordById("trip_expenses", expenseId)
	if got := expense.GetString("name"); got != "Airport taxi" {
		t.Errorf("name = %q, want the other change kept", got)
	}
	if got := expense.GetString("category"); got != "other" {
		t.Errorf("category = %q, want other", got)
	}
	if got := results[0].Record["category"]; got != "other" {
		t.Errorf("returned record category = %v, want other", got)
	}
}

func TestSyncUpdateReportsAFieldChangedByBoth(t *testing.T) {
	app, owner, trip := syncFixture(t)
	mustSync(t, app, trip.Id, owner, createExpenseChange(expenseId))

	expense, _ := app.FindRecordById("trip_expenses", expenseId)
	expense.Set("name", "Airport taxi")
	if err := app.Save(expense); err != nil {
		t.Fatal(err)
	}

	results := mustSync(t, app, trip.Id, owner, updateChange("trip_expenses", expenseId, map[string]any{
		"name":     change("Taxi", "Taxi to hotel"),
		"category": change("transportation", "other"),
	}))
	expectStatus(t, results[0], "conflict")

	if len(results[0].Conflicts) != 1 {
		t.Fatalf("conflicts = %+v, want one for name", results[0].Conflicts)
	}
	conflict := results[0].Conflicts[0]
	if conflict.Field != "name" || conflict.Old != "Taxi" || conflict.Mine != "Taxi to hotel" || conflict.Theirs != "Airport taxi" {
		t.Errorf("conflict = %+v", conflict)
	}

	expense, _ = app.FindRecordById("trip_expenses", expenseId)
	if got := expense.GetString("name"); got != "Airport taxi" {
		t.Errorf("name = %q, want the server's value kept", got)
	}
	// The other field had no conflict and is applied
	if got := expense.GetString("category"); got != "other" {
		t.Errorf("category = %q, want other", got)
	}
}

func TestSyncUpdateCanBeSentAgain(t *testing.T) {
	app, owner, trip := syncFixture(t)
	mustSync(t, app, trip.Id, owner, createExpenseChange(expenseId))

	update := updateChange("trip_expenses", expenseId, map[string]any{"name": change("Taxi", "Bus")})
	mustSync(t, app, trip.Id, owner, update)
	results := mustSync(t, app, trip.Id, owner, update)

	expectStatus(t, results[0], "applied")
}

func TestSyncUpdateComparesValuesAsTheFieldStoresThem(t *testing.T) {
	app, owner, trip := syncFixture(t)
	mustSync(t, app, trip.Id, owner, createExpenseChange(expenseId))

	// The same date and cost written differently from how they were sent
	results := mustSync(t, app, trip.Id, owner, updateChange("trip_expenses", expenseId, map[string]any{
		"occurredOn": change("2026-06-02 00:00:00.000Z", "2026-06-03T00:00:00Z"),
		"cost":       change(map[string]any{"currency": "EUR", "value": 25.0}, map[string]any{"value": 30, "currency": "EUR"}),
	}))
	expectStatus(t, results[0], "applied")

	expense, _ := app.FindRecordById("trip_expenses", expenseId)
	if got := expense.GetDateTime("occurredOn").String(); got != "2026-06-03 00:00:00.000Z" {
		t.Errorf("occurredOn = %q", got)
	}
}

func TestSyncUpdateOfADeletedRecordIsAConflict(t *testing.T) {
	app, owner, trip := syncFixture(t)

	results := mustSync(t, app, trip.Id, owner, updateChange("trip_expenses", expenseId, map[string]any{
		"name": change("Taxi", "Bus"),
	}))
	expectStatus(t, results[0], "conflict")
	if !results[0].Deleted {
		t.Error("deleted = false, want the conflict to say the record is gone")
	}
	if got := countExpenses(t, app); got != 0 {
		t.Errorf("there are %d expenses, want the record left deleted", got)
	}
}

func TestSyncDelete(t *testing.T) {
	app, owner, trip := syncFixture(t)
	seen := map[string]any{"name": "Taxi", "category": "transportation", "updated": "ignored"}
	remove := map[string]any{"id": "op-delete", "collection": "trip_expenses", "recordId": expenseId, "action": "delete", "seen": seen}

	t.Run("applies when nothing changed", func(t *testing.T) {
		mustSync(t, app, trip.Id, owner, createExpenseChange(expenseId))
		results := mustSync(t, app, trip.Id, owner, remove)
		expectStatus(t, results[0], "applied")
		if got := countExpenses(t, app); got != 0 {
			t.Errorf("there are %d expenses, want 0", got)
		}
	})

	t.Run("can be sent again", func(t *testing.T) {
		results := mustSync(t, app, trip.Id, owner, remove)
		expectStatus(t, results[0], "applied")
	})

	// Surmai works a booking's zone out again when the trip's destinations
	// change. Nobody edited the booking, so deleting it is not a conflict.
	t.Run("applies when only a worked out zone changed", func(t *testing.T) {
		place := func(name, zone string) []map[string]any {
			return []map[string]any{{"id": name, "name": name, "timezone": zone}}
		}
		trip, _ := app.FindRecordById("trips", trip.Id)
		trip.Set("destinations", place("Paris", "Europe/Paris"))
		if err := app.Save(trip); err != nil {
			t.Fatal(err)
		}
		activity := testutil.CreateRecord(t, app, "activities", map[string]any{
			"trip": trip.Id, "name": "Class", "address": "Somewhere", "startDate": "2027-04-12 10:00:00.000Z",
		})
		removeActivity := map[string]any{"id": "op-activity", "collection": "activities", "recordId": activity.Id, "action": "delete",
			"seen": map[string]any{"name": "Class", "timezone": "Europe/Paris", "timezoneSource": map[string]any{"timezone": "destination"}}}
		trip.Set("destinations", place("Tokyo", "Asia/Tokyo"))
		if err := app.Save(trip); err != nil {
			t.Fatal(err)
		}

		// A zone someone picked is an edit like any other
		activity, _ = app.FindRecordById("activities", activity.Id)
		activity.Set("timezone", "Asia/Seoul")
		if err := app.Save(activity); err != nil {
			t.Fatal(err)
		}
		expectStatus(t, mustSync(t, app, trip.Id, owner, removeActivity)[0], "conflict")
		activity.Set("timezone", "")
		if err := app.Save(activity); err != nil {
			t.Fatal(err)
		}
		if got := activity.GetString("timezone"); got != "Asia/Tokyo" {
			t.Fatalf("timezone = %q, want the trip's", got)
		}

		expectStatus(t, mustSync(t, app, trip.Id, owner, removeActivity)[0], "applied")
	})

	t.Run("is a conflict when someone changed the record", func(t *testing.T) {
		mustSync(t, app, trip.Id, owner, createExpenseChange(expenseId))
		expense, _ := app.FindRecordById("trip_expenses", expenseId)
		expense.Set("name", "Airport taxi")
		if err := app.Save(expense); err != nil {
			t.Fatal(err)
		}

		results := mustSync(t, app, trip.Id, owner, remove)
		expectStatus(t, results[0], "conflict")
		if len(results[0].Conflicts) != 1 || results[0].Conflicts[0].Field != "name" {
			t.Errorf("conflicts = %+v, want one for name", results[0].Conflicts)
		}
		if got := countExpenses(t, app); got != 1 {
			t.Errorf("there are %d expenses, want the record kept", got)
		}
	})
}

func TestSyncTripNotes(t *testing.T) {
	app, owner, trip := syncFixture(t)

	results := mustSync(t, app, trip.Id, owner, updateChange("trips", trip.Id, map[string]any{
		"notes": change("", "Bring adapters"),
	}))
	expectStatus(t, results[0], "applied")

	reloaded, _ := app.FindRecordById("trips", trip.Id)
	if got := reloaded.GetString("notes"); got != "Bring adapters" {
		t.Errorf("notes = %q", got)
	}

	// Notes are one field, so a second device editing from the old text conflicts
	results = mustSync(t, app, trip.Id, owner, updateChange("trips", trip.Id, map[string]any{
		"notes": change("", "Pack light"),
	}))
	expectStatus(t, results[0], "conflict")
	if got := results[0].Conflicts[0].Theirs; got != "Bring adapters" {
		t.Errorf("theirs = %v", got)
	}
}

func TestSyncListEntries(t *testing.T) {
	app, owner, trip := syncFixture(t)
	entry := func(id string, data map[string]any) map[string]any {
		return map[string]any{"id": "op-" + id, "collection": "trip_list_items", "recordId": id, "action": "create", "data": data}
	}
	const socks, museum, activity = "item00000000001", "item00000000002", "act000000000001"
	results := mustSync(t, app, trip.Id, owner,
		entry(socks, map[string]any{"kind": "packing", "name": "Socks", "quantity": 5, "position": 1}),
		entry(museum, map[string]any{"kind": "idea", "name": "Tile museum", "position": 2}),
		map[string]any{"id": "op-activity", "collection": "activities", "recordId": activity, "action": "create",
			"data": map[string]any{"name": "Tile museum", "address": "Lisbon", "startDate": "2026-06-02 09:00:00.000Z"}},
		updateChange("trip_list_items", museum, map[string]any{"activity": change("", activity)}),
	)
	for _, result := range results {
		expectStatus(t, result, "applied")
	}

	// Two people ticked and renamed the same entry: both changes are kept
	expectStatus(t, mustSync(t, app, trip.Id, owner,
		updateChange("trip_list_items", socks, map[string]any{"name": change("Socks", "Warm socks")}))[0], "applied")
	expectStatus(t, mustSync(t, app, trip.Id, owner,
		updateChange("trip_list_items", socks, map[string]any{"done": change(false, true)}))[0], "applied")
	record, err := app.FindRecordById("trip_list_items", socks)
	if err != nil {
		t.Fatal(err)
	}
	if !record.GetBool("done") || record.GetString("name") != "Warm socks" || record.GetInt("quantity") != 5 {
		t.Errorf("entry = %v", record.PublicExport())
	}

	// Without its activity it is an idea again
	planned, err := app.FindRecordById("activities", activity)
	if err != nil {
		t.Fatal(err)
	}
	if err := app.Delete(planned); err != nil {
		t.Fatal(err)
	}
	idea, err := app.FindRecordById("trip_list_items", museum)
	if err != nil {
		t.Fatal("the idea went with its activity:", err)
	}
	if got := idea.GetString("activity"); got != "" {
		t.Errorf("activity = %q after it was deleted", got)
	}
}

func TestSyncRejectsChangesItMustNotMake(t *testing.T) {
	app, owner, trip := syncFixture(t)
	mustSync(t, app, trip.Id, owner, createExpenseChange(expenseId))

	other := testutil.CreateTrip(t, app, owner, map[string]any{"name": "Other trip"})
	foreignExpense := testutil.CreateRecord(t, app, "trip_expenses", map[string]any{"name": "Elsewhere", "trip": other.Id})
	foreignActivity := testutil.CreateRecord(t, app, "activities", map[string]any{
		"name": "Elsewhere", "address": "Somewhere", "startDate": "2026-06-02 09:00:00.000Z", "trip": other.Id})
	foreignAttachment := testutil.CreateRecord(t, app, "trip_attachments", map[string]any{"name": "a.pdf", "trip": other.Id})

	cases := map[string]map[string]any{
		"another collection": {"id": "x", "collection": "users", "recordId": owner.Id, "action": "update",
			"fields": map[string]any{"name": change("", "x")}},
		"a trip field other than the notes": updateChange("trips", trip.Id, map[string]any{"name": change("Test Trip", "Renamed")}),
		"another trip's notes":              updateChange("trips", other.Id, map[string]any{"notes": change("", "x")}),
		"moving a record to another trip":   updateChange("trip_expenses", expenseId, map[string]any{"trip": change(trip.Id, other.Id)}),
		"a file field": {"id": "x", "collection": "transportations", "recordId": "flt000000000009", "action": "create",
			"data": map[string]any{"type": "flight", "attachments": []string{"a.pdf"}}},
		"an unknown field": updateChange("trip_expenses", expenseId, map[string]any{"nope": change("", "x")}),
		"a record of another trip": updateChange("trip_expenses", foreignExpense.Id, map[string]any{
			"name": change("Elsewhere", "Mine now")}),
		"creating over a record of another trip": createExpenseChange(foreignExpense.Id),
		"deleting a record of another trip": {"id": "x", "collection": "trip_expenses", "recordId": foreignExpense.Id,
			"action": "delete", "seen": map[string]any{}},
		"an attachment of another trip": updateChange("trip_expenses", expenseId, map[string]any{
			"attachmentReferences": change([]string{}, []string{foreignAttachment.Id})}),
		"an invalid record": {"id": "x", "collection": "trip_expenses", "recordId": "exp000000000002", "action": "create",
			"data": map[string]any{"category": "food"}},
		"an idea planned as an activity of another trip": {"id": "x", "collection": "trip_list_items", "recordId": "item00000000009",
			"action": "create", "data": map[string]any{"kind": "idea", "name": "Museum", "activity": foreignActivity.Id}},
		"an unknown kind of list": {"id": "x", "collection": "trip_list_items", "recordId": "item00000000009",
			"action": "create", "data": map[string]any{"kind": "wishes", "name": "Museum"}},
		"an unknown action": {"id": "x", "collection": "trip_expenses", "recordId": expenseId, "action": "merge"},
	}

	for name, bad := range cases {
		t.Run(name, func(t *testing.T) {
			results := mustSync(t, app, trip.Id, owner, bad)
			expectStatus(t, results[0], "rejected")
			t.Log(results[0].Message)
		})
	}

	foreign, _ := app.FindRecordById("trip_expenses", foreignExpense.Id)
	if foreign.GetString("name") != "Elsewhere" || foreign.GetString("trip") != other.Id {
		t.Errorf("the other trip's expense was changed: %v", foreign.PublicExport())
	}
	mine, _ := app.FindRecordById("trip_expenses", expenseId)
	if len(mine.GetStringSlice("attachmentReferences")) != 0 || mine.GetString("trip") != trip.Id {
		t.Errorf("the expense was changed: %v", mine.PublicExport())
	}
}

func TestSyncSaysWhyARecordIsNotValid(t *testing.T) {
	app, owner, trip := syncFixture(t)

	results := mustSync(t, app, trip.Id, owner, map[string]any{
		"id": "x", "collection": "trip_expenses", "recordId": "exp000000000002", "action": "create",
		"data": map[string]any{"category": "food"},
	})
	expectStatus(t, results[0], "rejected")
	// Readable, without collection names or record ids
	if got := results[0].Message; got != "name: cannot be blank" {
		t.Errorf("message = %q", got)
	}
}

func TestFindInTripReportsDatabaseErrors(t *testing.T) {
	app, _, trip := syncFixture(t)

	expenses, err := app.FindCollectionByNameOrId("trip_expenses")
	if err != nil {
		t.Fatal(err)
	}
	if record, err := routes.FindInTrip(app, expenses, trip.Id, "exp000000000404"); record != nil || err != nil {
		t.Errorf("a missing record: got %v, %v, want nil, nil", record, err)
	}

	// A collection without a table, so the query fails the way a database
	// error does. That must not count as "not found": a delete would then
	// answer applied without deleting anything.
	ghost := core.NewBaseCollection("ghost_records")
	if record, err := routes.FindInTrip(app, ghost, trip.Id, "exp000000000404"); record != nil || err == nil {
		t.Errorf("a database error: got %v, %v, want an error", record, err)
	}
}

func TestSyncARejectedChangeDoesNotStopTheOthers(t *testing.T) {
	app, owner, trip := syncFixture(t)

	results := mustSync(t, app, trip.Id, owner,
		map[string]any{"id": "bad", "collection": "users", "recordId": owner.Id, "action": "delete"},
		createExpenseChange(expenseId),
	)
	expectStatus(t, results[0], "rejected")
	expectStatus(t, results[1], "applied")
}

func TestSyncRequiresEditAccess(t *testing.T) {
	app := testutil.NewApp(t)
	owner := testutil.CreateUser(t, app, "owner@example.com")
	collaborator := testutil.CreateUser(t, app, "collaborator@example.com")
	stranger := testutil.CreateUser(t, app, "stranger@example.com")
	testutil.CreateRecord(t, app, "traveller_profiles", map[string]any{
		"email": "traveller@example.com", "legalName": "Trip Traveller", "ownerId": owner.Id,
	})
	traveller := testutil.CreateUser(t, app, "traveller@example.com")
	profile, err := app.FindFirstRecordByData("traveller_profiles", "email", "traveller@example.com")
	if err != nil {
		t.Fatal(err)
	}
	trip := testutil.CreateTrip(t, app, owner, map[string]any{
		"collaborators": []string{collaborator.Id},
		"travellers":    []string{profile.Id},
	})
	testutil.NewClient(t, app)

	// A user without access is still signed in, so the answer must not be a
	// 401, which clients take as a session that ended
	refused := map[string]struct {
		user   *core.Record
		status int
	}{
		"a stranger":                    {stranger, http.StatusForbidden},
		"a traveller who can only read": {traveller, http.StatusForbidden},
		"anonymous":                     {nil, http.StatusUnauthorized},
	}
	for name, tc := range refused {
		t.Run(name, func(t *testing.T) {
			status, _ := postSync(t, app, trip.Id, tc.user, createExpenseChange(expenseId))
			if status != tc.status {
				t.Errorf("status = %d, want %d", status, tc.status)
			}
			if got := countExpenses(t, app); got != 0 {
				t.Errorf("there are %d expenses, want none", got)
			}
		})
	}

	t.Run("a collaborator", func(t *testing.T) {
		results := mustSync(t, app, trip.Id, collaborator, createExpenseChange(expenseId))
		expectStatus(t, results[0], "applied")
	})
}

func TestSyncTravellerTicksOnlyTheirOwnListEntries(t *testing.T) {
	app := testutil.NewApp(t)
	owner := testutil.CreateUser(t, app, "owner@example.com")
	profile := func(email string) string {
		return testutil.CreateRecord(t, app, "traveller_profiles", map[string]any{
			"email": email, "legalName": email, "ownerId": owner.Id,
		}).Id
	}
	theirs, kid := profile("traveller@example.com"), profile("kid@example.com")
	traveller := testutil.CreateUser(t, app, "traveller@example.com")
	trip := testutil.CreateTrip(t, app, owner, map[string]any{"travellers": []string{theirs, kid}})
	other := testutil.CreateTrip(t, app, owner, map[string]any{"travellers": []string{theirs}})
	entry := func(trip *core.Record, person string) string {
		return testutil.CreateRecord(t, app, "trip_list_items", map[string]any{
			"trip": trip.Id, "kind": "packing", "name": "Socks", "traveller": person,
		}).Id
	}
	mine, elsewhere := entry(trip, theirs), entry(other, theirs)
	tick := func(id string) map[string]any {
		return updateChange("trip_list_items", id, map[string]any{"done": change(false, true)})
	}

	results := mustSync(t, app, trip.Id, traveller, tick(mine))
	expectStatus(t, results[0], "applied")
	if results[0].Record["done"] != true {
		t.Errorf("record = %v", results[0].Record)
	}
	// Sent again after a lost answer, and for an entry that was deleted meanwhile
	expectStatus(t, mustSync(t, app, trip.Id, traveller, tick(mine))[0], "applied")
	expectStatus(t, mustSync(t, app, trip.Id, traveller, tick("item00000000009"))[0], "applied")

	refused := map[string]map[string]any{
		"someone else's entry":               tick(entry(trip, kid)),
		"a shared entry":                     tick(entry(trip, "")),
		"an entry of theirs on another trip": tick(elsewhere),
		"the name along with the tick": updateChange("trip_list_items", mine, map[string]any{
			"done": change(true, false), "name": change("Socks", "Hats")}),
		"the name":             updateChange("trip_list_items", mine, map[string]any{"name": change("Socks", "Hats")}),
		"deleting it":          {"id": "x", "collection": "trip_list_items", "recordId": mine, "action": "delete", "seen": map[string]any{}},
		"a new entry":          {"id": "x", "collection": "trip_list_items", "recordId": "item00000000008", "action": "create", "data": map[string]any{"kind": "packing", "name": "Hat", "traveller": theirs}},
		"an entry made ticked": {"id": "x", "collection": "trip_list_items", "recordId": "item00000000008", "action": "create", "data": map[string]any{"kind": "packing", "name": "Hat"}, "fields": map[string]any{"done": change(false, true)}},
		"the notes":            updateChange("trips", trip.Id, map[string]any{"notes": change("", "x")}),
		"an expense":           createExpenseChange(expenseId),
	}
	for name, bad := range refused {
		t.Run(name, func(t *testing.T) {
			// On its own it may be refused outright; next to a tick that is
			// allowed it must not slip through
			if status, results := postSync(t, app, trip.Id, traveller, bad); status != http.StatusForbidden && (status != http.StatusOK || results[0].Status != "rejected") {
				t.Errorf("alone: %d %v", status, results)
			}
			results := mustSync(t, app, trip.Id, traveller, bad, tick(mine))
			expectStatus(t, results[0], "rejected")
			if results[0].Record != nil {
				t.Errorf("the refusal shows the record: %v", results[0].Record)
			}
			expectStatus(t, results[1], "applied")
		})
	}

	items, err := app.FindAllRecords("trip_list_items")
	if err != nil {
		t.Fatal(err)
	}
	for _, item := range items {
		if item.GetBool("done") != (item.Id == mine) || item.GetString("name") != "Socks" {
			t.Errorf("entry %s is %v", item.Id, item.PublicExport())
		}
	}
	if len(items) != 4 || countExpenses(t, app) != 0 {
		t.Errorf("got %d entries and %d expenses, want 4 and none", len(items), countExpenses(t, app))
	}
	if reloaded, _ := app.FindRecordById("trips", trip.Id); reloaded.GetString("notes") != "" {
		t.Errorf("notes = %q", reloaded.GetString("notes"))
	}
}

func TestSyncRejectsTooManyChanges(t *testing.T) {
	app, owner, trip := syncFixture(t)

	changes := make([]map[string]any, 101)
	for i := range changes {
		changes[i] = createExpenseChange(expenseId)
	}
	status, _ := postSync(t, app, trip.Id, owner, changes...)
	if status != http.StatusBadRequest {
		t.Errorf("status = %d, want 400", status)
	}
}

// A change made offline before an administrator merged two profiles names, as
// what it saw and as what it saved, a profile that is gone.
func TestSyncAfterATravellerMerge(t *testing.T) {
	app := testutil.NewApp(t)
	owner := testutil.CreateUser(t, app, "owner@example.com")
	profile := func(email string) string {
		return testutil.CreateRecord(t, app, "traveller_profiles", map[string]any{
			"email": email, "legalName": email, "ownerId": owner.Id,
		}).Id
	}
	kept, removed, other := profile("kept@example.com"), profile("removed@example.com"), profile("other@example.com")
	trip := testutil.CreateTrip(t, app, owner, map[string]any{"travellers": []string{kept, removed, other}})
	share := func(id string, amount float64) map[string]any {
		return map[string]any{"travellerId": id, "amount": amount}
	}
	seen := []any{share(kept, 10), share(removed, 20)}
	activity := func(name string) string {
		return testutil.CreateRecord(t, app, "activities", map[string]any{
			"trip": trip.Id, "name": name, "address": "Somewhere", "startDate": "2026-06-02 09:00:00.000Z", "travellers": []string{removed},
		}).Id
	}
	edited, deleted := activity("Tour"), activity("Museum")
	packed := testutil.CreateRecord(t, app, "trip_list_items", map[string]any{
		"trip": trip.Id, "kind": "packing", "name": "Socks", "traveller": removed,
	}).Id
	testutil.CreateRecord(t, app, "trip_expenses", map[string]any{
		"id": expenseId, "trip": trip.Id, "name": "Dinner", "cost": map[string]any{"value": 30, "currency": "EUR"}, "splits": seen,
	})

	plan, err := travellers.PlanMerge(app, kept, []string{removed})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := travellers.Merge(app, kept, []string{removed}, plan.Version); err != nil {
		t.Fatal(err)
	}

	results := mustSync(t, app, trip.Id, owner,
		map[string]any{
			"id": "shares", "collection": "trip_expenses", "recordId": expenseId, "action": "update",
			"fields": map[string]any{"splits": map[string]any{"old": seen, "new": []any{share(kept, 5), share(removed, 15), share(other, 10)}}},
		},
		map[string]any{
			"id": "booking", "collection": "activities", "recordId": edited, "action": "update",
			"fields": map[string]any{
				"travellers": map[string]any{"old": []string{removed}, "new": []string{removed, other}}, "bookedBy": change("", removed),
			},
		},
		map[string]any{
			"id": "packing", "collection": "trip_list_items", "recordId": packed, "action": "update",
			"fields": map[string]any{"traveller": change(removed, other)},
		},
		map[string]any{
			"id": "packing for them", "collection": "trip_list_items", "recordId": "item00000000009", "action": "create",
			"data": map[string]any{"kind": "packing", "name": "Hat", "traveller": removed},
		},
		map[string]any{
			"id": "deletion", "collection": "activities", "recordId": deleted, "action": "delete",
			"seen": map[string]any{"name": "Museum", "travellers": []string{removed}},
		},
		map[string]any{
			"id": "new", "collection": "activities", "recordId": "act000000000009", "action": "create",
			"data": map[string]any{
				"name": "New", "address": "Somewhere", "startDate": "2026-06-02 09:00:00.000Z", "travellers": []string{removed},
			},
		},
	)
	for _, result := range results {
		expectStatus(t, result, "applied")
	}

	expense, err := app.FindRecordById("trip_expenses", expenseId)
	if err != nil {
		t.Fatal(err)
	}
	want, _ := json.Marshal([]any{share(kept, 20), share(other, 10)})
	if got := expense.GetString("splits"); got != string(want) {
		t.Errorf("shares = %s, want %s", got, want)
	}
	for id, want := range map[string]string{packed: other, "item00000000009": kept} {
		record, err := app.FindRecordById("trip_list_items", id)
		if err != nil {
			t.Fatal(err)
		}
		if got := record.GetString("traveller"); got != want {
			t.Errorf("traveller of %s = %s, want %s", id, got, want)
		}
	}
	if booked, err := app.FindRecordById("activities", edited); err != nil || booked.GetString("bookedBy") != kept {
		t.Errorf("booked by %q, error %v, want the kept profile", booked.GetString("bookedBy"), err)
	}
	for id, want := range map[string]string{edited: kept + "," + other, "act000000000009": kept} {
		record, err := app.FindRecordById("activities", id)
		if err != nil {
			t.Fatal(err)
		}
		if got := strings.Join(record.GetStringSlice("travellers"), ","); got != want {
			t.Errorf("travellers of %s = %s, want %s", id, got, want)
		}
	}
}

func TestSyncJournal(t *testing.T) {
	app := testutil.NewApp(t)
	owner := testutil.CreateUser(t, app, "owner@example.com")
	stranger := testutil.CreateUser(t, app, "stranger@example.com")
	profile := testutil.CreateRecord(t, app, "traveller_profiles", map[string]any{
		"email": "traveller@example.com", "legalName": "Tia", "ownerId": owner.Id,
	})
	traveller := testutil.CreateUser(t, app, "traveller@example.com")
	trip := testutil.CreateTrip(t, app, owner, map[string]any{"travellers": []string{profile.Id}})
	other := testutil.CreateTrip(t, app, owner, map[string]any{})
	const day = "2026-06-02 00:00:00.000Z"
	write := func(id string, data map[string]any) map[string]any {
		data["day"], data["text"] = day, "Best ramen"
		return map[string]any{"id": "op-" + id, "collection": "trip_journal", "recordId": id, "action": "create", "data": data}
	}
	edit := func(id string) map[string]any {
		return updateChange("trip_journal", id, map[string]any{"text": change("Best ramen", "Best ramen ever")})
	}
	remove := func(id string) map[string]any {
		return map[string]any{"id": "x", "collection": "trip_journal", "recordId": id, "action": "delete", "seen": map[string]any{}}
	}
	const theirs, owners = "note00000000001", "note00000000002"

	// A traveller who may not edit the trip writes, whoever the change says it is by
	results := mustSync(t, app, trip.Id, traveller, write(theirs, map[string]any{"author": owner.Id}))
	expectStatus(t, results[0], "applied")
	if results[0].Record["author"] != traveller.Id {
		t.Errorf("the note is by %v", results[0].Record["author"])
	}
	expectStatus(t, mustSync(t, app, trip.Id, traveller, write(theirs, map[string]any{}))[0], "applied")
	expectStatus(t, mustSync(t, app, trip.Id, owner, write(owners, map[string]any{}))[0], "applied")
	expectStatus(t, mustSync(t, app, trip.Id, traveller, edit(theirs))[0], "applied")

	expectStatus(t, mustSync(t, app, trip.Id, owner, edit(theirs))[0], "rejected")
	for name, bad := range map[string]map[string]any{
		"changing someone else's note": edit(owners),
		"deleting someone else's note": remove(owners),
		"giving a note away":           updateChange("trip_journal", theirs, map[string]any{"author": change(traveller.Id, owner.Id)}),
		"choosing the name":            updateChange("trip_journal", theirs, map[string]any{"authorName": change("", "Forged")}),
		"an expense":                   createExpenseChange(expenseId),
		"the trip's notes":             updateChange("trips", trip.Id, map[string]any{"notes": change("", "x")}),
	} {
		t.Run(name, func(t *testing.T) {
			results := mustSync(t, app, trip.Id, traveller, bad, edit(theirs))
			expectStatus(t, results[0], "rejected")
			expectStatus(t, results[1], "applied")
		})
	}

	if status, _ := postSync(t, app, trip.Id, stranger, write("note00000000003", map[string]any{})); status != http.StatusForbidden {
		t.Errorf("a stranger: %d", status)
	}
	if status, _ := postSync(t, app, other.Id, traveller, write("note00000000003", map[string]any{})); status != http.StatusForbidden {
		t.Errorf("another trip: %d", status)
	}
	expectStatus(t, mustSync(t, app, other.Id, owner, remove(theirs))[0], "rejected")

	// Deleted by the owner while the author was changing it
	expectStatus(t, mustSync(t, app, trip.Id, owner, remove(theirs))[0], "applied")
	gone := mustSync(t, app, trip.Id, traveller, edit(theirs))[0]
	expectStatus(t, gone, "conflict")
	if !gone.Deleted {
		t.Error("the note is not reported as deleted")
	}
	expectStatus(t, mustSync(t, app, trip.Id, traveller, write(theirs, map[string]any{}), remove(theirs))[1], "applied")
}
