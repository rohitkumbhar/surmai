package mcpserver

import (
	"errors"
	"net/http"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/search"
)

// errTripNotFound is returned for a trip that does not exist and for one the
// user may not read, so a caller cannot tell the two apart.
var errTripNotFound = errors.New("trip not found, or you do not have access to it")

// errNotWritable is returned when the user may read a trip but not change it.
var errNotWritable = errors.New("you can view this trip but not change it; only its owner and collaborators can")

// caller reads records as one user, applying each collection's API rules the
// way the REST API does for that user's requests.
type caller struct {
	app  core.App
	user *core.Record
}

func (c *caller) requestInfo() *core.RequestInfo {
	return &core.RequestInfo{
		Context: core.RequestInfoContextDefault,
		Method:  http.MethodGet,
		Auth:    c.user,
		Query:   map[string]string{},
		Headers: map[string]string{},
		Body:    map[string]any{},
	}
}

// find returns the records of a collection matching where that the collection's
// list rule lets the user see. A nil rule, which only lets superusers in,
// returns nothing.
func (c *caller) find(collectionName string, where dbx.Expression, orderBy string) ([]*core.Record, error) {
	collection, err := c.app.FindCollectionByNameOrId(collectionName)
	if err != nil {
		return nil, err
	}
	if collection.ListRule == nil {
		return []*core.Record{}, nil
	}

	query := c.app.RecordQuery(collection)
	if where != nil {
		query.AndWhere(where)
	}
	if orderBy != "" {
		query.OrderBy(orderBy)
	}

	if *collection.ListRule != "" {
		resolver := core.NewRecordFieldResolver(c.app, collection, c.requestInfo(), true)
		expr, err := search.FilterData(*collection.ListRule).BuildExpr(resolver)
		if err != nil {
			return nil, err
		}
		if err := resolver.UpdateQuery(query); err != nil {
			return nil, err
		}
		query.AndWhere(expr)
	}

	records := []*core.Record{}
	if err := query.All(&records); err != nil {
		return nil, err
	}
	return records, nil
}

// trip returns a trip the user may read.
func (c *caller) trip(tripId string) (*core.Record, error) {
	trip, err := c.app.FindRecordById("trips", tripId)
	if err != nil {
		return nil, errTripNotFound
	}

	allowed, err := c.app.CanAccessRecord(trip, c.requestInfo(), trip.Collection().ViewRule)
	if err != nil || !allowed {
		return nil, errTripNotFound
	}
	return trip, nil
}

// canUpdate reports whether the user may change the trip and add records to it.
// The create rules of the collections holding a trip's contents are the same
// as the trip's update rule.
func (c *caller) canUpdate(trip *core.Record) bool {
	info := c.requestInfo()
	info.Method = http.MethodPatch
	allowed, err := c.app.CanAccessRecord(trip, info, trip.Collection().UpdateRule)
	return err == nil && allowed
}

// tripContents returns the records of a trip child collection the user may read.
func (c *caller) tripContents(collectionName string, trip *core.Record, orderBy string) ([]*core.Record, error) {
	return c.find(collectionName, dbx.HashExp{collectionName + ".trip": trip.Id}, orderBy)
}
