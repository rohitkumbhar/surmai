package main

import (
	"fmt"
	"gazetteer/places"
	"gazetteer/squares"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"strings"
)

var squareFile = regexp.MustCompile(`^/` + squares.Folder + `/squares/-?[0-9.]+_-?[0-9.]+\.[0-9a-f]{12}\.json\.gz$`)

// files serves the index, the squares and the page with the credits, and
// nothing else that may be in the folder.
func files(folder string) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			w.Header().Set("Allow", "GET, HEAD")
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		asked := path.Clean("/" + r.URL.Path)
		switch {
		case asked == "/health":
			_, _ = w.Write([]byte("ok"))
			return
		case asked == "/":
			asked = "/index.html"
		case asked == "/"+squares.IndexPath, asked == "/"+places.Path:
			// The only files whose content changes under the same name
			w.Header().Set("Cache-Control", "public, max-age=3600")
		case squareFile.MatchString(asked):
			w.Header().Set("Cache-Control", "public, max-age=2592000, immutable")
		default:
			http.NotFound(w, r)
			return
		}

		// Refuses whatever is not in the folder, also through a link
		file, err := os.OpenInRoot(folder, filepath.FromSlash(strings.TrimPrefix(asked, "/")))
		if err != nil {
			w.Header().Del("Cache-Control")
			http.NotFound(w, r)
			return
		}
		defer file.Close()
		info, err := file.Stat()
		if err != nil || info.IsDir() {
			http.NotFound(w, r)
			return
		}
		if strings.HasSuffix(asked, ".gz") {
			w.Header().Set("Content-Type", "application/gzip")
		}
		w.Header().Set("ETag", fmt.Sprintf(`"%x-%x"`, info.ModTime().UnixNano(), info.Size()))
		http.ServeContent(w, r, asked, info.ModTime(), file)
	})
}
