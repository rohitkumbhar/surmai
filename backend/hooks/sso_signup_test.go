package hooks_test

import (
	"backend/testutil"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tests"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/types"
)

// The rules src/lib/api/pocketbase/settings.ts saves.
const (
	ssoSignupRule  = `@request.context = "oauth2"`
	formSignupRule = `@request.context != "oauth2"`
)

// useProvider sets up SSO with a provider that signs everyone in as the given
// address, and the rule for who may sign up.
func useProvider(t testing.TB, app *tests.TestApp, createRule *string, email string, emailVerified bool) {
	t.Helper()

	answer := func(body map[string]any) http.HandlerFunc {
		return func(w http.ResponseWriter, _ *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(body)
		}
	}
	mux := http.NewServeMux()
	mux.Handle("/token", answer(map[string]any{"access_token": "token", "token_type": "Bearer", "expires_in": 3600}))
	mux.Handle("/user", answer(map[string]any{"sub": "id-1", "email": email, "email_verified": emailVerified}))
	provider := httptest.NewServer(mux)
	t.Cleanup(provider.Close)

	users, err := app.FindCollectionByNameOrId("users")
	if err != nil {
		t.Fatal(err)
	}
	users.CreateRule = createRule
	users.OAuth2.Enabled = true
	users.OAuth2.Providers = []core.OAuth2ProviderConfig{{
		Name: "oidc", ClientId: "id", ClientSecret: "secret",
		AuthURL: provider.URL + "/auth", TokenURL: provider.URL + "/token", UserInfoURL: provider.URL + "/user",
	}}
	if err := app.Save(users); err != nil {
		t.Fatal(err)
	}
}

func signInWithProvider(t testing.TB, app *tests.TestApp, createData string) int {
	t.Helper()

	return testutil.NewClient(t, app).Request(http.MethodPost, "/api/collections/users/auth-with-oauth2",
		fmt.Sprintf(`{"provider":"oidc","code":"c","codeVerifier":"v","redirectURL":"http://localhost","createData":%s}`,
			createData), nil).Code
}

func TestSSOSignup(t *testing.T) {
	for _, test := range []struct {
		name          string
		createRule    *string
		emailVerified bool
		wantSSO       int
		wantForm      int
	}{
		{"signups off", nil, true, http.StatusForbidden, http.StatusForbidden},
		{"only through SSO", types.Pointer(ssoSignupRule), true, http.StatusOK, http.StatusBadRequest},
		{"address not verified by the provider", types.Pointer(ssoSignupRule), false, http.StatusBadRequest, http.StatusBadRequest},
		{"only with the form", types.Pointer(formSignupRule), true, http.StatusBadRequest, http.StatusOK},
		{"signups on", types.Pointer(""), true, http.StatusOK, http.StatusOK},
	} {
		t.Run(test.name, func(t *testing.T) {
			app := testutil.NewApp(t)
			useProvider(t, app, test.createRule, "bob@example.com", test.emailVerified)

			if got := signInWithProvider(t, app, `{"emailVisibility":true}`); got != test.wantSSO {
				t.Errorf("SSO = %d, want %d", got, test.wantSSO)
			}
			if _, got := signUp(t, app, "carol@example.com", `,"context":"oauth2"`); got != test.wantForm {
				t.Errorf("registration form = %d, want %d", got, test.wantForm)
			}
		})
	}
}

func TestSSOSignInWithAnAccountWhileSignupsAreOff(t *testing.T) {
	app := testutil.NewApp(t)
	testutil.CreateUser(t, app, "bob@example.com")
	useProvider(t, app, nil, "bob@example.com", true)

	if got := signInWithProvider(t, app, `{}`); got != http.StatusOK {
		t.Errorf("sign in = %d, want 200", got)
	}
}

func TestSSOAccountHasTheProvidersEmail(t *testing.T) {
	for _, createRule := range []string{"", ssoSignupRule} {
		t.Run(createRule, func(t *testing.T) {
			app := testutil.NewApp(t)
			useProvider(t, app, &createRule, "bob@example.com", true)

			if got := signInWithProvider(t, app, `{"email":"carol@example.com"}`); got != http.StatusOK {
				t.Fatalf("sign in = %d, want 200", got)
			}

			if _, err := app.FindAuthRecordByEmail("users", "bob@example.com"); err != nil {
				t.Error("the account does not have the provider's address")
			}
		})
	}
}
