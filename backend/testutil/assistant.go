package testutil

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// StubAssistant is a stand-in for the OpenAI compatible endpoint.
type StubAssistant struct {
	// Calls counts the requests the model was sent.
	Calls atomic.Int32
	// Input is the input of the last request.
	Input string
}

// StubAI points the app's AI settings at a server that answers every request
// with the given text, as the model's output.
func StubAI(t testing.TB, app core.App, answer string) *StubAssistant {
	t.Helper()

	stub := &StubAssistant{}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Input string `json:"input"`
		}
		_ = json.NewDecoder(r.Body).Decode(&body)
		stub.Input = body.Input
		stub.Calls.Add(1)

		encoded, _ := json.Marshal(answer)
		w.Header().Set("Content-Type", "application/json")
		_, _ = fmt.Fprintf(w, `{
		  "id":"resp_1","object":"response","created_at":1800000000,
		  "model":"test-model","status":"completed",
		  "output":[{"id":"msg_1","type":"message","role":"assistant","status":"completed",
		    "content":[{"type":"output_text","text":%s,"annotations":[]}]}]
		}`, encoded)
	}))
	t.Cleanup(server.Close)

	SetSetting(t, app, "openai_endpoint_config", map[string]any{
		"enabled": true, "endpoint": server.URL, "apiKey": "k", "model": "test-model",
	})

	return stub
}

// SetSetting stores a value under one of the surmai_settings keys.
func SetSetting(t testing.TB, app core.App, key string, value any) {
	t.Helper()

	record, err := app.FindRecordById("surmai_settings", key)
	if err != nil {
		t.Fatal(err)
	}
	encoded, _ := json.Marshal(value)
	record.Set("value", string(encoded))
	if err := app.Save(record); err != nil {
		t.Fatal(err)
	}
}
