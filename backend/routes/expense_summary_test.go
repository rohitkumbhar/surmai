package routes_test

import (
	"backend/expenses"
	"backend/testutil"
	"encoding/json"
	"net/http"
	"net/url"
	"testing"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

func summaryFrom(t *testing.T, client *testutil.Client, path string, user *core.Record) expenses.Summary {
	t.Helper()
	recorder := client.Request(http.MethodGet, path, "", user)
	if recorder.Code != http.StatusOK {
		t.Fatalf("GET %s: status %d: %s", path, recorder.Code, testutil.Body(t, recorder))
	}
	summary := expenses.Summary{}
	if err := json.Unmarshal(recorder.Body.Bytes(), &summary); err != nil {
		t.Fatal(err)
	}
	return summary
}

func TestGetTripExpenseSummary(t *testing.T) {
	app := testutil.NewApp(t)
	testutil.CreateRecord(t, app, "currency_conversions", map[string]any{"currencyCode": "EUR", "conversionRate": 0.9})
	owner := testutil.CreateUser(t, app, "owner@example.com")
	collaborator := testutil.CreateUser(t, app, "collaborator@example.com")
	stranger := testutil.CreateUser(t, app, "stranger@example.com")
	trip := testutil.CreateTrip(t, app, owner, map[string]any{
		"collaborators": []string{collaborator.Id},
		"budget":        map[string]any{"value": 500, "currency": "EUR"},
	})
	hotel := testutil.CreateRecord(t, app, "trip_expenses", map[string]any{
		"trip": trip.Id, "name": "Hotel", "category": "lodging", "cost": map[string]any{"value": 200, "currency": "EUR"},
	})
	tickets := testutil.CreateRecord(t, app, "trip_expenses", map[string]any{
		"trip": trip.Id, "name": "Tickets", "category": "activities", "cost": map[string]any{"value": 50, "currency": "USD"},
	})

	client := testutil.NewClient(t, app)
	path := "/api/surmai/trip/" + trip.Id + "/expenses/summary"

	for _, user := range []*core.Record{owner, collaborator} {
		summary := summaryFrom(t, client, path, user)
		if summary.Currency != "EUR" || summary.Count != 2 || summary.Total != 245 || !summary.Complete {
			t.Fatalf("unexpected summary for %s: %+v", user.GetString("email"), summary)
		}
		if summary.Converted[hotel.Id].Value != 200 || summary.Converted[tickets.Id].Value != 45 {
			t.Fatalf("unexpected converted costs %+v", summary.Converted)
		}
		if summary.Remaining == nil || summary.Remaining.Value != 255 {
			t.Fatalf("unexpected remaining %+v", summary.Remaining)
		}
	}

	// 403 rather than 401, which would sign the web app out
	if code := client.Request(http.MethodGet, path, "", stranger).Code; code != http.StatusForbidden {
		t.Fatalf("a stranger should not get the summary: expected 403, got %d", code)
	}
	if code := client.Request(http.MethodGet, path, "", nil).Code; code != http.StatusUnauthorized {
		t.Fatalf("anonymous: expected 401, got %d", code)
	}
}

func TestGetExpenseSummaryForTripsStartingInARange(t *testing.T) {
	app := testutil.NewApp(t)
	testutil.CreateRecord(t, app, "currency_conversions", map[string]any{"currencyCode": "EUR", "conversionRate": 0.5})
	owner := testutil.CreateUser(t, app, "owner@example.com")
	owner.Set("currencyCode", "EUR")
	if err := app.Save(owner); err != nil {
		t.Fatal(err)
	}
	stranger := testutil.CreateUser(t, app, "stranger@example.com")

	thisYear := testutil.CreateTrip(t, app, owner, map[string]any{"startDate": "2027-03-01 00:00:00.000Z", "endDate": "2027-03-03 00:00:00.000Z"})
	nextYear := testutil.CreateTrip(t, app, owner, map[string]any{"startDate": "2028-03-01 00:00:00.000Z", "endDate": "2028-03-03 00:00:00.000Z"})
	theirs := testutil.CreateTrip(t, app, stranger, map[string]any{"startDate": "2027-05-01 00:00:00.000Z", "endDate": "2027-05-03 00:00:00.000Z"})
	for trip, value := range map[*core.Record]float64{thisYear: 40, nextYear: 1000, theirs: 777} {
		testutil.CreateRecord(t, app, "trip_expenses", map[string]any{
			"trip": trip.Id, "name": "Something", "cost": map[string]any{"value": value, "currency": "USD"},
		})
	}

	client := testutil.NewClient(t, app)
	query := url.Values{"tripStartFrom": {"2027-01-01T00:00:00Z"}, "tripStartTo": {"2028-01-01T00:00:00Z"}}
	summary := summaryFrom(t, client, "/api/surmai/expenses/summary?"+query.Encode(), owner)
	if summary.Currency != "EUR" || summary.Count != 1 || summary.Total != 20 {
		t.Fatalf("expected only this year's own expense, in euros, got %+v", summary)
	}

	for _, bad := range []string{
		"",
		"tripStartFrom=yesterday&tripStartTo=2028-01-01T00:00:00Z",
		"tripStartFrom=2028-01-01T00:00:00Z&tripStartTo=2027-01-01T00:00:00Z",
	} {
		if code := client.Request(http.MethodGet, "/api/surmai/expenses/summary?"+bad, "", owner).Code; code != http.StatusBadRequest {
			t.Errorf("%q: expected 400, got %d", bad, code)
		}
	}
	if code := client.Request(http.MethodGet, "/api/surmai/expenses/summary?"+query.Encode(), "", nil).Code; code != http.StatusUnauthorized {
		t.Errorf("anonymous: expected 401, got %d", code)
	}
}
