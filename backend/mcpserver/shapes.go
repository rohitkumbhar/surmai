package mcpserver

import (
	"backend/cruises"
	"backend/expenses"
	"backend/localtime"
	"strings"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/types"
	"jaytaylor.com/html2text"
)

// The compact shapes the tools return.
//
// Surmai stores the time of a booking (a journey, a stay or an activity) and
// the day of an expense as the local wall-clock time at the place, written as
// if it were UTC (see src/lib/time.ts), and the web app shows them as they are
// wherever it is opened. The tools do the same: these times are ISO 8601
// without seconds or a UTC offset, and dates are YYYY-MM-DD.
//
// A trip's start and end are real instants, the browser's midnight when the
// trip was saved, and are given as dates in the user's time zone.

const (
	localLayout = localtime.Layout
	dateLayout  = localtime.DateLayout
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
	Id          string `json:"id"`
	Type        string `json:"type"`
	Origin      string `json:"origin"`
	Destination string `json:"destination"`
	Departure   string `json:"departure,omitempty" jsonschema:"local time at the origin"`
	Arrival     string `json:"arrival,omitempty" jsonschema:"local time at the destination"`
	// The IANA time zones of the two ends, when Surmai knows them.
	OriginTimezone      string         `json:"originTimezone,omitempty"`
	DestinationTimezone string         `json:"destinationTimezone,omitempty"`
	Cost                *Money         `json:"cost,omitempty"`
	Link                string         `json:"link,omitempty"`
	Details             map[string]any `json:"details,omitempty" jsonschema:"extra fields such as provider, flightNumber, reservation, seats or notes; for a cruise also ship and cabin"`
	PortCalls           []PortCall     `json:"portCalls,omitempty" jsonschema:"for a cruise, the ports it calls at in order"`
}

// PortCall is a stop of a cruise.
type PortCall struct {
	Port      string `json:"port"`
	Arrival   string `json:"arrival,omitempty" jsonschema:"ship time: the time on board, with no time zone"`
	AllAboard string `json:"allAboard,omitempty" jsonschema:"when everyone has to be back on board, in ship time"`
	Tender    bool   `json:"tender,omitempty" jsonschema:"whether small boats take people to the shore"`
}

// Lodging is a stay at a hotel, rental or other place.
type Lodging struct {
	Id               string         `json:"id"`
	Type             string         `json:"type"`
	Name             string         `json:"name"`
	Address          string         `json:"address,omitempty"`
	CheckIn          string         `json:"checkIn,omitempty" jsonschema:"local time at the lodging"`
	CheckOut         string         `json:"checkOut,omitempty" jsonschema:"local time at the lodging"`
	Timezone         string         `json:"timezone,omitempty" jsonschema:"the IANA time zone of the lodging, when Surmai knows it"`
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
	Start            string         `json:"start,omitempty" jsonschema:"local time at the place"`
	End              string         `json:"end,omitempty" jsonschema:"local time at the place"`
	Timezone         string         `json:"timezone,omitempty" jsonschema:"the IANA time zone of the place, when Surmai knows it"`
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
	Converted  *Money `json:"converted,omitempty" jsonschema:"the cost in the totals' currency; absent when there is no exchange rate for it"`
	OccurredOn string `json:"occurredOn,omitempty"`
	Category   string `json:"category,omitempty"`
	Notes      string `json:"notes,omitempty"`
}

// CurrencyTotal is the sum of a trip's expenses in one currency.
type CurrencyTotal struct {
	Currency  string   `json:"currency"`
	Amount    float64  `json:"amount"`
	Count     int      `json:"count"`
	Converted *float64 `json:"converted,omitempty" jsonschema:"the amount in the totals' currency; absent when there is no exchange rate for this currency"`
}

// CategoryTotal is the sum of a trip's expenses in one category, converted to
// the totals' currency.
type CategoryTotal struct {
	Category string  `json:"category"`
	Amount   float64 `json:"amount"`
	Count    int     `json:"count"`
}

// ExpenseTotals sums a trip's expenses, the same way the web app's expenses
// page does: both use the backend/expenses package.
type ExpenseTotals struct {
	Count    int    `json:"count"`
	Currency string `json:"currency" jsonschema:"the currency of converted amounts: the trip budget's, else the user's, else USD"`
	// Converted is every expense converted with the stored exchange rates.
	Converted    *Money          `json:"converted,omitempty" jsonschema:"the expenses converted to currency and added up, leaving out any in missingRates"`
	Complete     bool            `json:"complete" jsonschema:"false when some expenses are in a currency with no exchange rate, so converted amounts leave them out"`
	MissingRates []string        `json:"missingRates,omitempty" jsonschema:"currencies with no exchange rate"`
	ByCurrency   []CurrencyTotal `json:"byCurrency"`
	ByCategory   []CategoryTotal `json:"byCategory,omitempty"`
	Budget       *Money          `json:"budget,omitempty"`
	// Remaining is Budget minus Converted, when every expense was converted.
	Remaining *Money `json:"remaining,omitempty" jsonschema:"budget minus the converted total; absent when complete is false"`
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

// localTime gives a stored local time as it was entered.
func localTime(dt types.DateTime) string {
	return localtime.Format(dt)
}

// localDate gives the day of a stored local time.
func localDate(dt types.DateTime) string {
	return localtime.Day(dt)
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
	return money(expenses.CostOf(record, "cost"))
}

func money(cost *expenses.Cost) *Money {
	if cost == nil {
		return nil
	}
	return &Money{Amount: cost.Value, Currency: cost.Currency}
}

// linkedCost returns the cost of the expense an entry points to, or the
// entry's own cost from before expenses were separate records.
func linkedCost(record *core.Record, index map[string]*core.Record) *Money {
	if expense, ok := index[record.GetString("expenseId")]; ok {
		return costOf(expense)
	}
	return costOf(record)
}

func toTransportation(r *core.Record, index map[string]*core.Record) Transportation {
	return Transportation{
		Id:                  r.Id,
		Type:                r.GetString("type"),
		Origin:              r.GetString("origin"),
		Destination:         r.GetString("destination"),
		Departure:           localTime(r.GetDateTime("departureTime")),
		Arrival:             localTime(r.GetDateTime("arrivalTime")),
		OriginTimezone:      r.GetString("departureTimezone"),
		DestinationTimezone: r.GetString("arrivalTimezone"),
		Cost:                linkedCost(r, index),
		Link:                r.GetString("link"),
		Details:             details(r),
		PortCalls:           portCalls(r),
	}
}

// portCalls gives the ports of a cruise, and nothing for other journeys.
func portCalls(r *core.Record) []PortCall {
	if r.GetString("type") != "cruise" {
		return nil
	}
	metadata := map[string]any{}
	if err := r.UnmarshalJSONField("metadata", &metadata); err != nil {
		return nil
	}
	var out []PortCall
	for _, call := range cruises.PortCalls(metadata) {
		out = append(out, PortCall{Port: call.Port, Arrival: wallText(call.Arrival), AllAboard: wallText(call.AllAboard), Tender: call.Tender})
	}
	return out
}

// wallText gives a wall-clock time as local times are given, or "" when unset.
func wallText(t time.Time) string {
	if t.IsZero() {
		return ""
	}
	return t.Format(localtime.Layout)
}

func toLodging(r *core.Record, index map[string]*core.Record) Lodging {
	return Lodging{
		Id:               r.Id,
		Type:             r.GetString("type"),
		Name:             r.GetString("name"),
		Address:          r.GetString("address"),
		CheckIn:          localTime(r.GetDateTime("startDate")),
		CheckOut:         localTime(r.GetDateTime("endDate")),
		Timezone:         r.GetString("timezone"),
		ConfirmationCode: r.GetString("confirmationCode"),
		Cost:             linkedCost(r, index),
		Link:             r.GetString("link"),
		Details:          details(r),
	}
}

func toActivity(r *core.Record, index map[string]*core.Record) Activity {
	return Activity{
		Id:               r.Id,
		Name:             r.GetString("name"),
		Description:      plainText(r.GetString("description")),
		Address:          r.GetString("address"),
		Start:            localTime(r.GetDateTime("startDate")),
		End:              localTime(r.GetDateTime("endDate")),
		Timezone:         r.GetString("timezone"),
		ConfirmationCode: r.GetString("confirmationCode"),
		Cost:             linkedCost(r, index),
		Link:             r.GetString("link"),
		Details:          details(r),
	}
}

func toExpense(r *core.Record, summary *expenses.Summary) Expense {
	var converted *Money
	if summary != nil {
		if cost, ok := summary.Converted[r.Id]; ok {
			converted = money(&cost)
		}
	}
	return Expense{
		Id:         r.Id,
		Name:       r.GetString("name"),
		Cost:       costOf(r),
		Converted:  converted,
		OccurredOn: localDate(r.GetDateTime("occurredOn")),
		Category:   r.GetString("category"),
		Notes:      plainText(r.GetString("notes")),
	}
}

// totalsFrom gives an expense summary in the tools' shape.
func totalsFrom(summary expenses.Summary) ExpenseTotals {
	out := ExpenseTotals{
		Count:        summary.Count,
		Currency:     summary.Currency,
		Complete:     summary.Complete,
		MissingRates: summary.MissingRates,
		ByCurrency:   []CurrencyTotal{},
		Budget:       money(summary.Budget),
		Remaining:    money(summary.Remaining),
	}
	if summary.Count > 0 {
		out.Converted = &Money{Amount: summary.Total, Currency: summary.Currency}
	}
	for _, total := range summary.ByCurrency {
		out.ByCurrency = append(out.ByCurrency, CurrencyTotal{Currency: total.Currency, Amount: total.Total, Count: total.Count, Converted: total.Converted})
	}
	for _, total := range summary.ByCategory {
		out.ByCategory = append(out.ByCategory, CategoryTotal{Category: total.Category, Amount: total.Total, Count: total.Count})
	}
	return out
}
