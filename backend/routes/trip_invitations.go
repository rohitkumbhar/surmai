package routes

import (
	"backend/access"
	bt "backend/types"
	"net/http"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/types"
)

// pendingInvitation is what the people planning a trip see of an invitation to
// it. The message is left out: it was written to the person invited.
type pendingInvitation struct {
	Id             string         `json:"id"`
	RecipientEmail string         `json:"recipientEmail"`
	SenderName     string         `json:"senderName"`
	ExpiresOn      types.DateTime `json:"expiresOn"`
}

// requireTripEditor refuses who may only read the trip. The middleware asks
// for more than that only for a POST or PUT.
func requireTripEditor(e *core.RequestEvent) (*core.Record, error) {
	trip := e.Get("trip").(*core.Record)
	if e.HasSuperuserAuth() {
		return trip, nil
	}
	canEdit, err := access.CanEditTrip(e.App, e.Auth, trip)
	if err != nil {
		return nil, e.InternalServerError("Could not check access to the trip", err)
	}
	if !canEdit {
		return nil, e.ForbiddenError("Cannot edit this trip", nil)
	}
	return trip, nil
}

// ListTripInvitations lists the invitations to a trip nobody has answered yet.
func ListTripInvitations(e *core.RequestEvent) error {
	trip, err := requireTripEditor(e)
	if err != nil {
		return err
	}

	// the job that marks invitations as expired only runs hourly
	records := []*core.Record{}
	err = e.App.RecordQuery("invitations").
		AndWhere(dbx.HashExp{"trip": trip.Id, "status": bt.Open.String()}).
		AndWhere(dbx.NewExp("(expiresOn = '' OR expiresOn >= {:now})", dbx.Params{"now": types.NowDateTime()})).
		OrderBy("created").
		All(&records)
	if err != nil {
		return e.InternalServerError("Could not list the invitations", err)
	}

	pending := make([]pendingInvitation, 0, len(records))
	for _, record := range records {
		invitation := pendingInvitation{
			Id:             record.Id,
			RecipientEmail: record.GetString("recipientEmail"),
			ExpiresOn:      record.GetDateTime("expiresOn"),
		}
		if sender, err := e.App.FindRecordById("users", record.GetString("from")); err == nil {
			invitation.SenderName = sender.GetString("name")
		}
		pending = append(pending, invitation)
	}
	return e.JSON(http.StatusOK, pending)
}

// CancelTripInvitation withdraws an open invitation. It is deleted, so it goes
// from the list of the person invited and they can be invited again.
func CancelTripInvitation(e *core.RequestEvent) error {
	trip, err := requireTripEditor(e)
	if err != nil {
		return err
	}

	invitation, err := e.App.FindRecordById("invitations", e.Request.PathValue("invitationId"))
	if err != nil || invitation.GetString("trip") != trip.Id || invitation.GetString("status") != bt.Open.String() {
		return e.NotFoundError("This invitation is no longer open", nil)
	}
	if err := e.App.Delete(invitation); err != nil {
		return e.InternalServerError("Could not cancel the invitation", err)
	}
	return e.NoContent(http.StatusNoContent)
}
