package jobs

import (
	"backend/datasets"
	"backend/notices"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"github.com/ringsaturn/tzf"
)

// UpdateDatasets loads the lists of places, airports and airlines that came with
// a new version, so that administrators do not have to. It only tells them when
// that fails.
func UpdateDatasets(app core.App, finder tzf.F) {
	failed := datasets.Update(app, finder)
	for name, err := range failed {
		app.Logger().Error("Could not update a dataset", "name", name, "error", err)
	}
	if len(failed) > 0 {
		notices.TellAdministrators(app, notices.Notice{
			Kind:    notices.DatasetsFailed,
			Subject: "A list could not be updated",
			Text:    "Searches use the places, airports and airlines from before. Surmai tries again when it restarts.",
			Link:    "/settings#datasets",
			Key:     notices.DatasetsFailed,
			Replace: true,
		})
	}
}
