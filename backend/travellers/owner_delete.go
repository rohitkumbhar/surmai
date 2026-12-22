package travellers

import (
	"net/http"

	"backend/access"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/router"
)

const sharesMessage = "This traveler has a share in an expense, so the profile cannot be deleted. Change how the expense is split first."

// sharesError tells a client which expenses keep a profile from being deleted.
type sharesError struct {
	expenses []ExpenseItem
	// How many more there are, on trips the user cannot see
	hidden int
}

func (sharesError) Code() string  { return "traveller_has_shares" }
func (sharesError) Error() string { return sharesMessage }
func (e sharesError) Params() map[string]any {
	return map[string]any{"expenses": e.expenses, "hidden": e.hidden}
}

// guardDelete holds a deletion through the collection API, which is how an
// owner deletes a profile, to the rule administrators have: not while the
// traveler has a share in an expense. PocketBase takes the profile off trips
// and bookings by itself, but does not know of the ids in the shares, so shares
// of nothing are taken out here, in the same transaction.
//
// It is bound to the request, not to the record, so that the server's own
// deletions, such as resetting the demo data, are not held up.
func guardDelete(e *core.RecordRequestEvent) error {
	app := e.App
	defer func() { e.App = app }()

	return app.RunInTransaction(func(txApp core.App) error {
		e.App = txApp
		id := e.Record.Id
		expenses, err := findShares(txApp, []string{id})
		if err != nil {
			return asApiError(err)
		}
		if owing := owedBy(expenses, id); len(owing) > 0 {
			refusal, err := describeShares(e, owing)
			if err != nil {
				return asApiError(err)
			}
			return router.NewApiError(http.StatusConflict, sharesMessage, map[string]any{"shares": refusal})
		}
		found := &references{expenses: expenses}
		if err := found.repointShares(txApp, map[string]string{id: ""}); err != nil {
			return asApiError(err)
		}
		return e.Next()
	})
}

// describeShares names the expenses whoever is asking can see, and counts the
// others: a profile can be on trips its owner has no access to.
func describeShares(e *core.RecordRequestEvent, expenses []expenseShares) (sharesError, error) {
	expenseIds, tripIds := []any{}, []any{}
	for _, entry := range expenses {
		expenseIds = append(expenseIds, entry.expense.Id)
		tripIds = append(tripIds, entry.expense.GetString("trip"))
	}

	find := func(collection string, ids []any) ([]*core.Record, error) {
		where := dbx.In(collection+".id", ids...)
		if e.HasSuperuserAuth() {
			records := []*core.Record{}
			err := e.App.RecordQuery(collection).AndWhere(where).All(&records)
			return records, err
		}
		return access.Find(e.App, e.Auth, collection, access.Query{Where: where})
	}
	trips, err := find("trips", tripIds)
	if err != nil {
		return sharesError{}, err
	}
	readable, err := find(expensesCollection, expenseIds)
	if err != nil {
		return sharesError{}, err
	}

	visible := map[string]bool{}
	for _, record := range append(trips, readable...) {
		visible[record.Id] = true
	}
	shown := []expenseShares{}
	for _, entry := range expenses {
		if visible[entry.expense.Id] && visible[entry.expense.GetString("trip")] {
			shown = append(shown, entry)
		}
	}
	return sharesError{expenses: expenseItems(shown, trips), hidden: len(expenses) - len(shown)}, nil
}
