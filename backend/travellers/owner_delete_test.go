package travellers_test

import (
	"encoding/json"
	"net/http"
	"reflect"
	"strings"
	"testing"

	"backend/testutil"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

type refusal struct {
	Message string `json:"message"`
	Data    struct {
		Shares struct {
			Code   string `json:"code"`
			Params struct {
				Expenses []struct {
					Name string `json:"name"`
					Trip string `json:"trip"`
				} `json:"expenses"`
				Hidden int `json:"hidden"`
			} `json:"params"`
		} `json:"shares"`
	} `json:"data"`
}

// deleteAs deletes a profile the way the web app does for its owner.
func (w *world) deleteAs(user, profile *core.Record) (int, string) {
	w.t.Helper()
	response := testutil.NewClient(w.t, w.app).Request(
		http.MethodDelete, "/api/collections/traveller_profiles/records/"+profile.Id, "", user)
	return response.Code, testutil.Body(w.t, response)
}

func (w *world) setShares(expense *core.Record, amounts map[string]float64) {
	w.t.Helper()
	expense = w.reload(expense)
	shares := []map[string]any{}
	for id, amount := range amounts {
		shares = append(shares, map[string]any{"travellerId": id, "amount": amount})
	}
	expense.Set("splits", shares)
	if err := w.app.Save(expense); err != nil {
		w.t.Fatal(err)
	}
}

func TestOwnerCannotDeleteAProfileThatSharesAnExpense(t *testing.T) {
	w := newWorld(t)
	// Bob owns the profile, but cannot see everything it is used for
	secret := testutil.CreateTrip(t, w.app, w.ada, map[string]any{"name": "Surprise party"})
	w.create("trip_expenses", map[string]any{
		"trip": secret.Id, "name": "Fireworks", "cost": map[string]any{"value": 10, "currency": "EUR"},
		"splits": []map[string]any{{"travellerId": w.copy.Id, "amount": 10}},
	})

	code, body := w.deleteAs(w.bob, w.copy)
	if code != http.StatusConflict {
		t.Fatalf("delete = %d, want 409: %s", code, body)
	}
	var answer refusal
	if err := json.Unmarshal([]byte(body), &answer); err != nil {
		t.Fatal(err)
	}
	if answer.Data.Shares.Code != "traveller_has_shares" || !strings.Contains(answer.Message, "share in an expense") {
		t.Errorf("refusal = %s", body)
	}
	params := answer.Data.Shares.Params
	if len(params.Expenses) != 2 || params.Expenses[0].Name != "Taxi" || params.Expenses[0].Trip != "Bob's" ||
		params.Expenses[1].Name != "Dinner" || params.Expenses[1].Trip != "Shared" {
		t.Errorf("names %+v, want the two expenses Bob can see", params.Expenses)
	}
	if params.Hidden != 1 {
		t.Errorf("hidden = %d, want 1", params.Hidden)
	}
	for _, name := range []string{"Surprise party", "Fireworks", secret.Id} {
		if strings.Contains(body, name) {
			t.Errorf("the refusal gives away %q: %s", name, body)
		}
	}

	w.reload(w.copy)
	if got := w.travellersOf(w.bobs); !reflect.DeepEqual(got, []string{w.copy.Id}) {
		t.Errorf("travellers = %v, want them unchanged", got)
	}
	if got := w.splits(w.bobsExpense); got[w.copy.Id] != 20 {
		t.Errorf("shares = %v, want them unchanged", got)
	}
}

func TestOwnerDeleteLeavesNoIdBehind(t *testing.T) {
	w := newWorld(t)
	w.setShares(w.bobsExpense, map[string]float64{w.kept.Id: 20, w.copy.Id: 0})
	w.setShares(w.sharedExpense, map[string]float64{w.kept.Id: 100, w.copy.Id: 0})

	if code, body := w.deleteAs(w.bob, w.copy); code != http.StatusNoContent {
		t.Fatalf("delete = %d, want 204: %s", code, body)
	}
	if got := w.mentions(w.copy.Id); len(got) != 0 {
		t.Errorf("still mention the deleted profile: %v", got)
	}
	if got, want := w.splits(w.bobsExpense), map[string]float64{w.kept.Id: 20}; !reflect.DeepEqual(got, want) {
		t.Errorf("shares = %v, want %v", got, want)
	}
}

func TestOwnerDeleteWithoutExpenses(t *testing.T) {
	w := newWorld(t)
	spare := w.create("traveller_profiles", map[string]any{
		"email": "spare@example.com", "legalName": "Spare", "ownerId": w.bob.Id, "managers": []string{w.carol.Id},
	})
	// Someone who may not delete the profile learns nothing about its expenses
	for _, user := range []*core.Record{w.carol, w.ada} {
		for _, profile := range []*core.Record{spare, w.copy} {
			if code, body := w.deleteAs(user, profile); code != http.StatusNotFound {
				t.Errorf("%s deletes %s = %d, want 404: %s", user.Email(), profile.GetString("legalName"), code, body)
			}
		}
	}
	if code, body := w.deleteAs(w.bob, spare); code != http.StatusNoContent {
		t.Errorf("delete = %d, want 204: %s", code, body)
	}
	if _, err := w.app.FindRecordById("traveller_profiles", spare.Id); err == nil {
		t.Error("the profile is still there")
	}
}

func TestAFailedOwnerDeleteChangesNothing(t *testing.T) {
	w := newWorld(t)
	w.setShares(w.bobsExpense, map[string]float64{w.kept.Id: 20, w.copy.Id: 0})
	w.setShares(w.sharedExpense, map[string]float64{w.kept.Id: 100})
	w.app.OnRecordDelete("traveller_profiles").BindFunc(func(e *core.RecordEvent) error {
		return http.ErrAbortHandler
	})

	if code, body := w.deleteAs(w.bob, w.copy); code < 400 {
		t.Fatalf("delete = %d, want an error: %s", code, body)
	}
	if got := w.splits(w.bobsExpense); len(got) != 2 {
		t.Errorf("shares = %v, want both kept", got)
	}
}

// An administrator in PocketBase's own dashboard has the same rule, and sees everything.
func TestDashboardDeleteNamesEveryExpense(t *testing.T) {
	w := newWorld(t)
	code, body := w.deleteAs(testutil.Superuser(t, w.app), w.copy)
	var answer refusal
	_ = json.Unmarshal([]byte(body), &answer)
	if params := answer.Data.Shares.Params; code != http.StatusConflict || len(params.Expenses) != 2 || params.Hidden != 0 {
		t.Errorf("delete = %d: %s", code, body)
	}
}
