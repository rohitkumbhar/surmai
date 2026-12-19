package hooks

import (
	"backend/settings"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// VerifySuperuserAccounts marks the user accounts of administrators as verified
// when the instance starts requiring verified emails. Surmai signs an
// administrator in to the user account with the same email, and that session
// could not be renewed if the account stayed unverified.
func VerifySuperuserAccounts(e *core.CollectionEvent) error {
	if err := e.Next(); err != nil {
		return err
	}

	if !settings.RequiresVerifiedEmail(e.Collection) {
		return nil
	}

	superusers, err := e.App.FindAllRecords(core.CollectionNameSuperusers)
	if err != nil {
		return err
	}

	for _, superuser := range superusers {
		user, err := e.App.FindAuthRecordByEmail(e.Collection, superuser.Email())
		if err != nil || user.Verified() {
			continue
		}

		user.SetVerified(true)
		if err := e.App.Save(user); err != nil {
			return err
		}
	}

	return nil
}
