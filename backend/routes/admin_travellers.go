package routes

import (
	"net/http"

	"backend/travellers"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// The routes behind the Travelers section of the site settings, all for
// administrators only: they see every traveller profile, whoever owns it.
// Merging and deleting take the version of the plan the administrator was
// shown, and are refused when anything in it has changed since.

type mergeTravellersRequest struct {
	Keep    string   `json:"keep"`
	Remove  []string `json:"remove"`
	Version string   `json:"version"`
}

// ListTravellers answers with every traveller profile on the instance.
func ListTravellers(e *core.RequestEvent) error {
	profiles, err := travellers.List(e.App)
	if err != nil {
		return e.InternalServerError("Could not list the traveler profiles", err)
	}
	return e.JSON(http.StatusOK, map[string]any{"travellers": profiles})
}

// PreviewTravellerMerge answers with what a merge would do.
func PreviewTravellerMerge(e *core.RequestEvent) error {
	var body mergeTravellersRequest
	if err := e.BindBody(&body); err != nil {
		return e.BadRequestError("Invalid request", err)
	}
	plan, err := travellers.PlanMerge(e.App, body.Keep, body.Remove)
	if err != nil {
		return err
	}
	return e.JSON(http.StatusOK, plan)
}

// MergeTravellers merges profiles into the one to keep.
func MergeTravellers(e *core.RequestEvent) error {
	var body mergeTravellersRequest
	if err := e.BindBody(&body); err != nil {
		return e.BadRequestError("Invalid request", err)
	}
	plan, err := travellers.Merge(e.App, body.Keep, body.Remove, body.Version)
	if err != nil {
		return err
	}
	return e.JSON(http.StatusOK, plan)
}

// PreviewTravellerDeletion answers with what deleting a profile would do.
func PreviewTravellerDeletion(e *core.RequestEvent) error {
	plan, err := travellers.PlanDelete(e.App, e.Request.PathValue("id"))
	if err != nil {
		return err
	}
	return e.JSON(http.StatusOK, plan)
}

// DeleteTraveller deletes a profile.
func DeleteTraveller(e *core.RequestEvent) error {
	version := e.Request.URL.Query().Get("version")
	if err := travellers.Delete(e.App, e.Request.PathValue("id"), version); err != nil {
		return err
	}
	return e.NoContent(http.StatusNoContent)
}
