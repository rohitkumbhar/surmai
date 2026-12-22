package useragent_test

import (
	"backend/useragent"
	"net/http"
	"strings"
	"testing"
)

func TestTheNameCarriesTheVersion(t *testing.T) {
	t.Cleanup(func() { useragent.SetVersion("") })

	useragent.SetVersion("v0.6.3")
	if got := useragent.String(); !strings.HasPrefix(got, "Surmai/0.6.3 (") {
		t.Errorf("User-Agent = %q, want it to start with Surmai/0.6.3", got)
	}

	// a development build has no version to give
	useragent.SetVersion("dev")
	if got := useragent.String(); !strings.HasPrefix(got, "Surmai (") {
		t.Errorf("User-Agent = %q for a dev build", got)
	}
}

func TestApplyReplacesGosDefault(t *testing.T) {
	request, _ := http.NewRequest(http.MethodGet, "http://example.com", nil)
	useragent.Apply(request)
	if got := request.Header.Get("User-Agent"); !strings.HasPrefix(got, "Surmai") || strings.Contains(got, "Go-http-client") {
		t.Errorf("User-Agent = %q", got)
	}
}
