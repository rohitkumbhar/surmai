package mcpserver

import (
	"context"
	"errors"
	"fmt"
	"html"
	"slices"
	"strings"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"github.com/modelcontextprotocol/go-sdk/mcp"
)

// The tools that change a trip. They are only offered when the admin turns on
// write tools in the MCP server settings, and only the trip's owner and
// collaborators may use them, as in the app.

// ExpenseCategories are the categories the expenses page offers.
var ExpenseCategories = []string{
	"lodging", "transportation", "food", "entertainment", "shopping", "activities",
	"healthcare", "communication", "insurance", "visa_fees", "souvenirs", "tips", "other",
}

var additive = &mcp.ToolAnnotations{ReadOnlyHint: false, DestructiveHint: new(false), IdempotentHint: false, OpenWorldHint: new(false)}

func addWriteTools(server *mcp.Server, app core.App) {
	mcp.AddTool(server, &mcp.Tool{
		Name:        "add_expense",
		Title:       "Add an expense",
		Description: "Adds an expense to a trip. Only the trip's owner and collaborators can add expenses.",
		Annotations: additive,
	}, withCaller(app, addExpense))

	mcp.AddTool(server, &mcp.Tool{
		Name:        "add_trip_note",
		Title:       "Add to the trip notes",
		Description: "Appends a paragraph of plain text to a trip's notes. Existing notes are kept. Only the trip's owner and collaborators can change notes.",
		Annotations: additive,
	}, withCaller(app, addTripNote))
}

// ---- add_expense

type AddExpenseInput struct {
	TripId     string  `json:"tripId" jsonschema:"the trip id, from list_trips"`
	Name       string  `json:"name" jsonschema:"what the expense was for"`
	Amount     float64 `json:"amount" jsonschema:"the amount paid, a positive number"`
	Currency   string  `json:"currency" jsonschema:"ISO 4217 currency code such as EUR"`
	OccurredOn string  `json:"occurredOn,omitempty" jsonschema:"the day it was paid, as YYYY-MM-DD in the user's time zone. Defaults to today"`
	Category   string  `json:"category,omitempty" jsonschema:"one of lodging, transportation, food, entertainment, shopping, activities, healthcare, communication, insurance, visa_fees, souvenirs, tips or other. Defaults to other"`
	Notes      string  `json:"notes,omitempty"`
}

type AddExpenseOutput struct {
	Expense Expense `json:"expense"`
	TripId  string  `json:"tripId"`
}

func addExpense(_ context.Context, c *caller, in AddExpenseInput) (AddExpenseOutput, error) {
	trip, err := c.writableTrip(in.TripId)
	if err != nil {
		return AddExpenseOutput{}, err
	}

	name := strings.TrimSpace(in.Name)
	if name == "" {
		return AddExpenseOutput{}, errors.New("name is required")
	}
	if in.Amount <= 0 {
		return AddExpenseOutput{}, errors.New("amount must be a positive number")
	}
	currency := strings.ToUpper(strings.TrimSpace(in.Currency))
	if len(currency) != 3 {
		return AddExpenseOutput{}, errors.New("currency must be a three letter ISO 4217 code such as EUR")
	}
	category := strings.ToLower(strings.TrimSpace(in.Category))
	if category == "" {
		category = "other"
	}
	if !slices.Contains(ExpenseCategories, category) {
		return AddExpenseOutput{}, fmt.Errorf("category must be one of %s", strings.Join(ExpenseCategories, ", "))
	}

	// The day is stored as midnight written as UTC, as the web app's expense
	// form does; today is the user's today.
	today := time.Now().In(zone(c.user))
	occurredOn := time.Date(today.Year(), today.Month(), today.Day(), 0, 0, 0, 0, time.UTC)
	if in.OccurredOn != "" {
		day, err := time.Parse(dateLayout, strings.TrimSpace(in.OccurredOn))
		if err != nil {
			return AddExpenseOutput{}, fmt.Errorf("occurredOn must be YYYY-MM-DD, not %q", in.OccurredOn)
		}
		occurredOn = day
	}

	collection, err := c.app.FindCollectionByNameOrId("trip_expenses")
	if err != nil {
		return AddExpenseOutput{}, err
	}
	record := core.NewRecord(collection)
	record.Set("trip", trip.Id)
	record.Set("name", name)
	record.Set("cost", map[string]any{"value": in.Amount, "currency": currency})
	record.Set("occurredOn", occurredOn)
	record.Set("category", category)
	if notes := strings.TrimSpace(in.Notes); notes != "" {
		record.Set("notes", notes)
	}
	if err := c.app.Save(record); err != nil {
		return AddExpenseOutput{}, fmt.Errorf("could not save the expense: %w", err)
	}

	return AddExpenseOutput{Expense: toExpense(record, nil), TripId: trip.Id}, nil
}

// ---- add_trip_note

type AddTripNoteInput struct {
	TripId string `json:"tripId" jsonschema:"the trip id, from list_trips"`
	Text   string `json:"text" jsonschema:"the plain text to add; blank lines start new paragraphs"`
}

type AddTripNoteOutput struct {
	TripId string `json:"tripId"`
	Notes  string `json:"notes" jsonschema:"the trip notes after the change, as plain text"`
}

func addTripNote(_ context.Context, c *caller, in AddTripNoteInput) (AddTripNoteOutput, error) {
	trip, err := c.writableTrip(in.TripId)
	if err != nil {
		return AddTripNoteOutput{}, err
	}

	text := strings.TrimSpace(in.Text)
	if text == "" {
		return AddTripNoteOutput{}, errors.New("text is required")
	}

	// notes are rich text, so the plain text is escaped into paragraphs
	var added strings.Builder
	for _, paragraph := range strings.Split(strings.ReplaceAll(text, "\r\n", "\n"), "\n\n") {
		if paragraph = strings.TrimSpace(paragraph); paragraph != "" {
			added.WriteString("<p>" + strings.ReplaceAll(html.EscapeString(paragraph), "\n", "<br>") + "</p>")
		}
	}

	trip.Set("notes", trip.GetString("notes")+added.String())
	if err := c.app.Save(trip); err != nil {
		return AddTripNoteOutput{}, fmt.Errorf("could not save the notes: %w", err)
	}

	return AddTripNoteOutput{TripId: trip.Id, Notes: plainText(trip.GetString("notes"))}, nil
}

func (c *caller) writableTrip(tripId string) (*core.Record, error) {
	trip, err := c.trip(tripId)
	if err != nil {
		return nil, err
	}
	if !c.canUpdate(trip) {
		return nil, errNotWritable
	}
	return trip, nil
}
