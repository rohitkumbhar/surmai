package app_test

import (
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"

	"backend/testutil"
)

// Pages reloaded, bookmarked or linked to are asked of the server, which has to
// answer with the app for every one of them. The list comes from the web app's
// own routes, so a page added there without telling the server fails here.
func TestEveryPageOpensDirectly(t *testing.T) {
	source, err := os.ReadFile(filepath.Join("..", "..", "src", "app", "routes.tsx"))
	if err != nil {
		t.Fatal(err)
	}
	pages := []string{"/trips/abc123def456ghi"}
	for _, match := range regexp.MustCompile(`path: '(/[^']*)'`).FindAllStringSubmatch(string(source), -1) {
		pages = append(pages, match[1])
	}
	if len(pages) < 10 {
		t.Fatalf("found only %v in routes.tsx, so its layout must have changed", pages)
	}

	client := testutil.NewClient(t, testutil.NewApp(t))

	const index = "<title>Surmai</title>"
	t.Chdir(t.TempDir())
	if err := os.MkdirAll("pb_public", 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join("pb_public", "index.html"), []byte(index), 0o644); err != nil {
		t.Fatal(err)
	}

	for _, page := range pages {
		response := client.Request(http.MethodGet, page, "", nil)
		// /trips goes to /trips/
		if location := response.Header().Get("Location"); location != "" {
			response = client.Request(http.MethodGet, location, "", nil)
		}
		if response.Code != http.StatusOK || !strings.Contains(response.Body.String(), index) {
			t.Errorf("%s: got %d %s, want the app", page, response.Code, response.Body.String())
		}
	}

	if response := client.Request(http.MethodGet, "/no-such-page", "", nil); response.Code != http.StatusNotFound {
		t.Errorf("an address that is not a page: got %d, want 404", response.Code)
	}
}
