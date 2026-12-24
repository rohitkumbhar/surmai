package jobs

import (
	"backend/assistant"
	"backend/settings"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

type ImportBookingsFromEmailJob struct {
	App core.App
}

// Ready tells whether there is a mailbox to read and a model to read it with.
// An administrator who turns the AI provider off expects no email to reach it.
func (job *ImportBookingsFromEmailJob) Ready() bool {
	config, err := settings.FetchEmailSyncConfig(job.App)
	if err != nil || !config.Enabled {
		return false
	}
	if !settings.AssistantReady(job.App) {
		job.App.Logger().Warn("Email import is on but paused, because the AI provider is off or not set up")
		return false
	}
	return true
}

func (job *ImportBookingsFromEmailJob) Execute() {
	if !job.Ready() {
		return
	}
	if err := assistant.ImportBookingsFromEmails(job.App); err != nil {
		job.App.Logger().Error("Error importing bookings from email", "error", err)
	}
}
