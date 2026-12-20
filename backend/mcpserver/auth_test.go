package mcpserver_test

import (
	"backend/mcpserver"
	"backend/testutil"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/types"
)

const listTools = "tools/list"

func TestMissingTokenIsRejected(t *testing.T) {
	s := newServer(t)

	for name, header := range map[string]string{
		"no header":      "",
		"empty bearer":   "Bearer ",
		"basic auth":     "Basic b3duZXJAZXhhbXBsZS5jb206cGFzc3dvcmQ=",
		"three fields":   "Bearer a b",
		"token, no type": tokens["owner"],
	} {
		t.Run(name, func(t *testing.T) {
			recorder := s.post(header, listTools, map[string]any{})
			if recorder.Code != http.StatusUnauthorized {
				t.Fatalf("expected 401, got %d: %s", recorder.Code, recorder.Body.String())
			}
		})
	}
}

func TestWrongTokenIsRejected(t *testing.T) {
	s := newServer(t)
	owner, err := s.app.FindRecordById("users", ownerId)
	if err != nil {
		t.Fatal(err)
	}

	for name, token := range map[string]string{
		"unknown token":         mcpserver.TokenPrefix + "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
		"token with extra text": tokens["owner"] + "x",
		"truncated token":       tokens["owner"][:len(tokens["owner"])-1],
		"stored hash":           mcpserver.HashToken(tokens["owner"]),
		// a sign-in token from the app is not an MCP token
		"session token": testutil.AuthToken(t, owner),
	} {
		t.Run(name, func(t *testing.T) {
			recorder := s.post("Bearer "+token, listTools, map[string]any{})
			if recorder.Code != http.StatusUnauthorized {
				t.Fatalf("expected 401, got %d: %s", recorder.Code, recorder.Body.String())
			}
			if !strings.Contains(recorder.Header().Get("WWW-Authenticate"), "invalid_token") {
				t.Fatalf("expected an invalid_token challenge, got %q", recorder.Header().Get("WWW-Authenticate"))
			}
		})
	}
}

func TestExpiredTokenIsRejected(t *testing.T) {
	s := newServer(t)

	recorder := s.post("Bearer "+tokens["expired"], listTools, map[string]any{})
	if recorder.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401, got %d", recorder.Code)
	}
}

func TestRevokedTokenIsRejected(t *testing.T) {
	s := newServer(t)
	owner, _ := s.app.FindRecordById("users", ownerId)

	// the token works before it is revoked
	s.rpc(tokens["owner"], listTools, map[string]any{})

	record, err := s.app.FindFirstRecordByData(mcpserver.TokensCollection, "tokenHash", mcpserver.HashToken(tokens["owner"]))
	if err != nil {
		t.Fatal(err)
	}

	// revoking is deleting the token through the collection API, as the settings page does
	deleted := s.client.Request(http.MethodDelete, "/api/collections/mcp_tokens/records/"+record.Id, "", owner)
	if deleted.Code != http.StatusNoContent {
		t.Fatalf("revoking should succeed, got %d: %s", deleted.Code, deleted.Body.String())
	}

	recorder := s.post("Bearer "+tokens["owner"], listTools, map[string]any{})
	if recorder.Code != http.StatusUnauthorized {
		t.Fatalf("a revoked token should be rejected, got %d", recorder.Code)
	}

	// the other users' tokens still work
	s.rpc(tokens["collaborator"], listTools, map[string]any{})
}

func TestDeletedUsersTokensAreRemoved(t *testing.T) {
	s := newServer(t)

	stranger, _ := s.app.FindRecordById("users", strangerId)
	if err := s.app.Delete(stranger); err != nil {
		t.Fatal(err)
	}

	recorder := s.post("Bearer "+tokens["stranger"], listTools, map[string]any{})
	if recorder.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401, got %d", recorder.Code)
	}
}

func TestTokenOfUserWhoMayNotSignInIsRejected(t *testing.T) {
	s := newServer(t)

	// the admin requires verified email, and the owner is no longer verified
	users, _ := s.app.FindCollectionByNameOrId("users")
	users.AuthRule = types.Pointer("verified = true")
	if err := s.app.Save(users); err != nil {
		t.Fatal(err)
	}
	owner, _ := s.app.FindRecordById("users", ownerId)
	owner.Set("verified", false)
	if err := s.app.Save(owner); err != nil {
		t.Fatal(err)
	}

	if recorder := s.post("Bearer "+tokens["owner"], listTools, map[string]any{}); recorder.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401, got %d", recorder.Code)
	}
	// verified users are still let in
	s.rpc(tokens["collaborator"], listTools, map[string]any{})
}

func TestServerIsOffByDefault(t *testing.T) {
	app := testutil.NewApp(t)

	if settings := mcpserver.FetchSettings(app); settings.Enabled || settings.WriteToolsEnabled {
		t.Fatalf("the MCP server should be off by default, got %+v", settings)
	}
}

func TestTurnedOffServerRejectsValidTokens(t *testing.T) {
	s := newServer(t)
	setSettings(t, s.app, mcpserver.Settings{Enabled: false, WriteToolsEnabled: true})

	recorder := s.post("Bearer "+tokens["owner"], listTools, map[string]any{})
	if recorder.Code != http.StatusNotFound {
		t.Fatalf("expected 404, got %d: %s", recorder.Code, recorder.Body.String())
	}
	if !strings.Contains(recorder.Body.String(), "turned off") {
		t.Fatalf("expected an explanation, got %s", recorder.Body.String())
	}
}

func TestOnlyPostIsServed(t *testing.T) {
	s := newServer(t)

	request := httptest.NewRequest(http.MethodGet, mcpserver.Path, nil)
	request.Header.Set("Authorization", "Bearer "+tokens["owner"])
	request.Header.Set("Accept", "text/event-stream")
	if recorder := s.client.Serve(request); recorder.Code != http.StatusMethodNotAllowed {
		t.Fatalf("expected 405, got %d", recorder.Code)
	}
}

func TestTokenUseIsRecorded(t *testing.T) {
	s := newServer(t)

	record, _ := s.app.FindFirstRecordByData(mcpserver.TokensCollection, "tokenHash", mcpserver.HashToken(tokens["traveller"]))
	if !record.GetDateTime("lastUsedAt").IsZero() {
		t.Fatal("a new token should not have been used")
	}

	s.rpc(tokens["traveller"], listTools, map[string]any{})

	record, _ = s.app.FindRecordById(mcpserver.TokensCollection, record.Id)
	if record.GetDateTime("lastUsedAt").IsZero() {
		t.Fatal("lastUsedAt should be set after the token is used")
	}
}

func TestTokensAreStoredHashedAndPrivate(t *testing.T) {
	s := newServer(t)
	owner, _ := s.app.FindRecordById("users", ownerId)
	stranger, _ := s.app.FindRecordById("users", strangerId)

	records, err := s.app.FindAllRecords(mcpserver.TokensCollection)
	if err != nil {
		t.Fatal(err)
	}
	for _, record := range records {
		for _, token := range tokens {
			if record.GetString("tokenHash") == token || strings.Contains(record.GetString("tokenPrefix"), token[len(mcpserver.TokenPrefix)+4:]) {
				t.Fatal("the token secret should not be stored")
			}
		}
	}

	// a user lists only their own tokens, without the hash
	list := testutil.Body(t, s.client.Request(http.MethodGet, "/api/collections/mcp_tokens/records", "", owner))
	if !strings.Contains(list, `"totalItems":3`) || strings.Contains(list, "tokenHash") || strings.Contains(list, "userTokenKey") {
		t.Fatalf("the owner should see their two tokens without hashes, got %s", list)
	}
	mustNotContain(t, "token list", list, strangerId, mcpserver.HashToken(tokens["owner"]))

	// nobody can revoke another user's token
	ownerToken, _ := s.app.FindFirstRecordByData(mcpserver.TokensCollection, "tokenHash", mcpserver.HashToken(tokens["owner"]))
	if code := s.client.Request(http.MethodDelete, "/api/collections/mcp_tokens/records/"+ownerToken.Id, "", stranger).Code; code != http.StatusNotFound {
		t.Fatalf("revoking someone else's token should fail with 404, got %d", code)
	}

	// tokens cannot be created or changed through the collection API
	create := s.client.Request(http.MethodPost, "/api/collections/mcp_tokens/records",
		`{"user":"`+ownerId+`","name":"mine","tokenHash":"`+mcpserver.HashToken("surmai_mcp_chosen")+`"}`, owner)
	if create.Code != http.StatusForbidden {
		t.Fatalf("creating a token record directly should be refused, got %d", create.Code)
	}
	update := s.client.Request(http.MethodPatch, "/api/collections/mcp_tokens/records/"+ownerToken.Id, `{"expiresAt":""}`, owner)
	if update.Code != http.StatusForbidden {
		t.Fatalf("changing a token record should be refused, got %d", update.Code)
	}
}

func TestCreateTokenRoute(t *testing.T) {
	s := newServer(t)
	stranger, _ := s.app.FindRecordById("users", strangerId)

	recorder := s.client.Request(http.MethodPost, "/api/surmai/mcp-tokens", `{"name":"Claude Desktop","expiresInDays":30}`, stranger)
	if recorder.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", recorder.Code, recorder.Body.String())
	}
	created := struct {
		Id, Name, Token, TokenPrefix string
		ExpiresAt                    string
	}{}
	if err := json.Unmarshal(recorder.Body.Bytes(), &created); err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(created.Token, mcpserver.TokenPrefix) || !strings.HasPrefix(created.Token, created.TokenPrefix) {
		t.Fatalf("unexpected token %+v", created)
	}
	if created.Name != "Claude Desktop" || created.ExpiresAt == "" {
		t.Fatalf("unexpected token %+v", created)
	}

	// the new token works, as its owner
	var out struct {
		Trips []struct{ Id string } `json:"trips"`
	}
	s.ok(created.Token, "list_trips", map[string]any{}, &out)
	if len(out.Trips) != 1 || out.Trips[0].Id != strangerTripId {
		t.Fatalf("the new token should see only the stranger's trip, got %+v", out)
	}

	// and the secret is not in the stored record
	record, _ := s.app.FindRecordById(mcpserver.TokensCollection, created.Id)
	if record.GetString("tokenHash") != mcpserver.HashToken(created.Token) {
		t.Fatal("the stored hash should match the token")
	}
}

func TestCreateTokenValidation(t *testing.T) {
	s := newServer(t)
	stranger, _ := s.app.FindRecordById("users", strangerId)

	for body, status := range map[string]int{
		`{"name":""}`:                       http.StatusBadRequest,
		`{"name":"x","expiresInDays":-1}`:   http.StatusBadRequest,
		`{"name":"x","expiresInDays":9999}`: http.StatusBadRequest,
		`not json`:                          http.StatusBadRequest,
		`{"name":"never expires"}`:          http.StatusOK,
	} {
		if code := s.client.Request(http.MethodPost, "/api/surmai/mcp-tokens", body, stranger).Code; code != status {
			t.Errorf("%s: expected %d, got %d", body, status, code)
		}
	}

	if code := s.client.Request(http.MethodPost, "/api/surmai/mcp-tokens", `{"name":"x"}`, nil).Code; code != http.StatusUnauthorized {
		t.Errorf("anonymous: expected 401, got %d", code)
	}
	superuser := testutil.Superuser(t, s.app)
	if code := s.client.Request(http.MethodPost, "/api/surmai/mcp-tokens", `{"name":"x"}`, superuser).Code; code != http.StatusForbidden {
		t.Errorf("superuser: expected 403, got %d", code)
	}

	setSettings(t, s.app, mcpserver.Settings{Enabled: false})
	if code := s.client.Request(http.MethodPost, "/api/surmai/mcp-tokens", `{"name":"x"}`, stranger).Code; code != http.StatusForbidden {
		t.Errorf("turned off: expected 403, got %d", code)
	}
}

func TestStatusRoute(t *testing.T) {
	s := newServer(t)
	stranger, _ := s.app.FindRecordById("users", strangerId)

	body := testutil.Body(t, s.client.Request(http.MethodGet, "/api/surmai/mcp-tokens/status", "", stranger))
	for _, want := range []string{`"enabled":true`, `"writeToolsEnabled":false`, `"maxTokenDays":0`, mcpserver.Path, `"timezone":"Europe/Paris"`, `"timezoneFromProfile":true`} {
		if !strings.Contains(body, want) {
			t.Fatalf("expected %s in the status, got %s", want, body)
		}
	}

	// without a time zone in the profile, the tools use UTC, and the status says so
	stranger.Set("timezone", "")
	if err := s.app.Save(stranger); err != nil {
		t.Fatal(err)
	}
	setSettings(t, s.app, mcpserver.Settings{Enabled: true, MaxTokenDays: 90})
	body = testutil.Body(t, s.client.Request(http.MethodGet, "/api/surmai/mcp-tokens/status", "", stranger))
	for _, want := range []string{`"maxTokenDays":90`, `"timezone":"UTC"`, `"timezoneFromProfile":false`} {
		if !strings.Contains(body, want) {
			t.Fatalf("expected %s in the status, got %s", want, body)
		}
	}

	if code := s.client.Request(http.MethodGet, "/api/surmai/mcp-tokens/status", "", nil).Code; code != http.StatusUnauthorized {
		t.Fatalf("anonymous: expected 401, got %d", code)
	}
}

func TestCreateTokenScope(t *testing.T) {
	s := newServer(t)
	stranger, _ := s.app.FindRecordById("users", strangerId)

	for body, want := range map[string]string{
		`{"name":"default"}`:                     mcpserver.ScopeRead,
		`{"name":"reader","scope":"read"}`:       mcpserver.ScopeRead,
		`{"name":"writer","scope":"read_write"}`: mcpserver.ScopeReadWrite,
	} {
		recorder := s.client.Request(http.MethodPost, "/api/surmai/mcp-tokens", body, stranger)
		if recorder.Code != http.StatusOK || !strings.Contains(recorder.Body.String(), `"scope":"`+want+`"`) {
			t.Errorf("%s: expected scope %s, got %d %s", body, want, recorder.Code, recorder.Body.String())
		}
	}
	if code := s.client.Request(http.MethodPost, "/api/surmai/mcp-tokens", `{"name":"x","scope":"admin"}`, stranger).Code; code != http.StatusBadRequest {
		t.Errorf("an unknown scope should be refused, got %d", code)
	}
	// the scope cannot be changed through the collection API either
	writer, _ := s.app.FindFirstRecordByData(mcpserver.TokensCollection, "name", "reader")
	if code := s.client.Request(http.MethodPatch, "/api/collections/mcp_tokens/records/"+writer.Id, `{"scope":"read_write"}`, stranger).Code; code != http.StatusForbidden {
		t.Errorf("changing the scope should be refused, got %d", code)
	}
}

func TestTokensPerUserAreCapped(t *testing.T) {
	s := newServer(t)
	stranger, _ := s.app.FindRecordById("users", strangerId)

	// the stranger already holds one token from the seed
	for i := 1; i < mcpserver.MaxTokensPerUser; i++ {
		if code := s.client.Request(http.MethodPost, "/api/surmai/mcp-tokens", `{"name":"t"}`, stranger).Code; code != http.StatusOK {
			t.Fatalf("token %d: expected 200, got %d", i+1, code)
		}
	}
	recorder := s.client.Request(http.MethodPost, "/api/surmai/mcp-tokens", `{"name":"one too many"}`, stranger)
	if recorder.Code != http.StatusBadRequest || !strings.Contains(recorder.Body.String(), "Revoke one") {
		t.Fatalf("expected the cap to refuse, got %d %s", recorder.Code, recorder.Body.String())
	}
}

func TestTokenLifetimeLimitAppliesToNewTokens(t *testing.T) {
	s := newServer(t)
	stranger, _ := s.app.FindRecordById("users", strangerId)
	setSettings(t, s.app, mcpserver.Settings{Enabled: true, MaxTokenDays: 30})

	for body, status := range map[string]int{
		`{"name":"never expires"}`:        http.StatusBadRequest,
		`{"name":"x","expiresInDays":0}`:  http.StatusBadRequest,
		`{"name":"x","expiresInDays":31}`: http.StatusBadRequest,
		`{"name":"x","expiresInDays":30}`: http.StatusOK,
		`{"name":"x","expiresInDays":1}`:  http.StatusOK,
	} {
		if code := s.client.Request(http.MethodPost, "/api/surmai/mcp-tokens", body, stranger).Code; code != status {
			t.Errorf("%s: expected %d, got %d", body, status, code)
		}
	}
}

func TestTokenLifetimeDefaultsToAYear(t *testing.T) {
	s := newServer(t)
	stranger, _ := s.app.FindRecordById("users", strangerId)

	// a setting saved before the limit existed, or without it
	record, _ := s.app.FindRecordById("surmai_settings", mcpserver.SettingKey)
	record.Set("value", `{"enabled":true}`)
	if err := s.app.Save(record); err != nil {
		t.Fatal(err)
	}
	if got := mcpserver.FetchSettings(s.app).MaxTokenDays; got != mcpserver.DefaultMaxTokenDays {
		t.Fatalf("expected the default limit of %d days, got %d", mcpserver.DefaultMaxTokenDays, got)
	}

	for body, status := range map[string]int{
		`{"name":"never expires"}`:         http.StatusBadRequest,
		`{"name":"x","expiresInDays":366}`: http.StatusBadRequest,
		`{"name":"x","expiresInDays":365}`: http.StatusOK,
	} {
		if code := s.client.Request(http.MethodPost, "/api/surmai/mcp-tokens", body, stranger).Code; code != status {
			t.Errorf("%s: expected %d, got %d", body, status, code)
		}
	}

	// a limit out of range falls back to the default
	record.Set("value", `{"enabled":true,"maxTokenDays":5000}`)
	if err := s.app.Save(record); err != nil {
		t.Fatal(err)
	}
	if got := mcpserver.FetchSettings(s.app).MaxTokenDays; got != mcpserver.DefaultMaxTokenDays {
		t.Fatalf("expected the default limit of %d days, got %d", mcpserver.DefaultMaxTokenDays, got)
	}
}

func TestTokenLifetimeLimitAppliesToExistingTokens(t *testing.T) {
	s := newServer(t)

	// the owner's token never expires; make it 40 days old
	if _, err := s.app.DB().Update(mcpserver.TokensCollection,
		dbx.Params{"created": types.NowDateTime().AddDate(0, 0, -40).String()},
		dbx.HashExp{"tokenHash": mcpserver.HashToken(tokens["owner"])},
	).Execute(); err != nil {
		t.Fatal(err)
	}

	works := func() bool {
		return s.post("Bearer "+tokens["owner"], listTools, map[string]any{}).Code == http.StatusOK
	}

	if !works() {
		t.Fatal("without a limit, the token should work")
	}

	setSettings(t, s.app, mcpserver.Settings{Enabled: true, MaxTokenDays: 30})
	if works() {
		t.Fatal("a 40 day old token should stop working under a 30 day limit")
	}

	setSettings(t, s.app, mcpserver.Settings{Enabled: true, MaxTokenDays: 60})
	if !works() {
		t.Fatal("a 40 day old token should work under a 60 day limit")
	}
}

// A password change ends the user's sessions; it must end their MCP tokens too,
// or a token minted from a stolen session would outlive the reset.
func TestTokensEndWhenThePasswordChanges(t *testing.T) {
	s := newServer(t)
	owner, _ := s.app.FindRecordById("users", ownerId)
	owner.SetPassword("old-password-123")
	if err := s.app.Save(owner); err != nil {
		t.Fatal(err)
	}
	token, _, err := mcpserver.NewToken(s.app, owner, "before the reset", time.Time{}, "")
	if err != nil {
		t.Fatal(err)
	}
	if code := s.post("Bearer "+token, listTools, map[string]any{}).Code; code != http.StatusOK {
		t.Fatalf("the new token should work, got %d", code)
	}

	// the user changes their password through the API, as the web app does
	body := `{"oldPassword":"old-password-123","password":"new-password-456","passwordConfirm":"new-password-456"}`
	if recorder := s.client.Request(http.MethodPatch, "/api/collections/users/records/"+ownerId, body, owner); recorder.Code != http.StatusOK {
		t.Fatalf("password change failed: %d %s", recorder.Code, recorder.Body.String())
	}

	if code := s.post("Bearer "+token, listTools, map[string]any{}).Code; code != http.StatusUnauthorized {
		t.Fatalf("the token should end with the password change, got %d", code)
	}
	// and the user's tokens are gone from their list
	if left, _ := s.app.FindRecordsByFilter(mcpserver.TokensCollection, "user = {:user}", "", 0, 0, dbx.Params{"user": ownerId}); len(left) != 0 {
		t.Fatalf("expected no tokens left, found %d", len(left))
	}
	// other users' tokens are untouched
	if code := s.post("Bearer "+tokens["collaborator"], listTools, map[string]any{}).Code; code != http.StatusOK {
		t.Fatalf("another user's token should keep working, got %d", code)
	}
}

// The token check does not rely on the hook: a tokenKey changed any other way,
// such as directly in the database, ends the tokens as well.
func TestTokensEndWhenTheTokenKeyChanges(t *testing.T) {
	s := newServer(t)
	if _, err := s.app.DB().Update("users", dbx.Params{"tokenKey": "rotated-key-for-test"}, dbx.HashExp{"id": ownerId}).Execute(); err != nil {
		t.Fatal(err)
	}
	if code := s.post("Bearer "+tokens["owner"], listTools, map[string]any{}).Code; code != http.StatusUnauthorized {
		t.Fatalf("expected 401 after the tokenKey changed, got %d", code)
	}
}

func TestTokensSurviveOtherProfileChanges(t *testing.T) {
	s := newServer(t)
	owner, _ := s.app.FindRecordById("users", ownerId)
	if recorder := s.client.Request(http.MethodPatch, "/api/collections/users/records/"+ownerId, `{"name":"Olivia Owner-Renamed"}`, owner); recorder.Code != http.StatusOK {
		t.Fatalf("profile change failed: %d %s", recorder.Code, recorder.Body.String())
	}
	if code := s.post("Bearer "+tokens["owner"], listTools, map[string]any{}).Code; code != http.StatusOK {
		t.Fatalf("a name change should not end tokens, got %d", code)
	}
}
