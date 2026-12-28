package travellers_test

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"

	"backend/access"
	"backend/passports"
	"backend/testutil"
	"backend/travellers"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tests"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/filesystem"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/router"
)

func TestMain(m *testing.M) { testutil.Main(m) }

// world is an instance on which Ada has two profiles. Ada's own has her
// account's email; Bob made the other for a trip of his, with her work email.
type world struct {
	t                           *testing.T
	app                         *tests.TestApp
	ada, bob, carol, adaWork    *core.Record
	kept, copy, kid             *core.Record
	shared, bobs                *core.Record
	flight, hotel, tour, packed *core.Record
	sharedExpense, bobsExpense  *core.Record
}

func newWorld(t *testing.T) *world {
	app := testutil.NewApp(t)
	w := &world{t: t, app: app}
	w.ada = testutil.CreateUser(t, app, "ada@example.com")
	w.adaWork = testutil.CreateUser(t, app, "ada@work.example.com")
	w.bob = testutil.CreateUser(t, app, "bob@example.com")
	w.carol = testutil.CreateUser(t, app, "carol@example.com")

	w.kept = w.create("traveller_profiles", map[string]any{
		"email": "ada@example.com", "legalName": "Ada Lovelace", "ownerId": w.ada.Id,
		"passports": []passports.Passport{{Id: "passport1", Number: "X123", IssuingCountry: "GB"}},
	})
	document, err := filesystem.NewFileFromBytes([]byte("a passport scan"), "scan.txt")
	if err != nil {
		t.Fatal(err)
	}
	w.copy = w.create("traveller_profiles", map[string]any{
		"email": "ada@work.example.com", "legalName": "A. Lovelace", "ownerId": w.bob.Id, "managers": []string{w.carol.Id},
		"passports": []passports.Passport{
			{Id: "passport1", Number: "X 123", ExpiryDate: "2030-01-02"}, {Id: "passport2", Number: "Y999"},
		},
		"additionalFields": []map[string]any{{"key": "nexus", "label": "NEXUS ID", "value": "55"}},
		"attachments":      []any{document},
	})
	w.kid = w.create("traveller_profiles", map[string]any{
		"email": "kid@example.com", "legalName": "Kid", "ownerId": w.ada.Id,
	})

	w.shared = testutil.CreateTrip(t, app, w.ada, map[string]any{
		"name": "Shared", "collaborators": []string{w.bob.Id}, "travellers": []string{w.kid.Id, w.copy.Id, w.kept.Id},
	})
	w.bobs = testutil.CreateTrip(t, app, w.bob, map[string]any{"name": "Bob's", "travellers": []string{w.copy.Id}})

	both := []string{w.kept.Id, w.copy.Id}
	w.flight = w.create("transportations", map[string]any{
		"trip": w.shared.Id, "type": "flight", "origin": "LIS", "destination": "LHR", "travellers": both, "bookedBy": w.copy.Id,
		"departureTime": "2026-06-01 09:00:00.000Z", "arrivalTime": "2026-06-01 12:00:00.000Z",
	})
	w.hotel = w.create("lodgings", map[string]any{
		"trip": w.bobs.Id, "type": "hotel", "name": "Inn", "address": "Somewhere", "travellers": []string{w.copy.Id},
		"startDate": "2026-06-01 15:00:00.000Z", "endDate": "2026-06-03 10:00:00.000Z",
	})
	w.tour = w.create("activities", map[string]any{
		"trip": w.shared.Id, "name": "Tour", "address": "Somewhere", "startDate": "2026-06-02 09:00:00.000Z",
		"travellers": []string{w.kid.Id},
	})

	w.packed = w.create("trip_list_items", map[string]any{
		"trip": w.shared.Id, "kind": "packing", "name": "Socks", "traveller": w.copy.Id,
	})

	w.sharedExpense = w.create("trip_expenses", map[string]any{
		"trip": w.shared.Id, "name": "Dinner", "cost": map[string]any{"value": 100, "currency": "EUR"},
		"splits": []map[string]any{
			{"travellerId": w.kept.Id, "amount": 33.34}, {"travellerId": w.kid.Id, "amount": 33.33}, {"travellerId": w.copy.Id, "amount": 33.33},
		},
	})
	w.bobsExpense = w.create("trip_expenses", map[string]any{
		"trip": w.bobs.Id, "name": "Taxi", "cost": map[string]any{"value": 20, "currency": "EUR"}, "paidBy": w.copy.Id,
		"splits": []map[string]any{{"travellerId": w.copy.Id, "amount": 20}},
	})
	return w
}

func (w *world) create(collection string, fields map[string]any) *core.Record {
	w.t.Helper()
	return testutil.CreateRecord(w.t, w.app, collection, fields)
}

func (w *world) reload(record *core.Record) *core.Record {
	w.t.Helper()
	fresh, err := w.app.FindRecordById(record.Collection(), record.Id)
	if err != nil {
		w.t.Fatal(err)
	}
	return fresh
}

func (w *world) travellersOf(record *core.Record) []string {
	w.t.Helper()
	return w.reload(record).GetStringSlice("travellers")
}

func (w *world) splits(expense *core.Record) map[string]float64 {
	w.t.Helper()
	var list []struct {
		TravellerId string  `json:"travellerId"`
		Amount      float64 `json:"amount"`
	}
	if err := w.reload(expense).UnmarshalJSONField("splits", &list); err != nil {
		w.t.Fatal(err)
	}
	found := map[string]float64{}
	for _, split := range list {
		if _, twice := found[split.TravellerId]; twice {
			w.t.Errorf("%s has two shares in %s", split.TravellerId, expense.GetString("name"))
		}
		found[split.TravellerId] = split.Amount
	}
	return found
}

func (w *world) merge(keep *core.Record, remove ...*core.Record) *travellers.MergePlan {
	w.t.Helper()
	ids := []string{}
	for _, profile := range remove {
		ids = append(ids, profile.Id)
	}
	plan, err := travellers.PlanMerge(w.app, keep.Id, ids)
	if err != nil {
		w.t.Fatal(err)
	}
	if _, err := travellers.Merge(w.app, keep.Id, ids, plan.Version); err != nil {
		w.t.Fatal(err)
	}
	return plan
}

// visible lists what a user can read through the API rules.
func (w *world) visible(user *core.Record, collection string) []string {
	w.t.Helper()
	records, err := access.Find(w.app, user, collection, access.Query{})
	if err != nil {
		w.t.Fatal(err)
	}
	ids := []string{}
	for _, record := range records {
		ids = append(ids, record.Id)
	}
	slices.Sort(ids)
	return ids
}

func status(err error) int {
	var known *router.ApiError
	if errors.As(err, &known) {
		return known.Status
	}
	return 0
}

// mentions reports whether any record still holds the id, in any field.
func (w *world) mentions(id string) []string {
	w.t.Helper()
	collections, err := w.app.FindAllCollections()
	if err != nil {
		w.t.Fatal(err)
	}
	found := []string{}
	for _, collection := range collections {
		if collection.IsView() || strings.HasPrefix(collection.Name, "_") || collection.Name == "merged_travellers" ||
			collection.Name == "airports" || collection.Name == "places" || collection.Name == "airlines" {
			continue
		}
		records, err := w.app.FindAllRecords(collection)
		if err != nil {
			w.t.Fatal(err)
		}
		for _, record := range records {
			encoded, _ := json.Marshal(record.FieldsData())
			if strings.Contains(string(encoded), id) {
				found = append(found, collection.Name+"/"+record.Id)
			}
		}
	}
	return found
}

func TestMergeMovesEveryReference(t *testing.T) {
	w := newWorld(t)
	before := w.reload(w.shared)
	plan := w.merge(w.kept, w.copy)

	if got := w.mentions(w.copy.Id); len(got) != 0 {
		t.Errorf("still mention the removed profile: %v", got)
	}
	if got, want := w.travellersOf(w.shared), []string{w.kid.Id, w.kept.Id}; !reflect.DeepEqual(got, want) {
		t.Errorf("shared trip travellers = %v, want each once, %v", got, want)
	}
	for _, record := range []*core.Record{w.bobs, w.flight, w.hotel} {
		if got := w.travellersOf(record); !reflect.DeepEqual(got, []string{w.kept.Id}) {
			t.Errorf("%s travellers = %v, want the kept profile", record.Collection().Name, got)
		}
	}
	if got := w.travellersOf(w.tour); !reflect.DeepEqual(got, []string{w.kid.Id}) {
		t.Errorf("a booking without the profile has travellers %v", got)
	}
	if got := w.reload(w.flight).GetString("bookedBy"); got != w.kept.Id {
		t.Errorf("the flight is booked by %q, want the kept profile", got)
	}
	if got := w.reload(w.bobsExpense).GetString("paidBy"); got != w.kept.Id {
		t.Errorf("the taxi is paid by %q, want the kept profile", got)
	}
	if got := w.reload(w.packed).GetString("traveller"); got != w.kept.Id {
		t.Errorf("the packing entry is for %q, want the kept profile", got)
	}

	if got, want := w.splits(w.sharedExpense), map[string]float64{w.kept.Id: 66.67, w.kid.Id: 33.33}; !reflect.DeepEqual(got, want) {
		t.Errorf("shares = %v, want %v", got, want)
	}
	if got, want := w.splits(w.bobsExpense), map[string]float64{w.kept.Id: 20}; !reflect.DeepEqual(got, want) {
		t.Errorf("shares = %v, want %v", got, want)
	}

	after := w.reload(w.shared)
	for _, field := range []string{"startDate", "endDate", "startDay", "endDay", "daysSource", "destinations"} {
		if before.GetString(field) != after.GetString(field) {
			t.Errorf("the trip's %s changed from %q to %q", field, before.GetString(field), after.GetString(field))
		}
	}
	if len(plan.Trips) != 2 || plan.Bookings != 2 || plan.Expenses != 2 || plan.CombinedShares != 1 {
		t.Errorf("plan says %d trips, %d bookings, %d expenses, %d combined", len(plan.Trips), plan.Bookings, plan.Expenses, plan.CombinedShares)
	}
}

func TestMergeCombinesTheProfiles(t *testing.T) {
	w := newWorld(t)
	files, err := w.app.NewFilesystem()
	if err != nil {
		t.Fatal(err)
	}
	defer files.Close()
	oldFile := w.copy.BaseFilesPath() + "/" + w.copy.GetStringSlice("attachments")[0]

	w.merge(w.kept, w.copy)
	merged := w.reload(w.kept)

	if merged.GetString("legalName") != "Ada Lovelace" || merged.GetString("email") != "ada@example.com" {
		t.Errorf("name and email = %q, %q, want the kept profile's", merged.GetString("legalName"), merged.GetString("email"))
	}
	if merged.GetString("ownerId") != w.ada.Id {
		t.Errorf("owner = %s, want it unchanged", merged.GetString("ownerId"))
	}
	if got := merged.GetStringSlice("managers"); len(got) != 2 || !slices.Contains(got, w.bob.Id) || !slices.Contains(got, w.carol.Id) {
		t.Errorf("managers = %v, want the other profile's owner and manager", got)
	}
	var list []passports.Passport
	_ = merged.UnmarshalJSONField("passports", &list)
	want := []passports.Passport{
		{Id: "passport1", Number: "X123", IssuingCountry: "GB", ExpiryDate: "2030-01-02"}, {Id: "passport2", Number: "Y999"},
	}
	if !reflect.DeepEqual(list, want) {
		t.Errorf("passports = %+v, want %+v", list, want)
	}
	if !strings.Contains(merged.GetString("additionalFields"), `"55"`) {
		t.Errorf("additional fields = %s, want the NEXUS ID", merged.GetString("additionalFields"))
	}

	documents := merged.GetStringSlice("attachments")
	if len(documents) != 1 {
		t.Fatalf("documents = %v, want 1", documents)
	}
	reader, err := files.GetReader(merged.BaseFilesPath() + "/" + documents[0])
	if err != nil {
		t.Fatal(err)
	}
	defer reader.Close()
	if content, _ := io.ReadAll(reader); string(content) != "a passport scan" {
		t.Errorf("the document holds %q", content)
	}
	// PocketBase removes the files of a deleted record in the background
	for deadline := time.Now().Add(5 * time.Second); ; time.Sleep(20 * time.Millisecond) {
		if exists, _ := files.Exists(oldFile); !exists {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("the removed profile's file is still stored")
		}
	}
}

// The preview has to say exactly what the API rules then do.
func TestMergePlanNamesEveryAccessChange(t *testing.T) {
	w := newWorld(t)
	users := []*core.Record{w.ada, w.adaWork, w.bob, w.carol}
	tripsBefore, profilesBefore := map[string][]string{}, map[string][]string{}
	for _, user := range users {
		tripsBefore[user.Id], profilesBefore[user.Id] = w.visible(user, "trips"), w.visible(user, "traveller_profiles")
	}

	plan := w.merge(w.kept, w.copy)
	planned := map[string]travellers.AccessChange{}
	for _, change := range plan.Access {
		planned[change.User.Id] = change
	}

	names := func(items []travellers.Item) []string {
		ids := []string{}
		for _, item := range items {
			ids = append(ids, item.Id)
		}
		slices.Sort(ids)
		return ids
	}
	missing := func(from, in []string) []string {
		ids := []string{}
		for _, id := range from {
			if !slices.Contains(in, id) {
				ids = append(ids, id)
			}
		}
		return ids
	}
	for _, user := range users {
		change, email := planned[user.Id], user.GetString("email")
		trips, profiles := w.visible(user, "trips"), w.visible(user, "traveller_profiles")
		if got, want := names(change.GainsTrips), missing(trips, tripsBefore[user.Id]); !reflect.DeepEqual(got, want) {
			t.Errorf("%s: plan gains trips %v, really gained %v", email, got, want)
		}
		if got, want := names(change.LosesTrips), missing(tripsBefore[user.Id], trips); !reflect.DeepEqual(got, want) {
			t.Errorf("%s: plan loses trips %v, really lost %v", email, got, want)
		}
		seesMerged := slices.Contains(profiles, w.kept.Id)
		sees := []string{}
		for _, id := range []string{w.kept.Id, w.copy.Id} {
			if seesMerged && !slices.Contains(profilesBefore[user.Id], id) {
				sees = append(sees, id)
			}
		}
		slices.Sort(sees)
		if got := names(change.SeesProfiles); !reflect.DeepEqual(got, sees) {
			t.Errorf("%s: plan sees profiles %v, really %v", email, got, sees)
		}
		sawOne := slices.Contains(profilesBefore[user.Id], w.kept.Id) || slices.Contains(profilesBefore[user.Id], w.copy.Id)
		if got := change.LosesProfile; got != (sawOne && !seesMerged) {
			t.Errorf("%s: plan loses the profile %v, really %v", email, got, sawOne && !seesMerged)
		}
	}

	// and it is not all empty
	if got := planned[w.ada.Id]; len(got.GainsTrips) != 1 || len(got.SeesProfiles) != 1 {
		t.Errorf("Ada's change = %+v, want Bob's trip and the other profile", got)
	}
	if got := planned[w.adaWork.Id]; len(got.LosesTrips) != 2 || !got.LosesProfile {
		t.Errorf("the work account's change = %+v, want two lost trips and the profile", got)
	}
	if got := planned[w.bob.Id]; !got.BecomesManager || len(got.SeesProfiles) != 1 {
		t.Errorf("Bob's change = %+v, want him to become a manager", got)
	}
}

func TestMergeGivesAnOwnerlessProfileAnOwner(t *testing.T) {
	w := newWorld(t)
	nobodys := w.create("traveller_profiles", map[string]any{"email": "x@example.com", "legalName": "Nobody's"})

	plan := w.merge(nobodys, w.copy)

	if got := w.reload(nobodys).GetString("ownerId"); got != w.bob.Id {
		t.Errorf("owner = %q, want the other profile's owner", got)
	}
	for _, change := range plan.Access {
		if change.User.Id == w.bob.Id && !change.BecomesOwner {
			t.Error("the plan does not say that Bob becomes the owner")
		}
	}
}

func TestMergeSeveralProfiles(t *testing.T) {
	w := newWorld(t)
	w.merge(w.kept, w.copy, w.kid)

	if got := w.travellersOf(w.shared); !reflect.DeepEqual(got, []string{w.kept.Id}) {
		t.Errorf("travellers = %v, want only the kept profile", got)
	}
	if got, want := w.splits(w.sharedExpense), map[string]float64{w.kept.Id: 100}; !reflect.DeepEqual(got, want) {
		t.Errorf("shares = %v, want %v", got, want)
	}
}

func TestMergeRefusals(t *testing.T) {
	w := newWorld(t)
	for _, test := range []struct {
		name   string
		keep   string
		remove []string
		want   int
	}{
		{"nothing to merge", w.kept.Id, nil, http.StatusBadRequest},
		{"nothing to keep", "", []string{w.copy.Id}, http.StatusBadRequest},
		{"into itself", w.kept.Id, []string{w.kept.Id}, http.StatusBadRequest},
		{"the same one twice", w.kept.Id, []string{w.copy.Id, w.copy.Id}, http.StatusBadRequest},
		{"a missing profile to keep", "missing00000001", []string{w.copy.Id}, http.StatusNotFound},
		{"a missing profile to merge", w.kept.Id, []string{"missing00000001"}, http.StatusNotFound},
		{"too many", w.kept.Id, make([]string, 21), http.StatusBadRequest},
	} {
		if _, err := travellers.PlanMerge(w.app, test.keep, test.remove); status(err) != test.want {
			t.Errorf("%s: %v, want %d", test.name, err, test.want)
		}
	}
}

// What was confirmed is what happens: a change in between refuses the merge.
func TestMergeRefusesAnOutdatedPlan(t *testing.T) {
	w := newWorld(t)
	plan, err := travellers.PlanMerge(w.app, w.kept.Id, []string{w.copy.Id})
	if err != nil {
		t.Fatal(err)
	}
	testutil.CreateTrip(t, w.app, w.carol, map[string]any{"name": "Carol's", "travellers": []string{w.copy.Id}})

	if _, err := travellers.Merge(w.app, w.kept.Id, []string{w.copy.Id}, plan.Version); status(err) != http.StatusConflict {
		t.Errorf("merging with an outdated plan = %v, want 409", err)
	}
	if got := w.travellersOf(w.bobs); !reflect.DeepEqual(got, []string{w.copy.Id}) {
		t.Errorf("travellers = %v, want nothing changed", got)
	}
}

func TestAFailedMergeChangesNothing(t *testing.T) {
	w := newWorld(t)
	w.app.OnRecordDelete("traveller_profiles").BindFunc(func(e *core.RecordEvent) error { return errors.New("no") })
	plan, err := travellers.PlanMerge(w.app, w.kept.Id, []string{w.copy.Id})
	if err != nil {
		t.Fatal(err)
	}

	if _, err := travellers.Merge(w.app, w.kept.Id, []string{w.copy.Id}, plan.Version); status(err) != http.StatusInternalServerError {
		t.Fatalf("merge = %v, want 500", err)
	}

	if again, err := travellers.PlanMerge(w.app, w.kept.Id, []string{w.copy.Id}); err != nil || again.Version != plan.Version {
		t.Errorf("the plan differs after a failed merge (%v)", err)
	}
	files, _ := w.app.NewFilesystem()
	defer files.Close()
	if stored, _ := files.List(w.kept.BaseFilesPath() + "/"); len(stored) != 0 {
		t.Errorf("%d copied documents were left behind", len(stored))
	}
}

// A device that was offline, or a tab opened before the merge.
func TestLateSavesNameTheKeptProfile(t *testing.T) {
	w := newWorld(t)
	w.merge(w.copy, w.kid)
	w.merge(w.kept, w.copy)

	late := w.create("activities", map[string]any{
		"trip": w.shared.Id, "name": "Late", "address": "Somewhere", "startDate": "2026-06-02 09:00:00.000Z",
		"travellers": []string{w.kid.Id, w.copy.Id}, "bookedBy": w.copy.Id,
	})
	if got := w.reload(late).GetString("bookedBy"); got != w.kept.Id {
		t.Errorf("booked by %q, want the kept profile", got)
	}
	if got := w.travellersOf(late); !reflect.DeepEqual(got, []string{w.kept.Id}) {
		t.Errorf("travellers = %v, want the kept profile once", got)
	}

	expense := w.reload(w.bobsExpense)
	expense.Set("splits", []map[string]any{{"travellerId": w.copy.Id, "amount": 12.5}, {"travellerId": w.kept.Id, "amount": 7.5}})
	if err := w.app.Save(expense); err != nil {
		t.Fatal(err)
	}
	if got, want := w.splits(expense), map[string]float64{w.kept.Id: 20}; !reflect.DeepEqual(got, want) {
		t.Errorf("shares = %v, want %v", got, want)
	}
}

func (w *world) delete(profile *core.Record) (*travellers.DeletePlan, error) {
	w.t.Helper()
	plan, err := travellers.PlanDelete(w.app, profile.Id)
	if err != nil {
		w.t.Fatal(err)
	}
	return plan, travellers.Delete(w.app, profile.Id, plan.Version)
}

func TestDeleteIsRefusedWhileSharingAnExpense(t *testing.T) {
	w := newWorld(t)
	plan, err := w.delete(w.copy)
	if status(err) != http.StatusConflict {
		t.Fatalf("delete = %v, want 409", err)
	}
	if len(plan.Shares) != 2 || plan.Shares[0].Name != "Taxi" || plan.Shares[0].Trip != "Bob's" {
		t.Errorf("shares = %+v, want both expenses with their trips", plan.Shares)
	}
	w.reload(w.copy)
}

func TestDeleteTakesTheTravellerOffTrips(t *testing.T) {
	w := newWorld(t)
	shares := func(expense *core.Record, amount float64) {
		expense = w.reload(expense)
		expense.Set("splits", []map[string]any{{"travellerId": w.kept.Id, "amount": 20}, {"travellerId": w.copy.Id, "amount": amount}})
		if err := w.app.Save(expense); err != nil {
			t.Fatal(err)
		}
	}
	shares(w.bobsExpense, 0)
	shares(w.sharedExpense, 0)
	before := w.visible(w.adaWork, "trips")

	plan, err := w.delete(w.copy)
	if err != nil {
		t.Fatal(err)
	}

	if got := w.mentions(w.copy.Id); len(got) != 0 {
		t.Errorf("still mention the deleted profile: %v", got)
	}
	if got, want := w.travellersOf(w.shared), []string{w.kid.Id, w.kept.Id}; !reflect.DeepEqual(got, want) {
		t.Errorf("travellers = %v, want %v", got, want)
	}
	if got, want := w.splits(w.bobsExpense), map[string]float64{w.kept.Id: 20}; !reflect.DeepEqual(got, want) {
		t.Errorf("shares = %v, want %v", got, want)
	}
	if len(plan.Trips) != 2 || plan.Bookings != 2 {
		t.Errorf("plan says %d trips and %d bookings, want 2 and 2", len(plan.Trips), plan.Bookings)
	}
	if len(before) != 2 || len(w.visible(w.adaWork, "trips")) != 0 {
		t.Errorf("the work account saw %d trips before and sees %d", len(before), len(w.visible(w.adaWork, "trips")))
	}
	for _, change := range plan.Access {
		if want := change.User.Id == w.adaWork.Id; (len(change.LosesTrips) == 2) != want || !change.LosesProfile {
			t.Errorf("%s: %+v", change.User.Email, change)
		}
	}
	if len(plan.Access) != 3 {
		t.Errorf("plan names %d users, want Bob, Carol and the work account", len(plan.Access))
	}
}

func TestDeleteRefusals(t *testing.T) {
	w := newWorld(t)
	if err := travellers.Delete(w.app, "missing00000001", ""); status(err) != http.StatusNotFound {
		t.Errorf("deleting a missing profile = %v, want 404", err)
	}
	spare := w.create("traveller_profiles", map[string]any{"email": "spare@example.com", "legalName": "Spare"})
	if err := travellers.Delete(w.app, spare.Id, "outdated"); status(err) != http.StatusConflict {
		t.Errorf("deleting with an outdated plan = %v, want 409", err)
	}
}

func TestList(t *testing.T) {
	w := newWorld(t)
	list, err := travellers.List(w.app)
	if err != nil {
		t.Fatal(err)
	}
	if len(list) != 3 || list[0].LegalName != "A. Lovelace" || list[1].LegalName != "Ada Lovelace" || list[2].LegalName != "Kid" {
		t.Fatalf("list = %+v, want three profiles by name", list)
	}
	copied := list[0]
	if copied.Trips != 2 || copied.Documents != 1 || len(copied.Passports) != 2 || copied.Owner.Id != w.bob.Id ||
		len(copied.Managers) != 1 || copied.Account == nil || copied.Account.Id != w.adaWork.Id {
		t.Errorf("profile = %+v", copied)
	}
	if list[2].Account != nil {
		t.Error("a profile whose email has no account is listed with one")
	}
}
