package testutil

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"sync"
	"testing"
)

// JPEG is enough of a picture to be recognised as one.
var JPEG = []byte("\xff\xd8\xff\xe0\x00\x10JFIF\x00 a picture")

// ImmichPhoto is a photo on a FakeImmich.
type ImmichPhoto struct {
	Id            string
	LocalDateTime string
	Type          string
}

// ImmichAlbum is an album on a FakeImmich, opened by a link with Key or Slug.
type ImmichAlbum struct {
	Id, Name  string
	Key, Slug string
	// Password makes the link ask for one
	Password bool
	// Individual makes it a link for single photos
	Individual bool
	Photos     []ImmichPhoto
}

// FakeImmich answers the requests Surmai makes the way Immich 4.0.1 does, and
// remembers them. Fields may only be changed through Change.
type FakeImmich struct {
	*httptest.Server
	mu       sync.Mutex
	albums   []*ImmichAlbum
	requests []string
	// Override answers a request instead, when it returns true
	override func(w http.ResponseWriter, r *http.Request) bool
}

// PhotoId makes up the id of a photo or album.
func PhotoId(n int) string { return fmt.Sprintf("%08d-0000-4000-8000-000000000000", n) }

// NewFakeImmich starts a server with the given albums.
func NewFakeImmich(t testing.TB, albums ...*ImmichAlbum) *FakeImmich {
	t.Helper()
	fake := &FakeImmich{albums: albums}
	fake.Server = httptest.NewServer(http.HandlerFunc(fake.serve))
	t.Cleanup(fake.Close)
	return fake
}

// Change changes the server while it runs.
func (f *FakeImmich) Change(change func()) {
	f.mu.Lock()
	defer f.mu.Unlock()
	change()
}

// Override answers requests with a function that returns whether it did.
func (f *FakeImmich) Override(answer func(w http.ResponseWriter, r *http.Request) bool) {
	f.Change(func() { f.override = answer })
}

// Remove ends the link of an album.
func (f *FakeImmich) Remove(album *ImmichAlbum) {
	f.Change(func() {
		for i, other := range f.albums {
			if other == album {
				f.albums = append(f.albums[:i:i], f.albums[i+1:]...)
				return
			}
		}
	})
}

// Requests lists what the server was asked, as "GET /api/server/version".
func (f *FakeImmich) Requests() []string {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([]string{}, f.requests...)
}

// Count tells how many requests had this in their method and address.
func (f *FakeImmich) Count(part string) int {
	count := 0
	for _, request := range f.Requests() {
		if strings.Contains(request, part) {
			count++
		}
	}
	return count
}

func (f *FakeImmich) serve(w http.ResponseWriter, r *http.Request) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.requests = append(f.requests, r.Method+" "+r.URL.String())
	if f.override != nil && f.override(w, r) {
		return
	}

	answer := func(status int, body any) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(status)
		_ = json.NewEncoder(w).Encode(body)
	}
	refuse := func(status int, message string) {
		answer(status, map[string]any{"message": message, "statusCode": status})
	}

	if r.URL.Path == "/api/server/version" {
		answer(http.StatusOK, map[string]any{"major": 4, "minor": 0, "patch": 1})
		return
	}

	var album *ImmichAlbum
	key, slug := r.Header.Get("x-immich-share-key"), latin1(r.Header.Get("x-immich-share-slug"))
	if key == "" && slug == "" {
		slug = r.URL.Query().Get("slug")
	}
	for _, candidate := range f.albums {
		if (key != "" && key == candidate.Key) || (key == "" && slug != "" && slug == candidate.Slug) {
			album = candidate
		}
	}
	switch {
	case album == nil && key == "" && slug == "":
		refuse(http.StatusUnauthorized, "Authentication required")
		return
	case album == nil:
		refuse(http.StatusUnauthorized, "Invalid share key")
		return
	}

	switch {
	case r.URL.Path == "/api/shared-links/me":
		if album.Password {
			refuse(http.StatusUnauthorized, "Password required")
			return
		}
		if album.Individual {
			answer(http.StatusOK, map[string]any{"type": "INDIVIDUAL", "assets": []any{}})
			return
		}
		body := map[string]any{"id": album.Id, "albumName": album.Name, "assetCount": len(album.Photos)}
		if len(album.Photos) > 0 {
			body["startDate"] = album.Photos[0].LocalDateTime
			body["endDate"] = album.Photos[len(album.Photos)-1].LocalDateTime
		}
		answer(http.StatusOK, map[string]any{"type": "ALBUM", "album": body})

	case r.URL.Path == "/api/search/metadata" && r.Method == http.MethodPost:
		var search struct {
			Filter struct {
				AlbumIds struct{ Any []string }
			}
			Size   int
			Cursor string
		}
		content, _ := io.ReadAll(r.Body)
		if json.Unmarshal(content, &search) != nil || len(search.Filter.AlbumIds.Any) != 1 {
			refuse(http.StatusBadRequest, "Shared link access is only allowed in combination with an albumIds filter")
			return
		}
		if search.Filter.AlbumIds.Any[0] != album.Id {
			refuse(http.StatusBadRequest, "Not found or no album.read access")
			return
		}
		from, _ := strconv.Atoi(search.Cursor)
		to := min(from+search.Size, len(album.Photos))
		items := []any{}
		for _, photo := range album.Photos[from:to] {
			kind := photo.Type
			if kind == "" {
				kind = "IMAGE"
			}
			items = append(items, map[string]any{
				"id": photo.Id, "type": kind, "localDateTime": photo.LocalDateTime, "width": 4000, "height": 3000,
				// Things Surmai has no use for and must not pass on
				"originalFileName": "secret-name.jpg", "originalPath": "/data/secret-path.jpg",
				"exifInfo": map[string]any{"latitude": 38.7, "make": "secret-camera"},
			})
		}
		var next any
		if to < len(album.Photos) {
			next = strconv.Itoa(to)
		}
		answer(http.StatusOK, map[string]any{"assets": map[string]any{"items": items, "nextCursor": next}})

	case strings.HasPrefix(r.URL.Path, "/api/assets/") && strings.HasSuffix(r.URL.Path, "/thumbnail"):
		id := strings.Split(r.URL.Path, "/")[3]
		for _, photo := range album.Photos {
			if photo.Id == id {
				w.Header().Set("Content-Type", "image/jpeg")
				_, _ = w.Write(JPEG)
				return
			}
		}
		refuse(http.StatusBadRequest, "Not found or no asset.view access")

	default:
		refuse(http.StatusNotFound, "Cannot "+r.Method+" "+r.URL.Path)
	}
}

// latin1 reads a header the way Node does, which is not as UTF-8.
func latin1(header string) string {
	runes := make([]rune, len(header))
	for i := range len(header) {
		runes[i] = rune(header[i])
	}
	return string(runes)
}
