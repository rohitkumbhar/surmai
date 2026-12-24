package routes

import (
	"backend/jobs"
	"net/http"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

func ImportBookingsNow(e *core.RequestEvent) error {
	job := jobs.ImportBookingsFromEmailJob{
		App: e.App,
	}

	if !job.Ready() {
		return e.BadRequestError("Email import is off, or the AI provider it needs is.", nil)
	}

	go job.Execute()

	return e.JSON(http.StatusOK, map[string]string{})
}
