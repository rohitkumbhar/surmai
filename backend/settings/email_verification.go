package settings

import (
	"strings"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// RequiresVerifiedEmail reports whether only verified accounts may sign in. The
// admin setting is PocketBase's own sign-in rule on the users collection, so it
// can equally be changed from the PocketBase dashboard.
func RequiresVerifiedEmail(users *core.Collection) bool {
	return users.AuthRule != nil && strings.Contains(*users.AuthRule, "verified")
}
