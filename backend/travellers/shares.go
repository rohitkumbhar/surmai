package travellers

import (
	"encoding/json"
	"math"
	"sort"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// The shares of an expense are JSON: [{"travellerId": "...", "amount": 12.5}].
// They are read as maps, so that anything else stored with a share is kept.
const travellerKey = "travellerId"

type expenseShares struct {
	expense *core.Record
	shares  []map[string]any
}

// findShares returns the expenses in which one of the profiles has a share.
func findShares(app core.App, ids []string) ([]expenseShares, error) {
	wanted := map[string]bool{}
	mentions := make([]dbx.Expression, 0, len(ids))
	for _, id := range ids {
		wanted[id] = true
		mentions = append(mentions, dbx.Like("splits", id))
	}
	records := []*core.Record{}
	if err := app.RecordQuery(expensesCollection).AndWhere(dbx.Or(mentions...)).OrderBy("id").All(&records); err != nil {
		return nil, err
	}

	found := []expenseShares{}
	for _, record := range records {
		shares := sharesOf(record)
		for _, share := range shares {
			if id, _ := share[travellerKey].(string); wanted[id] {
				found = append(found, expenseShares{expense: record, shares: shares})
				break
			}
		}
	}
	return found, nil
}

func sharesOf(expense *core.Record) []map[string]any {
	var shares []map[string]any
	_ = expense.UnmarshalJSONField("splits", &shares)
	return shares
}

func amountOf(share map[string]any) float64 {
	amount, _ := share["amount"].(float64)
	return amount
}

// owedBy returns the expenses in which the traveler has a share of more than
// nothing. A share of nothing can go: the others still add up to the same.
func owedBy(expenses []expenseShares, id string) []expenseShares {
	owing := []expenseShares{}
	for _, entry := range expenses {
		for _, share := range entry.shares {
			if share[travellerKey] == id && amountOf(share) != 0 {
				owing = append(owing, entry)
				break
			}
		}
	}
	return owing
}

// redirectShares replaces profiles in the shares of an expense. When that gives
// someone two shares they become one of both amounts, so that the shares
// still add up to the same total. A share replaced by "" is taken out.
func redirectShares(shares []map[string]any, to map[string]string) (result []map[string]any, changed bool) {
	result = make([]map[string]any, 0, len(shares))
	position := map[string]int{}
	for _, share := range shares {
		id, _ := share[travellerKey].(string)
		if other, ok := to[id]; ok && other != id {
			changed = true
			if other == "" {
				continue
			}
			copied := make(map[string]any, len(share))
			for key, value := range share {
				copied[key] = value
			}
			copied[travellerKey] = other
			share, id = copied, other
		}
		if first, ok := position[id]; ok && id != "" {
			changed = true
			combined := make(map[string]any, len(result[first]))
			for key, value := range result[first] {
				combined[key] = value
			}
			// Adding cents as floating point leaves noise far behind the comma
			combined["amount"] = math.Round((amountOf(combined)+amountOf(share))*1e6) / 1e6
			result[first] = combined
			continue
		}
		position[id] = len(result)
		result = append(result, share)
	}
	return result, changed
}

func (r *references) repointShares(app core.App, to map[string]string) error {
	for _, entry := range r.expenses {
		shares, changed := redirectShares(entry.shares, to)
		if !changed {
			continue
		}
		encoded, err := json.Marshal(shares)
		if err != nil {
			return err
		}
		if err := setColumn(app, entry.expense, "splits", string(encoded)); err != nil {
			return err
		}
	}
	return nil
}

// expenseItems lists expenses with the trip each belongs to, by trip.
func expenseItems(expenses []expenseShares, trips []*core.Record) []ExpenseItem {
	names := map[string]string{}
	for _, trip := range trips {
		names[trip.Id] = trip.GetString("name")
	}
	items := make([]ExpenseItem, 0, len(expenses))
	for _, entry := range expenses {
		items = append(items, ExpenseItem{
			Id:   entry.expense.Id,
			Name: entry.expense.GetString("name"),
			Trip: names[entry.expense.GetString("trip")],
		})
	}
	sort.SliceStable(items, func(i, j int) bool { return items[i].Trip < items[j].Trip })
	return items
}

// ExpenseItem is an expense and the name of its trip.
type ExpenseItem struct {
	Id   string `json:"id"`
	Name string `json:"name"`
	Trip string `json:"trip"`
}
