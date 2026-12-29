package hooks

import "ganigeorgiev.com/pocketbase/pocketbase/core"

// UseProviderEmail gives an account made by signing in through SSO the email
// address its provider has.
func UseProviderEmail(e *core.RecordAuthWithOAuth2RequestEvent) error {
	delete(e.CreateData, core.FieldNameEmail)
	return e.Next()
}
