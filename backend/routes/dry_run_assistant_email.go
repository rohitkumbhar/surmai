package routes

import (
	"backend/assistant"
	"backend/settings"
	"net/http"
	"strings"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// AssistantNotConfigured is the message given when the dry run has no model to ask.
const AssistantNotConfigured = "The AI assistant is not set up. Turn on the OpenAI compatible endpoint and give its URL and model under Settings → Assistant first."

// DryRunAssistantEmail runs a pasted email through the email import assistant
// and returns what it would extract and save. It saves nothing.
func DryRunAssistantEmail(e *core.RequestEvent) error {
	var body struct {
		Email     string `json:"email"`
		UserEmail string `json:"userEmail"`
	}
	if err := e.BindBody(&body); err != nil {
		return e.BadRequestError("The request could not be read.", err)
	}
	if strings.TrimSpace(body.Email) == "" {
		return e.BadRequestError("Paste an email to test.", nil)
	}

	config, err := settings.FetchAiConfig(e.App)
	if err != nil || !config.Enabled || config.Model == "" {
		return e.BadRequestError(AssistantNotConfigured, nil)
	}

	result, err := assistant.DryRunEmailImport(e.App, body.Email, body.UserEmail)
	if err != nil {
		return e.Error(http.StatusBadGateway, "The AI provider did not answer: "+err.Error(), nil)
	}

	return e.JSON(http.StatusOK, result)
}
