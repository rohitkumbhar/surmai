package hooks

import (
	"backend/notices"
	bt "backend/types"
	"errors"
	"fmt"
	"reflect"
	"strings"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/types"
)

func UpdateTripCollaborationInvitation(e *core.RecordRequestEvent) error {

	info, err := e.RequestInfo()
	if err != nil {
		return err
	}

	// e.Record already carries whatever the client sent, so anything that
	// decides access has to be read from the invitation as it is stored
	stored := e.Record.Original()
	tripId := stored.GetString("trip")

	// The app sends invitations in lower case, and the list shows them to an
	// account whose email is the same but for that
	if info.Auth == nil || !strings.EqualFold(stored.GetString("recipientEmail"), info.Auth.GetString("email")) {
		return errors.New("cannot update invitation")
	}

	if err := checkIsAnswer(stored, e.Record); err != nil {
		return e.BadRequestError("Cannot update invitation", err)
	}

	err = e.Next()
	if err != nil {
		return err
	}

	accepted := e.Record.GetString("status") == bt.Accepted.String()
	if accepted {
		if err := addUserAsCollaborator(e, tripId, info); err != nil {
			return err
		}
	}

	notices.Settle(e.App, info.Auth.Id, invitationKey(e.Record))
	tellSender(e.App, e.Record, info.Auth, accepted)
	return nil
}

// tellSender notifies whoever sent an invitation of the answer.
func tellSender(app core.App, invitation, recipient *core.Record, accepted bool) {
	trip, err := app.FindRecordById("trips", invitation.GetString("trip"))
	if err != nil {
		return
	}
	name, tripName := notices.NameOf(recipient), trip.GetString("name")
	notice := notices.Notice{
		Kind:    notices.InvitationDeclined,
		Subject: fmt.Sprintf("%s declined your invitation", name),
		Text:    tripName,
		Data:    map[string]any{"person": name, "trip": tripName},
		Link:    "/trips/" + trip.Id,
		Key:     "invitation-answer-" + invitation.Id,
	}
	if accepted {
		notice.Kind = notices.InvitationAccepted
		notice.Subject = fmt.Sprintf("%s joined %s", name, tripName)
		notice.Text = "They can now see and edit the trip."
	}
	notices.Tell(app, invitation.GetString("from"), notice)
}

// checkIsAnswer allows one kind of update: accepting or rejecting an invitation
// that is still open. The recipient did not write the rest of it.
func checkIsAnswer(stored, updated *core.Record) error {
	if stored.GetString("status") != bt.Open.String() {
		return errors.New("the invitation is no longer open")
	}

	// the cleanup job that marks invitations as expired only runs hourly
	expiresOn := stored.GetDateTime("expiresOn")
	if !expiresOn.IsZero() && expiresOn.Before(types.NowDateTime()) {
		return errors.New("the invitation has expired")
	}

	status := updated.GetString("status")
	if status != bt.Accepted.String() && status != bt.Rejected.String() {
		return errors.New("an invitation can only be accepted or rejected")
	}

	for _, field := range updated.Collection().Fields {
		name := field.GetName()
		if name != "status" && !reflect.DeepEqual(updated.Get(name), stored.Get(name)) {
			return fmt.Errorf("%s cannot be changed", name)
		}
	}

	return nil
}

func addUserAsCollaborator(e *core.RecordRequestEvent, tripId string, info *core.RequestInfo) error {

	trip, err := e.App.FindRecordById("trips", tripId)
	if err != nil {
		return err
	}

	collaborators := trip.GetStringSlice("collaborators")
	updatedCollaborators := make([]string, 0)
	if collaborators != nil && len(collaborators) > 0 {
		for _, collaborator := range collaborators {
			if collaborator != info.Auth.Id {
				updatedCollaborators = append(updatedCollaborators, collaborator)
			}
		}
	}

	updatedCollaborators = append(updatedCollaborators, info.Auth.Id)
	trip.Set("collaborators", updatedCollaborators)
	err = e.App.Save(trip)
	if err != nil {
		return err
	}
	return nil
}
