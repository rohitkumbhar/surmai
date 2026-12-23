// Package access reads records as one user, applying each collection's API
// rules the way the REST API does for that user's requests. Server code that
// answers for a user, such as the MCP tools and the expense summaries, uses it
// so that it can never show more than the collection API would.
package access

import (
	"net/http"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/search"
)

// RequestInfo describes a GET request made by the user, for evaluating rules.
func RequestInfo(user *core.Record) *core.RequestInfo {
	return &core.RequestInfo{
		Context: core.RequestInfoContextDefault,
		Method:  http.MethodGet,
		Auth:    user,
		Query:   map[string]string{},
		Headers: map[string]string{},
		Body:    map[string]any{},
	}
}

// Query narrows down the records Find returns. Where is a plain database
// expression; Filter is a PocketBase filter, which can follow relations such as
// trip.startDate, with its placeholders in Params.
type Query struct {
	Where   dbx.Expression
	Filter  string
	Params  dbx.Params
	OrderBy string
}

// Find returns the records of a collection matching the query that the
// collection's list rule lets the user see. A nil rule, which only lets
// superusers in, returns nothing.
func Find(app core.App, user *core.Record, collectionName string, q Query) ([]*core.Record, error) {
	collection, err := app.FindCollectionByNameOrId(collectionName)
	if err != nil {
		return nil, err
	}
	if collection.ListRule == nil {
		return []*core.Record{}, nil
	}

	query := app.RecordQuery(collection)
	if q.Where != nil {
		query.AndWhere(q.Where)
	}
	if q.OrderBy != "" {
		query.OrderBy(q.OrderBy)
	}

	resolver := core.NewRecordFieldResolver(app, collection, RequestInfo(user), true)
	filters := []string{}
	if *collection.ListRule != "" {
		filters = append(filters, *collection.ListRule)
	}
	if q.Filter != "" {
		filters = append(filters, q.Filter)
	}
	for _, filter := range filters {
		expr, err := search.FilterData(filter).BuildExpr(resolver, q.Params)
		if err != nil {
			return nil, err
		}
		query.AndWhere(expr)
	}
	if len(filters) > 0 {
		if err := resolver.UpdateQuery(query); err != nil {
			return nil, err
		}
	}

	records := []*core.Record{}
	if err := query.All(&records); err != nil {
		return nil, err
	}
	return records, nil
}

// CanEditTrip reports whether the user may change the trip and what is on it:
// its owner and its collaborators may, someone who is only a traveller on it
// may not.
func CanEditTrip(app core.App, user *core.Record, trip *core.Record) (bool, error) {
	return app.CanAccessRecord(trip, RequestInfo(user), trip.Collection().UpdateRule)
}
