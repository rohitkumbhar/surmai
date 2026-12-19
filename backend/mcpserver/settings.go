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

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// SettingKey is the surmai_settings record holding the MCP server settings.
const SettingKey = "mcp_server"

// Settings are the site settings for the MCP server. Both default to off.
type Settings struct {
	// Enabled turns the MCP endpoint and the creation of new tokens on.
	Enabled bool `json:"enabled"`
	// WriteToolsEnabled offers the tools that change trips, such as adding an expense.
	WriteToolsEnabled bool `json:"writeToolsEnabled"`
}

// FetchSettings reads the MCP server settings. A missing or unreadable setting
// means the server is off.
func FetchSettings(app core.App) Settings {
	settings := Settings{}

	record, err := app.FindRecordById("surmai_settings", SettingKey)
	if err != nil {
		return settings
	}

	if err := json.Unmarshal([]byte(record.GetString("value")), &settings); err != nil {
		app.Logger().Error("Could not read the MCP server settings", "error", err)
		return Settings{}
	}

	return settings
}
