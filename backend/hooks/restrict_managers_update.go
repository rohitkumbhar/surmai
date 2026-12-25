package hooks

import (
	"errors"
	"fmt"
	"slices"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// RestrictManagersUpdate enforces that only the profile owner can modify
// the managers field on a traveller_profiles record.
//
// It handles two cases:
//   - "managers" in the request body: direct replacement (used for removal).
//   - "addManagerEmails" in the request body: each email is resolved to a user ID
//     on the backend and appended to the managers list. With both in one request,
//     the emails are added to what "managers" keeps.
func RestrictManagersUpdate(e *core.RecordRequestEvent) error {
	info, err := e.RequestInfo()
	if err != nil {
		return err
	}

	if err := checkOwnerOnlyFields(e, info); err != nil {
		return err
	}

	_, managersInBody := info.Body["managers"]
	addManagerEmails, _ := info.Body["addManagerEmails"].([]any)

	if !managersInBody && len(addManagerEmails) == 0 {
		return e.Next()
	}

	if info.Auth == nil {
		return errors.New("unauthenticated")
	}

	// Fetch the unmodified record to get the true current ownerId.
	original, err := e.App.FindRecordById("traveller_profiles", e.Record.Id)
	if err != nil {
		return err
	}

	if original.GetString("ownerId") != info.Auth.Id {
		return errors.New("only the profile owner can modify managers")
	}

	if len(addManagerEmails) > 0 {
		// e.Record already has the managers the request keeps
		managers := e.Record.GetStringSlice("managers")
		for _, item := range addManagerEmails {
			email, ok := item.(string)
			if !ok || email == "" {
				continue
			}
			user, err := e.App.FindAuthRecordByEmail("users", email)
			if err != nil {
				return fmt.Errorf("no user found with email %q", email)
			}
			if !slices.Contains(managers, user.Id) {
				managers = append(managers, user.Id)
			}
		}
		e.Record.Set("managers", managers)
	}

	return e.Next()
}

// checkOwnerOnlyFields keeps managers from changing who controls a profile
// (ownerId) or who else may read it (email). Values are compared rather than
// looking for the keys, because the app sends the email back with every save.
func checkOwnerOnlyFields(e *core.RecordRequestEvent, info *core.RequestInfo) error {
	if info.HasSuperuserAuth() {
		return nil
	}

	stored := e.Record.Original()
	if e.Record.GetString("ownerId") == stored.GetString("ownerId") &&
		e.Record.GetString("email") == stored.GetString("email") {
		return nil
	}

	if info.Auth == nil || info.Auth.Id != stored.GetString("ownerId") {
		return e.BadRequestError("Only the profile owner can change its owner or email", nil)
	}

	return nil
}
