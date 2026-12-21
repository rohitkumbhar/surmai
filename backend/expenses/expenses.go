// Package expenses converts expenses between currencies and totals them. It is
// the one place that does this: the web app shows its results through the
// expense summary routes, and the MCP tools use it directly.
//
// Exchange rates come from the currency_conversions collection, which holds how
// many units of each currency one US dollar buys. An amount is converted
// through US dollars: amount / rate[from] * rate[to].
package expenses

import (
	"backend/access"
	"backend/tripdates"
	"encoding/json"
	"math"
	"sort"
	"time"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// DefaultCurrency is used when neither the trip nor the user has a currency.
const DefaultCurrency = "USD"

// Cost is an amount of money, as Surmai stores it in cost and budget fields.
type Cost struct {
	Value    float64 `json:"value"`
	Currency string  `json:"currency"`
}

// CostOf reads a {value, currency} field, such as an expense's cost or a trip's
// budget. It returns nil when the field is empty.
func CostOf(record *core.Record, field string) *Cost {
	cost := Cost{}
	raw := record.GetString(field)
	if raw == "" || json.Unmarshal([]byte(raw), &cost) != nil {
		return nil
	}
	if cost.Value == 0 && cost.Currency == "" {
		return nil
	}
	return &cost
}

// Rates are how many units of each currency one US dollar buys.
type Rates map[string]float64

// LoadRates reads every known exchange rate. US dollars are always known.
func LoadRates(app core.App) Rates {
	rates := Rates{DefaultCurrency: 1}

	records, err := app.FindAllRecords("currency_conversions")
	if err != nil {
		app.Logger().Warn("Could not read exchange rates", "error", err)
		return rates
	}
	for _, r := range records {
		if rate := r.GetFloat("conversionRate"); rate > 0 {
			rates[r.GetString("currencyCode")] = rate
		}
	}
	return rates
}

// Convert converts an amount, rounded to cents. It reports false when either
// currency has no rate.
func (r Rates) Convert(value float64, from, to string) (float64, bool) {
	if from == to {
		return round2(value), true
	}
	fromRate, fromOk := r[from]
	toRate, toOk := r[to]
	if !fromOk || !toOk || fromRate <= 0 {
		return 0, false
	}
	return round2(value / fromRate * toRate), true
}

// TargetCurrency is the currency a trip's expenses are totalled in: the
// budget's, then the user's, then US dollars.
func TargetCurrency(budget *Cost, userCurrency string) string {
	if budget != nil && budget.Currency != "" {
		return budget.Currency
	}
	if userCurrency != "" {
		return userCurrency
	}
	return DefaultCurrency
}

// CurrencyTotal is what was spent in one currency.
type CurrencyTotal struct {
	Currency string  `json:"currency"`
	Total    float64 `json:"total"`
	Count    int     `json:"count"`
	// Converted is Total in the summary's currency, or nil without a rate.
	Converted *float64 `json:"converted"`
}

// CategoryTotal is what was spent in one category, in the summary's currency.
// Expenses that could not be converted are left out of it.
type CategoryTotal struct {
	Category string  `json:"category"`
	Total    float64 `json:"total"`
	Count    int     `json:"count"`
}

// Summary totals a set of expenses in one currency.
type Summary struct {
	// Currency is the currency of the converted amounts.
	Currency string `json:"currency"`
	Count    int    `json:"count"`
	// Converted maps an expense id to its cost in Currency. Expenses in a
	// currency with no exchange rate are missing from it.
	Converted map[string]Cost `json:"converted"`
	// Total is the sum of the converted costs.
	Total float64 `json:"total"`
	// Complete is false when some expenses could not be converted, so Total
	// leaves them out.
	Complete bool `json:"complete"`
	// MissingRates are the currencies with no exchange rate.
	MissingRates []string        `json:"missingRates"`
	ByCurrency   []CurrencyTotal `json:"byCurrency"`
	ByCategory   []CategoryTotal `json:"byCategory"`
	// Budget and Remaining are set for a trip with a budget. Remaining is
	// only set when every expense could be converted.
	Budget    *Cost `json:"budget,omitempty"`
	Remaining *Cost `json:"remaining,omitempty"`
}

// Summarize totals expense records in the target currency. An expense without
// a currency is taken to be in the target currency, as the web app shows it.
// Each converted cost is rounded to cents before it is added, so the converted
// costs add up to the total.
func Summarize(records []*core.Record, target string, budget *Cost, rates Rates) Summary {
	summary := Summary{
		Currency:     target,
		Count:        len(records),
		Converted:    map[string]Cost{},
		Complete:     true,
		MissingRates: []string{},
		ByCurrency:   []CurrencyTotal{},
		ByCategory:   []CategoryTotal{},
		Budget:       budget,
	}

	byCurrency := map[string]*CurrencyTotal{}
	byCategory := map[string]*CategoryTotal{}
	convertedByCurrency := map[string]float64{}
	unconverted := map[string]bool{} // expense currencies that could not be converted
	missing := map[string]bool{}     // currencies with no rate

	for _, r := range records {
		value, currency := 0.0, target
		if cost := CostOf(r, "cost"); cost != nil {
			value = cost.Value
			if cost.Currency != "" {
				currency = cost.Currency
			}
		}

		ct, ok := byCurrency[currency]
		if !ok {
			ct = &CurrencyTotal{Currency: currency}
			byCurrency[currency] = ct
		}
		ct.Total += value
		ct.Count++

		category := r.GetString("category")
		if category == "" {
			category = "other"
		}
		cat, ok := byCategory[category]
		if !ok {
			cat = &CategoryTotal{Category: category}
			byCategory[category] = cat
		}
		cat.Count++

		converted, ok := rates.Convert(value, currency, target)
		if !ok {
			summary.Complete = false
			unconverted[currency] = true
			for _, code := range []string{currency, target} {
				if _, known := rates[code]; !known {
					missing[code] = true
				}
			}
			continue
		}
		summary.Converted[r.Id] = Cost{Value: converted, Currency: target}
		summary.Total += converted
		convertedByCurrency[currency] += converted
		cat.Total += converted
	}

	summary.Total = round2(summary.Total)
	for _, ct := range byCurrency {
		ct.Total = round2(ct.Total)
		if !unconverted[ct.Currency] {
			converted := round2(convertedByCurrency[ct.Currency])
			ct.Converted = &converted
		}
		summary.ByCurrency = append(summary.ByCurrency, *ct)
	}
	sort.Slice(summary.ByCurrency, func(i, j int) bool {
		return summary.ByCurrency[i].Currency < summary.ByCurrency[j].Currency
	})

	for _, cat := range byCategory {
		cat.Total = round2(cat.Total)
		summary.ByCategory = append(summary.ByCategory, *cat)
	}
	sort.Slice(summary.ByCategory, func(i, j int) bool {
		a, b := summary.ByCategory[i], summary.ByCategory[j]
		if a.Total != b.Total {
			return a.Total > b.Total
		}
		return a.Category < b.Category
	})

	for currency := range missing {
		summary.MissingRates = append(summary.MissingRates, currency)
	}
	sort.Strings(summary.MissingRates)

	if budget != nil && budget.Currency == target && summary.Complete {
		summary.Remaining = &Cost{Value: round2(budget.Value - summary.Total), Currency: target}
	}
	return summary
}

// ForTrip summarizes the trip's expenses that the user may see, in the trip's
// target currency.
func ForTrip(app core.App, user *core.Record, trip *core.Record) (Summary, error) {
	records, err := access.Find(app, user, "trip_expenses", access.Query{
		Where: dbx.HashExp{"trip_expenses.trip": trip.Id},
	})
	if err != nil {
		return Summary{}, err
	}
	budget := CostOf(trip, "budget")
	return Summarize(records, TargetCurrency(budget, user.GetString("currencyCode")), budget, LoadRates(app)), nil
}

// ForTripsStarting summarizes the expenses the user may see on trips that start
// from from up to, not including, to. They are totalled in the user's currency.
func ForTripsStarting(app core.App, user *core.Record, from, to time.Time) (Summary, error) {
	// from and to are midnights of the first days in and after the range,
	// in UTC from newer apps and in the browser's zone from older ones, so
	// both are read as days, the way trip dates are.
	fromDay, _, _ := tripdates.Infer(from, time.Time{})
	toDay, _, _ := tripdates.Infer(to, time.Time{})
	layout := "2006-01-02 15:04:05.000Z"
	records, err := access.Find(app, user, "trip_expenses", access.Query{
		Filter: "(trip.startDay >= {:fromDay} && trip.startDay < {:toDay}) || " +
			"(trip.startDay = '' && trip.startDate >= {:from} && trip.startDate < {:to})",
		Params: dbx.Params{
			"fromDay": fromDay.Format(layout), "toDay": toDay.Format(layout),
			"from": from.UTC().Format(layout), "to": to.UTC().Format(layout),
		},
	})
	if err != nil {
		return Summary{}, err
	}
	return Summarize(records, TargetCurrency(nil, user.GetString("currencyCode")), nil, LoadRates(app)), nil
}

func round2(value float64) float64 {
	return math.Round(value*100) / 100
}
