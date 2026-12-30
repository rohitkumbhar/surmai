package mcpserver

import (
	"backend/textmatch"
	"context"
	"errors"
	"fmt"
	"slices"
	"sort"
	"strings"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// ---- search_trips

const (
	defaultSearchLimit = 25
	maxSearchLimit     = 100
	maxSearchQuery     = 200
	// words shown on each side of a match in a long text
	matchContext = 12
)

type SearchTripsInput struct {
	Query string `json:"query" jsonschema:"the words to look for, such as 'hotel lisbon', a flight number or a confirmation code. Every word has to match; case and accents do not matter"`
	Limit int    `json:"limit,omitempty" jsonschema:"the most results to return, up to 100. Defaults to 25"`
}

type SearchTripsOutput struct {
	Results []SearchResult `json:"results"`
	Total   int            `json:"total" jsonschema:"how many results matched before the limit was applied"`
}

// SearchResult is a trip, or an entry of one, that matches a search.
type SearchResult struct {
	TripId   string `json:"tripId"`
	TripName string `json:"tripName"`
	Kind     string `json:"kind" jsonschema:"trip, transportation, lodging, activity, expense, todo, packing or idea"`
	Id       string `json:"id" jsonschema:"the id of the trip or entry"`
	Title    string `json:"title"`
	Date     string `json:"date,omitempty" jsonschema:"the day it starts, or the day an expense was paid or a to-do is due, as YYYY-MM-DD"`
	Detail   string `json:"detail,omitempty" jsonschema:"such as the address, the confirmation code or the amount"`
	Match    string `json:"match,omitempty" jsonschema:"the part of the notes or description that matched"`
}

// searchable is something to search: what is said about it in short fields,
// and in longer texts, of which a result only shows the part that matched.
type searchable struct {
	result SearchResult
	fields []string
	texts  []string
}

// searchedTrip is a trip whose entries are searched. Its name and destinations
// count for its entries too, so "hotel lisbon" finds the hotel of a trip to
// Lisbon whose address does not say so.
type searchedTrip struct {
	name    string
	context string
}

func searchTrips(_ context.Context, c *caller, in SearchTripsInput) (SearchTripsOutput, error) {
	query := strings.TrimSpace(in.Query)
	words := strings.Fields(textmatch.Fold(query))
	if len([]rune(strings.Join(words, ""))) < 2 {
		return SearchTripsOutput{}, errors.New("query must be at least two characters")
	}
	if len(query) > maxSearchQuery {
		return SearchTripsOutput{}, fmt.Errorf("query must be at most %d characters", maxSearchQuery)
	}
	limit := in.Limit
	if limit <= 0 {
		limit = defaultSearchLimit
	}
	limit = min(limit, maxSearchLimit)

	trips, candidates, err := c.searchableTrips()
	if err != nil {
		return SearchTripsOutput{}, err
	}
	entries, err := c.searchableEntries()
	if err != nil {
		return SearchTripsOutput{}, err
	}
	candidates = append(candidates, entries...)

	// Results that match on their own come before those that need the name of
	// their trip, and within those the latest come first
	type ranked struct {
		SearchResult
		ownMatch bool
	}
	matched := []ranked{}
	for _, candidate := range candidates {
		trip, visible := trips[candidate.result.TripId]
		if !visible {
			continue
		}
		own := textmatch.Fold(strings.Join(append(slices.Clone(candidate.fields), candidate.texts...), " "))
		found, missing := 0, 0
		for _, word := range words {
			switch {
			case strings.Contains(own, word):
				found++
			case !strings.Contains(trip.context, word):
				missing++
			}
		}
		if found == 0 || missing > 0 {
			continue
		}
		result := candidate.result
		result.TripName = trip.name
		result.Match = excerpt(candidate.texts, words)
		matched = append(matched, ranked{SearchResult: result, ownMatch: found == len(words)})
	}
	sort.SliceStable(matched, func(i, j int) bool {
		if matched[i].ownMatch != matched[j].ownMatch {
			return matched[i].ownMatch
		}
		return matched[i].Date > matched[j].Date
	})

	out := SearchTripsOutput{Results: []SearchResult{}, Total: len(matched)}
	for _, match := range matched[:min(limit, len(matched))] {
		out.Results = append(out.Results, match.SearchResult)
	}
	return out, nil
}

// searchableTrips returns the trips the user may read, by id and to search.
func (c *caller) searchableTrips() (map[string]searchedTrip, []searchable, error) {
	records, err := c.find("trips", nil, "startDay DESC")
	if err != nil {
		return nil, nil, err
	}
	trips := map[string]searchedTrip{}
	found := []searchable{}
	loc, now := zone(c.user), time.Now()
	for _, r := range records {
		summary := c.summarize(r, loc, now)
		destinations := strings.Join(summary.Destinations, "; ")
		trips[r.Id] = searchedTrip{name: summary.Name, context: textmatch.Fold(summary.Name + " " + destinations)}
		found = append(found, searchable{
			result: SearchResult{TripId: r.Id, Kind: "trip", Id: r.Id, Title: summary.Name, Date: summary.StartDate, Detail: destinations},
			fields: []string{summary.Name, destinations},
			texts:  []string{r.GetString("description"), plainText(r.GetString("notes"))},
		})
	}
	return trips, found, nil
}

// searchableEntries returns everything on trips that the user may read.
func (c *caller) searchableEntries() ([]searchable, error) {
	found := []searchable{}
	for _, source := range []struct {
		collection string
		read       func(*core.Record) searchable
	}{
		{"transportations", searchableTransportation},
		{"lodgings", searchableLodging},
		{"activities", searchableActivity},
		{"trip_expenses", searchableExpense},
		{"trip_list_items", searchableListItem},
	} {
		records, err := c.find(source.collection, nil, "created")
		if err != nil {
			return nil, err
		}
		for _, r := range records {
			entry := source.read(r)
			entry.result.TripId = r.GetString("trip")
			entry.result.Id = r.Id
			entry.fields = append(entry.fields, entry.result.Kind, entry.result.Title, entry.result.Detail)
			found = append(found, entry)
		}
	}
	return found, nil
}

func searchableTransportation(r *core.Record) searchable {
	values := details(r)
	// "AT123" also finds the flight saved as "AT 123"
	fields := []string{r.GetString("type"), withoutSpaces(values["flightNumber"])}
	if r.GetString("type") == "cruise" {
		ship, _ := values["ship"].(string)
		fields = append(fields, ship)
		for _, call := range portCalls(r) {
			fields = append(fields, call.Port)
		}
	}
	return searchable{
		result: SearchResult{
			Kind:   "transportation",
			Title:  journeyTitle(r),
			Date:   localDate(r.GetDateTime("departureTime")),
			Detail: summarizeDetails(values),
		},
		fields: fields,
		texts:  noteTexts(values),
	}
}

func searchableLodging(r *core.Record) searchable {
	return searchable{
		result: SearchResult{
			Kind:   "lodging",
			Title:  r.GetString("name"),
			Date:   localDate(r.GetDateTime("startDate")),
			Detail: placeDetail(r),
		},
		fields: []string{r.GetString("type")},
		texts:  noteTexts(details(r)),
	}
}

func searchableActivity(r *core.Record) searchable {
	return searchable{
		result: SearchResult{
			Kind:   "activity",
			Title:  r.GetString("name"),
			Date:   localDate(r.GetDateTime("startDate")),
			Detail: placeDetail(r),
		},
		texts: append(noteTexts(details(r)), plainText(r.GetString("description"))),
	}
}

func searchableExpense(r *core.Record) searchable {
	detail := ""
	if cost := costOf(r); cost != nil {
		detail = strings.TrimSpace(fmt.Sprintf("%.2f %s", cost.Amount, cost.Currency))
	}
	return searchable{
		result: SearchResult{Kind: "expense", Title: r.GetString("name"), Date: localDate(r.GetDateTime("occurredOn")), Detail: detail},
		fields: []string{r.GetString("category")},
		texts:  []string{plainText(r.GetString("notes"))},
	}
}

func searchableListItem(r *core.Record) searchable {
	return searchable{
		result: SearchResult{
			Kind: r.GetString("kind"), Title: r.GetString("name"), Date: localDate(r.GetDateTime("due")), Detail: r.GetString("link"),
		},
		texts: []string{r.GetString("notes")},
	}
}

func placeDetail(r *core.Record) string {
	detail := r.GetString("address")
	if code := r.GetString("confirmationCode"); code != "" {
		detail = strings.TrimPrefix(detail+"; confirmation "+code, "; ")
	}
	return detail
}

func noteTexts(values map[string]any) []string {
	if notes, ok := values["notes"].(string); ok {
		return []string{plainText(notes)}
	}
	return nil
}

func withoutSpaces(value any) string {
	text, _ := value.(string)
	return strings.Join(strings.Fields(text), "")
}

// excerpt gives the words around the first match in the texts.
func excerpt(texts, words []string) string {
	for _, text := range texts {
		parts := strings.Fields(text)
		for i, part := range parts {
			folded := textmatch.Fold(part)
			if !slices.ContainsFunc(words, func(word string) bool { return strings.Contains(folded, word) }) {
				continue
			}
			from, to := max(i-matchContext, 0), min(i+matchContext+1, len(parts))
			found := strings.Join(parts[from:to], " ")
			if from > 0 {
				found = "… " + found
			}
			if to < len(parts) {
				found += " …"
			}
			return found
		}
	}
	return ""
}
