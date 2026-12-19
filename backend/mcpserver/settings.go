// Package mcpserver serves a Model Context Protocol (MCP) endpoint, so that a
// user can connect an AI assistant to their own trips.
//
// The endpoint uses the official Go SDK's streamable HTTP transport in its
// stateless mode: every request carries a personal access token and is
// authenticated on its own, so no session state lives in the server. Each tool
// call runs as the token's user and reads records through the same collection
// API rules as the REST API.
package mcpserver

import (
	"encoding/json"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// SettingKey is the surmai_settings record holding the MCP server settings.
const SettingKey = "mcp_server"

// DefaultMaxTokenDays is the longest a token lasts unless the admin chooses otherwise.
const DefaultMaxTokenDays = 365

// MaxTokenDaysLimit is the longest lifetime an admin can choose, short of no limit.
const MaxTokenDaysLimit = 366

// Settings are the site settings for the MCP server. The server and its write
// tools default to off.
type Settings struct {
	// Enabled turns the MCP endpoint and the creation of new tokens on.
	Enabled bool `json:"enabled"`
	// WriteToolsEnabled offers the tools that change trips, such as adding an expense.
	WriteToolsEnabled bool `json:"writeToolsEnabled"`
	// MaxTokenDays is the longest a token lasts, counted from when it was
	// created. It applies to tokens that already exist too. 0 means no limit,
	// so users may also create tokens that never expire.
	MaxTokenDays int `json:"maxTokenDays"`
}

// FetchSettings reads the MCP server settings. A missing or unreadable setting
// means the server is off.
func FetchSettings(app core.App) Settings {
	settings := Settings{MaxTokenDays: DefaultMaxTokenDays}

	record, err := app.FindRecordById("surmai_settings", SettingKey)
	if err != nil {
		return settings
	}

	if err := json.Unmarshal([]byte(record.GetString("value")), &settings); err != nil {
		app.Logger().Error("Could not read the MCP server settings", "error", err)
		return Settings{MaxTokenDays: DefaultMaxTokenDays}
	}
	if settings.MaxTokenDays < 0 || settings.MaxTokenDays > MaxTokenDaysLimit {
		settings.MaxTokenDays = DefaultMaxTokenDays
	}

	return settings
}

// expiry returns when a token stops working: its own expiry, or the admin's
// lifetime limit counted from its creation, whichever comes first. A zero time
// means it never expires.
func (s Settings) expiry(tokenRecord *core.Record) time.Time {
	var expires time.Time
	if expiresAt := tokenRecord.GetDateTime("expiresAt"); !expiresAt.IsZero() {
		expires = expiresAt.Time()
	}
	if s.MaxTokenDays > 0 {
		limit := tokenRecord.GetDateTime("created").Time().AddDate(0, 0, s.MaxTokenDays)
		if expires.IsZero() || limit.Before(expires) {
			expires = limit
		}
	}
	return expires
}
