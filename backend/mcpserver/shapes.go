package mcpserver

import (
	"encoding/json"
	"math"
	"sort"
	"strings"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/types"
	"jaytaylor.com/html2text"
)

// The compact shapes the tools return. Times are ISO 8601 in the user's time
// zone, without seconds; dates are YYYY-MM-DD in that zone.

const (
	timeLayout = "2006-01-02T15:04Z07:00"
	dateLayout = "2006-01-02"
)

// Money is an amount in a currency.
type Money struct {
	Amount   float64 `json:"amount"`
	Currency string  `json:"currency,omitempty" jsonschema:"ISO 4217 currency code"`
}

// TripSummary is one trip in a list.
type TripSummary struct {
	Id           string   `json:"id"`
	Name         string   `json:"name"`
	StartDate    string   `json:"startDate"`
	EndDate      string   `json:"endDate"`
	Status       string   `json:"status" jsonschema:"upcoming, ongoing or past, relative to today"`
	Destinations []string `json:"destinations,omitempty"`
	Role         string   `json:"role" jsonschema:"the user's relation to the trip: owner, collaborator or traveller"`
	CanEdit      bool     `json:"canEdit" jsonschema:"whether the user may change the trip"`
}

// Transportation is a flight, train, car rental or other journey.
type Transportation struct {
	Id          string         `json:"id"`
	Type        string         `json:"type"`
	Origin      string         `json:"origin"`
	Destination string         `json:"destination"`
	Departure   string         `json:"departure,omitempty"`
	Arrival     string         `json:"arrival,omitempty"`
	Cost        *Money         `json:"cost,omitempty"`
	Link        string         `json:"link,omitempty"`
	Details     map[string]any `json:"details,omitempty" jsonschema:"extra fields such as provider, flightNumber, reservation, seats or notes"`
}

// Lodging is a stay at a hotel, rental or other place.
type Lodging struct {
	Id               string         `json:"id"`
	Type             string         `json:"type"`
	Name             string         `json:"name"`
	Address          string         `json:"address,omitempty"`
	CheckIn          string         `json:"checkIn,omitempty"`
	CheckOut         string         `json:"checkOut,omitempty"`
	ConfirmationCode string         `json:"confirmationCode,omitempty"`
	Cost             *Money         `json:"cost,omitempty"`
	Link             string         `json:"link,omitempty"`
	Details          map[string]any `json:"details,omitempty"`
}

// Activity is a planned activity.
type Activity struct {
	Id               string         `json:"id"`
	Name             string         `json:"name"`
	Description      string         `json:"description,omitempty"`
	Address          string         `json:"address,omitempty"`
	Start            string         `json:"start,omitempty"`
	End              string         `json:"end,omitempty"`
	ConfirmationCode string         `json:"confirmationCode,omitempty"`
	Cost             *Money         `json:"cost,omitempty"`
	Link             string         `json:"link,omitempty"`
	Details          map[string]any `json:"details,omitempty"`
}

// Expense is one expense of a trip.
type Expense struct {
	Id         string `json:"id"`
	Name       string `json:"name"`
	Cost       *Money `json:"cost,omitempty"`
	OccurredOn string `json:"occurredOn,omitempty"`
	Category   string `json:"category,omitempty"`
	Notes      string `json:"notes,omitempty"`
}

// CurrencyTotal is the sum of a trip's expenses in one currency.
type CurrencyTotal struct {
	Currency string  `json:"currency"`
	Amount   float64 `json:"amount"`
	Count    int     `json:"count"`
}

// CategoryTotal is the sum of a trip's expenses in one category and currency.
type CategoryTotal struct {
	Category string  `json:"category"`
	Currency string  `json:"currency"`
	Amount   float64 `json:"amount"`
}

// ExpenseTotals sums a trip's expenses.
type ExpenseTotals struct {
	Count      int             `json:"count"`
	ByCurrency []CurrencyTotal `json:"byCurrency"`
	ByCategory []CategoryTotal `json:"byCategory,omitempty"`
	// Converted is the total in the budget currency, using the stored exchange
	// rates. It is left out when a rate is missing.
	Converted *Money `json:"converted,omitempty" jsonschema:"all expenses converted to the budget currency with stored exchange rates; absent when a rate is missing"`
	Budget    *Money `json:"budget,omitempty"`
	// Remaining is Budget minus Converted.
	Remaining *Money `json:"remaining,omitempty" jsonschema:"budget minus the converted total"`
}

// zone returns the user's time zone, or UTC when it is not set or unknown.
func zone(user *core.Record) *time.Location {
	loc, _ := profileZone(user)
	return loc
}

// profileZone returns the time zone in the user's profile, and whether there
// is one: without it the tools fall back to UTC.
func profileZone(user *core.Record) (*time.Location, bool) {
	if name := user.GetString("timezone"); name != "" {
		if loc, err := time.LoadLocation(name); err == nil {
			return loc, true
		}
	}
	return time.UTC, false
}

func formatTime(dt types.DateTime, loc *time.Location) string {
	if dt.IsZero() {
		return ""
	}
	return dt.Time().In(loc).Format(timeLayout)
}

func formatDate(dt types.DateTime, loc *time.Location) string {
	if dt.IsZero() {
		return ""
	}
	return dt.Time().In(loc).Format(dateLayout)
}

// round2 rounds to cents, so sums do not carry float noise.
func round2(value float64) float64 {
	return math.Round(value*100) / 100
}

// plainText turns the rich text of notes into plain text.
func plainText(html string) string {
	if strings.TrimSpace(html) == "" {
		return ""
	}
	text, err := html2text.FromString(html, html2text.Options{OmitLinks: false})
	if err != nil {
		return html
	}
	return strings.TrimSpace(text)
}

// metadata keys that are internal or would only repeat other fields
var skippedMetadata = map[string]bool{"trip": true, "sender": true, "place": true, "origin": true, "destination": true}

// details keeps the scalar values of a record's metadata, which hold things
// like the flight number, provider and reservation code.
func details(record *core.Record) map[string]any {
	raw := map[string]any{}
	if err := record.UnmarshalJSONField("metadata", &raw); err != nil {
		return nil
	}

	kept := map[string]any{}
	for key, value := range raw {
		if skippedMetadata[key] {
			continue
		}
		switch v := value.(type) {
		case string:
			if text := strings.TrimSpace(v); text != "" {
				kept[key] = text
			}
		case float64, bool:
			kept[key] = v
		}
	}
	if len(kept) == 0 {
		return nil
	}
	return kept
}

func costOf(record *core.Record) *Money {
	return moneyField(record, "cost")
}

// moneyField reads a {value, currency} JSON field, such as a cost or a budget.
func moneyField(record *core.Record, field string) *Money {
	cost := struct {
		Value    float64 `json:"value"`
		Currency string  `json:"currency"`
	}{}
	raw := record.GetString(field)
	if raw == "" || json.Unmarshal([]byte(raw), &cost) != nil {
		return nil
	}
	if cost.Value == 0 && cost.Currency == "" {
		return nil
	}
	return &Money{Amount: cost.Value, Currency: cost.Currency}
}

// linkedCost returns the cost of the expense an entry points to, or the
// entry's own cost from before expenses were separate records.
func linkedCost(record *core.Record, expenses map[string]*core.Record) *Money {
	if expense, ok := expenses[record.GetString("expenseId")]; ok {
		return costOf(expense)
	}
	return costOf(record)
}

func toTransportation(r *core.Record, loc *time.Location, expenses map[string]*core.Record) Transportation {
	return Transportation{
		Id:          r.Id,
		Type:        r.GetString("type"),
		Origin:      r.GetString("origin"),
		Destination: r.GetString("destination"),
		Departure:   formatTime(r.GetDateTime("departureTime"), loc),
		Arrival:     formatTime(r.GetDateTime("arrivalTime"), loc),
		Cost:        linkedCost(r, expenses),
		Link:        r.GetString("link"),
		Details:     details(r),
	}
}

func toLodging(r *core.Record, loc *time.Location, expenses map[string]*core.Record) Lodging {
	return Lodging{
		Id:               r.Id,
		Type:             r.GetString("type"),
		Name:             r.GetString("name"),
		Address:          r.GetString("address"),
		CheckIn:          formatTime(r.GetDateTime("startDate"), loc),
		CheckOut:         formatTime(r.GetDateTime("endDate"), loc),
		ConfirmationCode: r.GetString("confirmationCode"),
		Cost:             linkedCost(r, expenses),
		Link:             r.GetString("link"),
		Details:          details(r),
	}
}

func toActivity(r *core.Record, loc *time.Location, expenses map[string]*core.Record) Activity {
	return Activity{
		Id:               r.Id,
		Name:             r.GetString("name"),
		Description:      plainText(r.GetString("description")),
		Address:          r.GetString("address"),
		Start:            formatTime(r.GetDateTime("startDate"), loc),
		End:              formatTime(r.GetDateTime("endDate"), loc),
		ConfirmationCode: r.GetString("confirmationCode"),
		Cost:             linkedCost(r, expenses),
		Link:             r.GetString("link"),
		Details:          details(r),
	}
}

func toExpense(r *core.Record, loc *time.Location) Expense {
	return Expense{
		Id:         r.Id,
		Name:       r.GetString("name"),
		Cost:       costOf(r),
		OccurredOn: formatDate(r.GetDateTime("occurredOn"), loc),
		Category:   r.GetString("category"),
		Notes:      plainText(r.GetString("notes")),
	}
}

// totals sums expenses by currency and by category, and converts them to the
// target currency when every currency involved has a stored exchange rate.
// Rates are stored against USD, as the expenses page uses them.
func totals(expenses []Expense, target string, budget *Money, rates map[string]float64) ExpenseTotals {
	byCurrency := map[string]*CurrencyTotal{}
	byCategory := map[[2]string]float64{}

	convertible := target != ""
	converted := 0.0
	for _, e := range expenses {
		amount, currency := 0.0, target
		if e.Cost != nil {
			amount = e.Cost.Amount
			if e.Cost.Currency != "" {
				currency = e.Cost.Currency
			}
		}

		total, ok := byCurrency[currency]
		if !ok {
			total = &CurrencyTotal{Currency: currency}
			byCurrency[currency] = total
		}
		total.Amount += amount
		total.Count++

		category := e.Category
		if category == "" {
			category = "other"
		}
		byCategory[[2]string{category, currency}] += amount

		if currency == target {
			converted += amount
			continue
		}
		from, fromOk := rates[currency]
		to, toOk := rates[target]
		if !fromOk || !toOk || from == 0 {
			convertible = false
			continue
		}
		converted += amount / from * to
	}

	result := ExpenseTotals{Count: len(expenses), ByCurrency: []CurrencyTotal{}, Budget: budget}
	for _, total := range byCurrency {
		total.Amount = round2(total.Amount)
		result.ByCurrency = append(result.ByCurrency, *total)
	}
	sort.Slice(result.ByCurrency, func(i, j int) bool {
		return result.ByCurrency[i].Currency < result.ByCurrency[j].Currency
	})

	for key, amount := range byCategory {
		result.ByCategory = append(result.ByCategory, CategoryTotal{Category: key[0], Currency: key[1], Amount: round2(amount)})
	}
	sort.Slice(result.ByCategory, func(i, j int) bool {
		a, b := result.ByCategory[i], result.ByCategory[j]
		if a.Category != b.Category {
			return a.Category < b.Category
		}
		return a.Currency < b.Currency
	})

	if convertible && len(expenses) > 0 {
		result.Converted = &Money{Amount: round2(converted), Currency: target}
	}
	if result.Converted != nil && budget != nil && budget.Currency == target {
		result.Remaining = &Money{Amount: round2(budget.Amount - result.Converted.Amount), Currency: target}
	}
	return result
}
