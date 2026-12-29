package mcpserver

import (
	"backend/access"
	"errors"
	"net/http"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"github.com/modelcontextprotocol/go-sdk/mcp"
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
	// the tool call being answered, for a tool that asks the user something
	request *mcp.CallToolRequest
}

func (c *caller) requestInfo() *core.RequestInfo {
	return access.RequestInfo(c.user)
}

// find returns the records of a collection matching where that the collection's
// list rule lets the user see.
func (c *caller) find(collectionName string, where dbx.Expression, orderBy string) ([]*core.Record, error) {
	return access.Find(c.app, c.user, collectionName, access.Query{Where: where, OrderBy: orderBy})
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
