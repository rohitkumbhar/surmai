package mcpserver_test

import (
	"backend/testutil"
	"testing"
)

// Albums are shared with the people on a trip, not with the AI services they use.
func TestToolsDoNotTellOfPhotoAlbums(t *testing.T) {
	s := newServer(t)
	const secret = "ALBUM-SECRET"
	testutil.CreateRecord(t, s.app, "trip_albums", map[string]any{
		"trip": tripId, "addedBy": ownerId, "name": secret, "server": "https://" + secret + ".example",
		"albumId": testutil.PhotoId(1), "linkKind": "key", "linkSecret": secret,
	})
	for tool, arguments := range map[string]map[string]any{
		"get_trip":      {"tripId": tripId},
		"get_itinerary": {"tripId": tripId},
		"search_trips":  {"query": secret},
		"list_trips":    {},
		"check_trip":    {"tripId": tripId},
	} {
		result := s.call(tokens["owner"], tool, arguments)
		mustNotContain(t, tool, result.raw, secret)
	}
}
