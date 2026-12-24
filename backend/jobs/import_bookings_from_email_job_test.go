package jobs_test

import (
	"backend/jobs"
	"backend/testutil"
	"net/http"
	"testing"
)

// Turning the AI provider off has to stop emails from reaching it, also when
// its address is still stored and the import was left on.
func TestEmailImportNeedsTheAiProvider(t *testing.T) {
	app := testutil.NewApp(t)
	job := jobs.ImportBookingsFromEmailJob{App: app}
	on := map[string]any{"enabled": true, "endpoint": "http://127.0.0.1:1", "model": "m"}

	cases := []struct {
		name     string
		mailbox  bool
		provider map[string]any
		want     bool
	}{
		{"both on", true, on, true},
		{"import off", false, on, false},
		{"provider off", true, map[string]any{"enabled": false, "endpoint": "http://127.0.0.1:1", "model": "m"}, false},
		{"provider without a model", true, map[string]any{"enabled": true, "endpoint": "http://127.0.0.1:1"}, false},
		{"provider never set up", true, map[string]any{}, false},
	}
	for _, c := range cases {
		testutil.SetSetting(t, app, "email_sync_config", map[string]any{"enabled": c.mailbox})
		testutil.SetSetting(t, app, "openai_endpoint_config", c.provider)
		if got := job.Ready(); got != c.want {
			t.Errorf("%s: ready = %v, want %v", c.name, got, c.want)
		}
	}

	// The last case is still stored: asking for an import now says why not
	client := testutil.NewClient(t, app)
	response := client.Request(http.MethodPost, "/api/surmai/assistant/import-bookings/trigger", "", testutil.Superuser(t, app))
	if response.Code != http.StatusBadRequest {
		t.Errorf("trigger = %d, want 400", response.Code)
	}
}
