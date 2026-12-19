package hooks

import (
	"backend/settings"
	"slices"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// AssignTravellerProfileOnUserCreate checks whether a traveller profile already
// exists for the newly-created user's email address. If one is found the new
// user becomes its owner and the previous owner (if any) is added as a manager.
//
// When the instance requires verified emails, an unverified account has not
// shown that the address is theirs, so this waits until it has.
func AssignTravellerProfileOnUserCreate(e *core.RecordEvent) error {
	if err := e.Next(); err != nil {
		return err
	}

	if settings.RequiresVerifiedEmail(e.Record.Collection()) && !e.Record.Verified() {
		return nil
	}

	return assignTravellerProfile(e.App, e.Record)
}

// AssignTravellerProfileOnUserVerified does the assignment that
// AssignTravellerProfileOnUserCreate held back for an unverified account.
func AssignTravellerProfileOnUserVerified(e *core.RecordEvent) error {
	// Original is reset by the save, so this has to be read first
	justVerified := e.Record.Verified() && !e.Record.Original().GetBool("verified")

	if err := e.Next(); err != nil {
		return err
	}

	if !justVerified || !settings.RequiresVerifiedEmail(e.Record.Collection()) {
		return nil
	}

	return assignTravellerProfile(e.App, e.Record)
}

func assignTravellerProfile(app core.App, user *core.Record) error {
	email := user.GetString("email")
	if email == "" {
		return nil
	}

	profile, err := app.FindFirstRecordByData("traveller_profiles", "email", email)
	if err != nil {
		// No matching profile – nothing to do.
		return nil
	}

	previousOwnerId := profile.GetString("ownerId")

	// A profile added after the account existed stays with whoever added it.
	if previousOwnerId == user.Id || profile.GetDateTime("created").After(user.GetDateTime("created")) {
		return nil
	}

	profile.Set("ownerId", user.Id)

	if previousOwnerId != "" {
		managers := profile.GetStringSlice("managers")
		alreadyManager := slices.Contains(managers, previousOwnerId)
		if !alreadyManager {
			managers = append(managers, previousOwnerId)
			profile.Set("managers", managers)
		}
	}

	return app.Save(profile)
}
