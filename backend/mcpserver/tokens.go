package mcpserver

import (
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"net/http"
	"strings"
	"time"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/types"
)

const (
	// TokensCollection holds the personal access tokens.
	TokensCollection = "mcp_tokens"

	// TokenPrefix starts every token, so that a leaked one is easy to recognise.
	TokenPrefix = "surmai_mcp_"

	// how many characters of the token are kept in clear, for display
	displayedLength = len(TokenPrefix) + 4

	// lastUsedAt is updated at most this often, to keep writes off the read path
	lastUsedResolution = time.Minute

	// ScopeRead tokens are offered the read tools only. It is the default.
	ScopeRead = "read"
	// ScopeReadWrite tokens are also offered the write tools, when the admin
	// allows them.
	ScopeReadWrite = "read_write"

	// MaxTokensPerUser is how many tokens one user may hold.
	MaxTokensPerUser = 20
)

// ErrInvalidScope is returned for a scope other than read or read_write.
var ErrInvalidScope = errors.New("scope must be read or read_write")

// ErrInvalidToken is returned for a token that is unknown, revoked, expired or
// whose user may not sign in.
var ErrInvalidToken = errors.New("invalid token")

// HashToken returns the stored form of a token. Tokens hold 256 random bits,
// so a plain SHA-256 is enough and lets a token be looked up by its hash.
func HashToken(token string) string {
	sum := sha256.Sum256([]byte(token))
	return hex.EncodeToString(sum[:])
}

// NewToken generates a token and stores its hash for the user. The returned
// secret is shown to the user once and cannot be read back. An empty scope
// means ScopeRead.
func NewToken(app core.App, user *core.Record, name string, expiresAt time.Time, scope string) (string, *core.Record, error) {
	if scope == "" {
		scope = ScopeRead
	}
	if scope != ScopeRead && scope != ScopeReadWrite {
		return "", nil, ErrInvalidScope
	}

	collection, err := app.FindCollectionByNameOrId(TokensCollection)
	if err != nil {
		return "", nil, err
	}

	secret := make([]byte, 32)
	if _, err := rand.Read(secret); err != nil {
		return "", nil, err
	}
	token := TokenPrefix + base64.RawURLEncoding.EncodeToString(secret)

	record := core.NewRecord(collection)
	record.Set("user", user.Id)
	record.Set("name", strings.TrimSpace(name))
	record.Set("tokenHash", HashToken(token))
	record.Set("tokenPrefix", token[:displayedLength])
	record.Set("userTokenKey", HashToken(user.TokenKey()))
	record.Set("scope", scope)
	if !expiresAt.IsZero() {
		record.Set("expiresAt", expiresAt)
	}

	if err := app.Save(record); err != nil {
		return "", nil, err
	}

	return token, record, nil
}

// UserForToken returns the user a token belongs to. It fails with
// ErrInvalidToken unless the token exists, has not expired (by its own expiry
// or the site's lifetime limit), was made since the user last changed their
// password or email, and its user is
// still allowed to sign in, for example with a verified email when the site
// requires one.
func UserForToken(app core.App, token string) (*core.Record, *core.Record, error) {
	if !strings.HasPrefix(token, TokenPrefix) {
		return nil, nil, ErrInvalidToken
	}

	tokenRecord, err := app.FindFirstRecordByData(TokensCollection, "tokenHash", HashToken(token))
	if err != nil {
		return nil, nil, ErrInvalidToken
	}

	if expires := FetchSettings(app).expiry(tokenRecord); !expires.IsZero() && expires.Before(time.Now()) {
		return nil, nil, ErrInvalidToken
	}

	user, err := app.FindRecordById("users", tokenRecord.GetString("user"))
	if err != nil {
		return nil, nil, ErrInvalidToken
	}

	// a password or email change, or signing out everywhere, gives the user a
	// new tokenKey, which ends their MCP tokens as it ends their sessions
	if subtle.ConstantTimeCompare([]byte(tokenRecord.GetString("userTokenKey")), []byte(HashToken(user.TokenKey()))) != 1 {
		return nil, nil, ErrInvalidToken
	}

	// the same check PocketBase makes before it issues a sign-in token
	allowed, err := app.CanAccessRecord(user, &core.RequestInfo{Context: core.RequestInfoContextDefault}, user.Collection().AuthRule)
	if err != nil || !allowed {
		return nil, nil, ErrInvalidToken
	}

	touch(app, tokenRecord)

	return user, tokenRecord, nil
}

// touch records when the token was last used, without running record hooks.
func touch(app core.App, tokenRecord *core.Record) {
	lastUsed := tokenRecord.GetDateTime("lastUsedAt")
	if !lastUsed.IsZero() && time.Since(lastUsed.Time()) < lastUsedResolution {
		return
	}

	_, err := app.DB().Update(TokensCollection,
		dbx.Params{"lastUsedAt": types.NowDateTime().String()},
		dbx.HashExp{"id": tokenRecord.Id},
	).Execute()
	if err != nil {
		app.Logger().Warn("Could not record MCP token use", "token", tokenRecord.Id, "error", err)
	}
}

// scopeOf returns the scope of the token a request carries, without checking
// the token: the endpoint's verifier does that. Anything it cannot read is
// ScopeRead, so a request never gets write tools by mistake.
func scopeOf(app core.App, r *http.Request) string {
	token, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	if !ok || !strings.HasPrefix(token, TokenPrefix) {
		return ScopeRead
	}
	record, err := app.FindFirstRecordByData(TokensCollection, "tokenHash", HashToken(strings.TrimSpace(token)))
	if err != nil || record.GetString("scope") != ScopeReadWrite {
		return ScopeRead
	}
	return ScopeReadWrite
}
