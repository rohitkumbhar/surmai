package mcpserver_test

import (
	"backend/mcpserver"
	"backend/testutil"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tests"
)

func TestMain(m *testing.M) { testutil.Main(m) }

const (
	ownerId        = "owner0000000001"
	collaboratorId = "collab000000001"
	travellerId    = "travel000000001"
	strangerId     = "strang000000001"

	tripId         = "trip00000000001" // the owner's, shared with the collaborator and the traveller
	pastTripId     = "pasttrip0000001" // the owner's, long over
	strangerTripId = "strangertrip001"

	transportId = "transport000001"
	lodgingId   = "lodging00000001"
	activityId  = "activity0000001"
	expenseId   = "expense00000001"
	expense2Id  = "expense00000002"
	profileId   = "profile00000001"

	strangerSecret = "STRANGER-SECRET"
)

// tokens holds the secret of each seeded token by name. The seed runs once for
// the template, and every app cloned from it has the same token hashes.
var tokens = map[string]string{}

var seeded = testutil.NewTemplate(seed)

func seed(t testing.TB, app core.App) {
	t.Helper()

	users := map[string]*core.Record{}
	for id, email := range map[string]string{
		ownerId:        "owner@example.com",
		collaboratorId: "collaborator@example.com",
		strangerId:     "stranger@example.com",
	} {
		users[id] = testutil.CreateRecord(t, app, "users", map[string]any{
			"id": id, "email": email, "name": email, "password": testutil.DefaultPassword, "verified": true,
			"timezone": "Europe/Paris",
		})
	}

	// the traveller is on the trip through their traveller profile
	testutil.CreateRecord(t, app, "traveller_profiles", map[string]any{
		"id": profileId, "email": "traveller@example.com", "legalName": "Tia Traveller", "ownerId": ownerId,
		"passports": []map[string]any{{"id": "pp1", "number": "P-0000-SECRET", "expiryDate": "2099-01-01"}},
	})
	users[travellerId] = testutil.CreateRecord(t, app, "users", map[string]any{
		"id": travellerId, "email": "traveller@example.com", "name": "traveller", "password": testutil.DefaultPassword,
		"verified": true, "timezone": "Europe/Paris",
	})

	testutil.CreateTrip(t, app, users[ownerId], map[string]any{
		"id":          tripId,
		"name":        "Paris in June",
		"description": "A week in Paris",
		// what the web app saved in Paris: local midnight and end of day
		"startDate":     "2096-05-31 22:00:00.000Z",
		"endDate":       "2096-06-05 21:59:59.999Z",
		"collaborators": []string{collaboratorId},
		"travellers":    []string{profileId},
		"destinations":  []map[string]any{{"id": "1", "name": "Paris", "countryName": "France", "latitude": "48.85", "longitude": "2.35"}},
		"notes":         "<p>Book the <strong>Louvre</strong> early</p>",
		"budget":        map[string]any{"value": 1000, "currency": "EUR"},
	})
	testutil.CreateRecord(t, app, "trip_expenses", map[string]any{
		"id": expenseId, "trip": tripId, "name": "Flight tickets", "category": "transportation",
		"cost": map[string]any{"value": 300, "currency": "EUR"}, "occurredOn": "2096-05-01 12:00:00.000Z",
	})
	testutil.CreateRecord(t, app, "trip_expenses", map[string]any{
		"id": expense2Id, "trip": tripId, "name": "Museum passes", "category": "activities",
		"cost": map[string]any{"value": 110, "currency": "USD"}, "occurredOn": "2096-06-02 12:00:00.000Z",
	})
	testutil.CreateRecord(t, app, "transportations", map[string]any{
		"id": transportId, "trip": tripId, "type": "flight", "origin": "JFK", "destination": "CDG",
		"departureTime": "2096-06-01 08:00:00.000Z", "arrivalTime": "2096-06-01 15:30:00.000Z",
		"expenseId": expenseId,
		"metadata":  map[string]any{"provider": "Air Test", "flightNumber": "AT 123", "trip": "internal"},
	})
	testutil.CreateRecord(t, app, "lodgings", map[string]any{
		"id": lodgingId, "trip": tripId, "type": "hotel", "name": "Hotel Paris", "address": "1 Rue de Rivoli",
		"confirmationCode": "HP-42",
		"startDate":        "2096-06-01 15:00:00.000Z", "endDate": "2096-06-04 09:00:00.000Z",
	})
	testutil.CreateRecord(t, app, "activities", map[string]any{
		"id": activityId, "trip": tripId, "name": "Louvre", "address": "Rue de Rivoli",
		"startDate": "2096-06-02 07:00:00.000Z", "endDate": "2096-06-02 10:00:00.000Z",
	})

	testutil.CreateTrip(t, app, users[ownerId], map[string]any{
		"id": pastTripId, "name": "Rome long ago",
		"startDate": "2001-03-01 00:00:00.000Z", "endDate": "2001-03-04 00:00:00.000Z",
	})

	testutil.CreateTrip(t, app, users[strangerId], map[string]any{
		"id": strangerTripId, "name": "Stranger trip " + strangerSecret,
		"startDate": "2096-07-01 00:00:00.000Z", "endDate": "2096-07-03 00:00:00.000Z",
		"notes": "<p>" + strangerSecret + "</p>",
	})
	testutil.CreateRecord(t, app, "activities", map[string]any{
		"trip": strangerTripId, "name": "Activity " + strangerSecret, "startDate": "2096-07-02 09:00:00.000Z",
	})
	testutil.CreateRecord(t, app, "trip_expenses", map[string]any{
		"trip": strangerTripId, "name": "Expense " + strangerSecret, "cost": map[string]any{"value": 5, "currency": "EUR"},
	})

	for name, user := range map[string]string{
		"owner": ownerId, "collaborator": collaboratorId, "traveller": travellerId, "stranger": strangerId,
	} {
		// allowed to write, so the write tools are offered when the admin allows them
		token, _, err := mcpserver.NewToken(app, users[user], name+"'s token", time.Time{}, mcpserver.ScopeReadWrite)
		if err != nil {
			t.Fatal(err)
		}
		tokens[name] = token
	}

	readOnly, _, err := mcpserver.NewToken(app, users[ownerId], "read only", time.Time{}, mcpserver.ScopeRead)
	if err != nil {
		t.Fatal(err)
	}
	tokens["owner-read"] = readOnly

	expired, _, err := mcpserver.NewToken(app, users[ownerId], "expired", time.Now().Add(-time.Hour), "")
	if err != nil {
		t.Fatal(err)
	}
	tokens["expired"] = expired

	setSettings(t, app, mcpserver.Settings{Enabled: true})
}

func setSettings(t testing.TB, app core.App, settings mcpserver.Settings) {
	t.Helper()

	record, err := app.FindRecordById("surmai_settings", mcpserver.SettingKey)
	if err != nil {
		t.Fatal(err)
	}
	record.Set("value", settings)
	if err := app.Save(record); err != nil {
		t.Fatal(err)
	}
}

type testServer struct {
	t      *testing.T
	app    *tests.TestApp
	client *testutil.Client
}

func newServer(t *testing.T) *testServer {
	t.Helper()
	app := seeded.App(t)
	return &testServer{t: t, app: app, client: testutil.NewClient(t, app)}
}

// rpcResponse is a JSON-RPC response from the MCP endpoint.
type rpcResponse struct {
	Result *struct {
		Content []struct {
			Type string `json:"type"`
			Text string `json:"text"`
		} `json:"content"`
		StructuredContent json.RawMessage `json:"structuredContent"`
		IsError           bool            `json:"isError"`
		Tools             []struct {
			Name        string         `json:"name"`
			Annotations map[string]any `json:"annotations"`
		} `json:"tools"`
	} `json:"result"`
	Error *struct {
		Code    int    `json:"code"`
		Message string `json:"message"`
	} `json:"error"`
}

// post sends one JSON-RPC request with the given Authorization header value.
func (s *testServer) post(authorization, method string, params any) *httptest.ResponseRecorder {
	s.t.Helper()

	body, err := json.Marshal(map[string]any{"jsonrpc": "2.0", "id": 1, "method": method, "params": params})
	if err != nil {
		s.t.Fatal(err)
	}
	request := httptest.NewRequest(http.MethodPost, mcpserver.Path, strings.NewReader(string(body)))
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Accept", "application/json, text/event-stream")
	request.Header.Set("MCP-Protocol-Version", "2025-11-25")
	if authorization != "" {
		request.Header.Set("Authorization", authorization)
	}
	return s.client.Serve(request)
}

func (s *testServer) rpc(token, method string, params any) rpcResponse {
	s.t.Helper()

	recorder := s.post("Bearer "+token, method, params)
	if recorder.Code != http.StatusOK {
		s.t.Fatalf("%s: status %d: %s", method, recorder.Code, recorder.Body.String())
	}
	var response rpcResponse
	if err := json.Unmarshal(recorder.Body.Bytes(), &response); err != nil {
		s.t.Fatalf("%s: could not read the response %q: %v", method, recorder.Body.String(), err)
	}
	if response.Error != nil {
		s.t.Fatalf("%s: JSON-RPC error %d: %s", method, response.Error.Code, response.Error.Message)
	}
	return response
}

// callResult is the result of a tool call: the structured output, or the error text.
type callResult struct {
	raw     string
	isError bool
	text    string
}

func (s *testServer) call(token, tool string, args map[string]any) callResult {
	s.t.Helper()

	response := s.rpc(token, "tools/call", map[string]any{"name": tool, "arguments": args})
	result := callResult{raw: string(response.Result.StructuredContent), isError: response.Result.IsError}
	for _, content := range response.Result.Content {
		result.text += content.Text
	}
	return result
}

// ok calls a tool, fails on a tool error, and decodes the output into out.
func (s *testServer) ok(token, tool string, args map[string]any, out any) callResult {
	s.t.Helper()

	result := s.call(token, tool, args)
	if result.isError {
		s.t.Fatalf("%s returned an error: %s", tool, result.text)
	}
	if out != nil {
		if err := json.Unmarshal([]byte(result.raw), out); err != nil {
			s.t.Fatalf("%s: could not decode %s: %v", tool, result.raw, err)
		}
	}
	return result
}

func (s *testServer) expectToolError(token, tool string, args map[string]any, contains string) {
	s.t.Helper()

	result := s.call(token, tool, args)
	if !result.isError {
		s.t.Fatalf("%s(%v) should fail, got %s", tool, args, result.raw)
	}
	if !strings.Contains(result.text, contains) {
		s.t.Fatalf("%s(%v) error %q should contain %q", tool, args, result.text, contains)
	}
}

func mustNotContain(t *testing.T, what, text string, forbidden ...string) {
	t.Helper()
	for _, f := range forbidden {
		if strings.Contains(text, f) {
			t.Fatalf("%s leaked %q: %s", what, f, text)
		}
	}
}

func pretty(v any) string {
	b, _ := json.MarshalIndent(v, "", "  ")
	return fmt.Sprint(string(b))
}
