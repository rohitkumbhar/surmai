package expenses_test

import (
	"backend/expenses"
	"backend/testutil"
	"reflect"
	"testing"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

func TestMain(m *testing.M) { testutil.Main(m) }

func TestConvert(t *testing.T) {
	rates := expenses.Rates{"USD": 1, "EUR": 0.9, "JPY": 150}

	for _, c := range []struct {
		value    float64
		from, to string
		want     float64
		ok       bool
	}{
		{100, "USD", "EUR", 90, true},
		{90, "EUR", "USD", 100, true},
		{1500, "JPY", "EUR", 9, true},
		{10.004, "EUR", "EUR", 10, true}, // same currency, still rounded to cents
		{10, "GBP", "EUR", 0, false},
		{10, "EUR", "GBP", 0, false},
	} {
		got, ok := rates.Convert(c.value, c.from, c.to)
		if got != c.want || ok != c.ok {
			t.Errorf("Convert(%v, %s, %s) = %v, %v; want %v, %v", c.value, c.from, c.to, got, ok, c.want, c.ok)
		}
	}
}

func TestTargetCurrency(t *testing.T) {
	if got := expenses.TargetCurrency(&expenses.Cost{Value: 100, Currency: "EUR"}, "GBP"); got != "EUR" {
		t.Errorf("the budget's currency comes first, got %s", got)
	}
	if got := expenses.TargetCurrency(nil, "GBP"); got != "GBP" {
		t.Errorf("then the user's, got %s", got)
	}
	if got := expenses.TargetCurrency(&expenses.Cost{Value: 100}, ""); got != "USD" {
		t.Errorf("then US dollars, got %s", got)
	}
}

func expense(t *testing.T, app core.App, trip *core.Record, name, category string, cost map[string]any) *core.Record {
	t.Helper()
	fields := map[string]any{"trip": trip.Id, "name": name, "category": category}
	if cost != nil {
		fields["cost"] = cost
	}
	return testutil.CreateRecord(t, app, "trip_expenses", fields)
}

func TestSummarize(t *testing.T) {
	app := testutil.NewApp(t)
	owner := testutil.CreateUser(t, app, "owner@example.com")
	trip := testutil.CreateTrip(t, app, owner, nil)

	hotel := expense(t, app, trip, "Hotel", "lodging", map[string]any{"value": 300, "currency": "EUR"})
	tickets := expense(t, app, trip, "Tickets", "activities", map[string]any{"value": 33.33, "currency": "USD"})
	sushi := expense(t, app, trip, "Sushi", "food", map[string]any{"value": 4000, "currency": "JPY"})
	tip := expense(t, app, trip, "Tip", "", map[string]any{"value": 5}) // no currency: the trip's
	free := expense(t, app, trip, "Museum", "activities", nil)

	rates := expenses.Rates{"USD": 1, "EUR": 0.9, "JPY": 160}
	budget := &expenses.Cost{Value: 1000, Currency: "EUR"}
	records := []*core.Record{hotel, tickets, sushi, tip, free}

	summary := expenses.Summarize(records, "EUR", budget, rates)

	wantConverted := map[string]expenses.Cost{
		hotel.Id:   {Value: 300, Currency: "EUR"},
		tickets.Id: {Value: 30, Currency: "EUR"}, // 29.997
		sushi.Id:   {Value: 22.5, Currency: "EUR"},
		tip.Id:     {Value: 5, Currency: "EUR"},
		free.Id:    {Value: 0, Currency: "EUR"},
	}
	if !reflect.DeepEqual(summary.Converted, wantConverted) {
		t.Fatalf("converted = %+v", summary.Converted)
	}
	// the rounded costs add up to the total
	if summary.Total != 357.5 || !summary.Complete || len(summary.MissingRates) != 0 || summary.Count != 5 {
		t.Fatalf("unexpected summary %+v", summary)
	}
	if !reflect.DeepEqual(summary.Remaining, &expenses.Cost{Value: 642.5, Currency: "EUR"}) {
		t.Fatalf("remaining = %+v", summary.Remaining)
	}

	f := func(v float64) *float64 { return &v }
	wantByCurrency := []expenses.CurrencyTotal{
		{Currency: "EUR", Total: 305, Count: 3, Converted: f(305)},
		{Currency: "JPY", Total: 4000, Count: 1, Converted: f(22.5)},
		{Currency: "USD", Total: 33.33, Count: 1, Converted: f(30)},
	}
	if !reflect.DeepEqual(summary.ByCurrency, wantByCurrency) {
		t.Fatalf("by currency = %+v", summary.ByCurrency)
	}
	wantByCategory := []expenses.CategoryTotal{
		{Category: "lodging", Total: 300, Count: 1},
		{Category: "activities", Total: 30, Count: 2},
		{Category: "food", Total: 22.5, Count: 1},
		{Category: "other", Total: 5, Count: 1},
	}
	if !reflect.DeepEqual(summary.ByCategory, wantByCategory) {
		t.Fatalf("by category = %+v", summary.ByCategory)
	}
}

// An expense without a rate is left out of the converted totals and named,
// instead of being counted as if a unit were worth a dollar.
func TestSummarizeWithoutARate(t *testing.T) {
	app := testutil.NewApp(t)
	owner := testutil.CreateUser(t, app, "owner@example.com")
	trip := testutil.CreateTrip(t, app, owner, nil)

	hotel := expense(t, app, trip, "Hotel", "lodging", map[string]any{"value": 300, "currency": "EUR"})
	sushi := expense(t, app, trip, "Sushi", "food", map[string]any{"value": 10000, "currency": "JPY"})

	summary := expenses.Summarize([]*core.Record{hotel, sushi}, "EUR", &expenses.Cost{Value: 1000, Currency: "EUR"}, expenses.Rates{"USD": 1, "EUR": 0.9})

	if summary.Complete || !reflect.DeepEqual(summary.MissingRates, []string{"JPY"}) {
		t.Fatalf("the summary should name the missing rate, got %+v", summary)
	}
	if summary.Total != 300 || summary.Remaining != nil {
		t.Fatalf("only the euros are counted, and nothing is said to remain, got %+v", summary)
	}
	if _, ok := summary.Converted[sushi.Id]; ok {
		t.Fatal("the yen expense has no converted cost")
	}
	if jpy := summary.ByCurrency[1]; jpy.Currency != "JPY" || jpy.Total != 10000 || jpy.Converted != nil {
		t.Fatalf("unexpected yen total %+v", jpy)
	}

	// a missing rate for the target currency is named too
	summary = expenses.Summarize([]*core.Record{sushi}, "CHF", nil, expenses.Rates{"USD": 1, "JPY": 150})
	if !reflect.DeepEqual(summary.MissingRates, []string{"CHF"}) {
		t.Fatalf("missing rates = %v", summary.MissingRates)
	}
}

func TestSummarizeNothing(t *testing.T) {
	summary := expenses.Summarize(nil, "USD", nil, expenses.Rates{"USD": 1})
	if summary.Count != 0 || summary.Total != 0 || !summary.Complete || summary.Remaining != nil ||
		summary.Converted == nil || summary.ByCurrency == nil || summary.ByCategory == nil || summary.MissingRates == nil {
		t.Fatalf("an empty summary should have empty lists, got %+v", summary)
	}
}

func TestForTripAndForTripsStartingApplyAccessRules(t *testing.T) {
	app := testutil.NewApp(t)
	testutil.CreateRecord(t, app, "currency_conversions", map[string]any{"currencyCode": "EUR", "conversionRate": 0.5})
	owner := testutil.CreateUser(t, app, "owner@example.com")
	stranger := testutil.CreateUser(t, app, "stranger@example.com")

	trip := testutil.CreateTrip(t, app, owner, map[string]any{
		"startDate": "2027-03-01 00:00:00.000Z", "endDate": "2027-03-05 00:00:00.000Z",
		"budget": map[string]any{"value": 100, "currency": "EUR"},
	})
	expense(t, app, trip, "Dinner", "food", map[string]any{"value": 20, "currency": "USD"})
	other := testutil.CreateTrip(t, app, stranger, map[string]any{
		"startDate": "2027-04-01 00:00:00.000Z", "endDate": "2027-04-05 00:00:00.000Z",
	})
	expense(t, app, other, "Secret", "food", map[string]any{"value": 999, "currency": "USD"})

	summary, err := expenses.ForTrip(app, owner, trip)
	if err != nil || summary.Currency != "EUR" || summary.Total != 10 || summary.Count != 1 {
		t.Fatalf("unexpected trip summary %+v, %v", summary, err)
	}
	// the stranger cannot see the owner's expenses even when asking for the trip
	if summary, _ := expenses.ForTrip(app, stranger, trip); summary.Count != 0 {
		t.Fatalf("the stranger should see no expenses, got %+v", summary)
	}

	from := time.Date(2027, 1, 1, 0, 0, 0, 0, time.UTC)
	to := from.AddDate(1, 0, 0)
	year, err := expenses.ForTripsStarting(app, owner, from, to)
	if err != nil || year.Count != 1 || year.Currency != "USD" || year.Total != 20 {
		t.Fatalf("unexpected year summary %+v, %v", year, err)
	}
	if none, _ := expenses.ForTripsStarting(app, owner, to, to.AddDate(1, 0, 0)); none.Count != 0 {
		t.Fatalf("no trips start in 2028, got %+v", none)
	}
}
