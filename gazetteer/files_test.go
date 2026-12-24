package main

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

func TestFiles(t *testing.T) {
	folder := t.TempDir()
	put := func(path, content string) {
		full := filepath.Join(folder, path)
		if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(full, []byte(content), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	const square = "v1/squares/-48.5_2.0.28b11d987c6c.json.gz"
	put("index.html", "credits")
	put("v1/index.json.gz", "index")
	put(square, "square")
	put("secret.txt", "secret")
	put(square+".new", "half")
	handler := files(folder)
	get := func(method, path, etag string) *httptest.ResponseRecorder {
		request := httptest.NewRequest(method, path, nil)
		request.Header.Set("If-None-Match", etag)
		recorder := httptest.NewRecorder()
		handler.ServeHTTP(recorder, request)
		return recorder
	}

	for path, cache := range map[string]string{
		"/": "", "/v1/index.json.gz": "public, max-age=3600", "/" + square: "public, max-age=2592000, immutable",
	} {
		if got := get(http.MethodGet, path, ""); got.Code != http.StatusOK || got.Header().Get("Cache-Control") != cache {
			t.Errorf("%s = %d, cache %q", path, got.Code, got.Header().Get("Cache-Control"))
		}
	}
	for _, path := range []string{"/secret.txt", "/v1/", "/v1/squares/", "/" + square + ".new", "/../files.go",
		"/v1/squares/48.5_2.0.000000000000.json.gz"} {
		if got := get(http.MethodGet, path, ""); got.Code != http.StatusNotFound || got.Header().Get("Cache-Control") != "" {
			t.Errorf("%s = %d, cache %q, want 404 and not kept", path, got.Code, got.Header().Get("Cache-Control"))
		}
	}
	if got := get(http.MethodPost, "/", ""); got.Code != http.StatusMethodNotAllowed {
		t.Errorf("POST = %d", got.Code)
	}

	etag := get(http.MethodGet, "/v1/index.json.gz", "").Header().Get("ETag")
	if got := get(http.MethodGet, "/v1/index.json.gz", etag); got.Code != http.StatusNotModified {
		t.Errorf("asking again = %d, want 304", got.Code)
	}
}
