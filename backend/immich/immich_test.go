package immich_test

import (
	"backend/immich"
	"backend/testutil"
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"testing"
	"time"
)

const key = "JUckRMxlgpo7F9BpyqGk_cZEwDzaU_U5LU5_oNZp1ETIBa9dpQ0b5ghNm_22QVJfn3k"

func TestParseLink(t *testing.T) {
	for link, want := range map[string]struct {
		origin string
		link   immich.Link
	}{
		"https://photos.example/share/" + key:                 {"https://photos.example", immich.Link{Kind: "key", Secret: key}},
		"  https://Photos.Example:443/share/" + key + "/ ":    {"https://photos.example", immich.Link{Kind: "key", Secret: key}},
		"http://192.168.1.5:2283/share/" + key + "?x=1#y":     {"http://192.168.1.5:2283", immich.Link{Kind: "key", Secret: key}},
		"https://photos.example/share/" + key + "/photos/abc": {"https://photos.example", immich.Link{Kind: "key", Secret: key}},
		"https://photos.example/s/lisbon-2026":                {"https://photos.example", immich.Link{Kind: "slug", Secret: "lisbon-2026"}},
	} {
		origin, secret, err := immich.ParseLink(link)
		if err != nil || origin != want.origin || secret != want.link {
			t.Errorf("%q: %q %+v %v", link, origin, secret, err)
		}
	}

	for _, link := range []string{
		"", "lisbon", "photos.example/share/" + key, "ftp://photos.example/share/" + key, "javascript:alert(1)",
		"https://photos.example", "https://photos.example/share/", "https://photos.example/share/short",
		"https://photos.example/albums/" + testutil.PhotoId(1), "https://user:pass@photos.example/share/" + key,
		"https:///share/" + key, "https://photos.example/s/", "https://photos.example/s/a%0D%0Ab",
		"https://photos.example/share/" + strings.Repeat("a", 300), "https://photos.example/s/" + strings.Repeat("a", 600),
	} {
		if origin, secret, err := immich.ParseLink(link); err == nil {
			t.Errorf("%q was taken for a link: %q %+v", link, origin, secret)
		} else if strings.Contains(err.Error(), "share/") {
			t.Errorf("%q: the error repeats the link: %v", link, err)
		}
	}
}

func album(photos int) *testutil.ImmichAlbum {
	result := &testutil.ImmichAlbum{Id: testutil.PhotoId(900), Name: "Lisbon", Key: key}
	start := time.Date(2026, 5, 11, 9, 0, 0, 0, time.UTC)
	for i := range photos {
		result.Photos = append(result.Photos, testutil.ImmichPhoto{
			Id: testutil.PhotoId(i + 1), LocalDateTime: start.Add(time.Duration(i) * time.Minute).Format("2006-01-02T15:04:05.000Z"),
		})
	}
	return result
}

func open(server *testutil.FakeImmich) immich.Session {
	return immich.Session{Server: server.URL, Link: immich.Link{Kind: immich.KindKey, Secret: key}}
}

func TestAlbumOfALink(t *testing.T) {
	lisbon := album(3)
	lisbon.Name = " Lis\u202ebon\n2026 "
	server := testutil.NewFakeImmich(t, lisbon)

	got, err := open(server).Album(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if want := (immich.Album{Id: lisbon.Id, Name: "Lisbon 2026", Count: 3, From: "2026-05-11", To: "2026-05-11"}); *got != want {
		t.Errorf("album = %+v, want %+v", *got, want)
	}
	for _, request := range server.Requests() {
		if strings.Contains(request, key) {
			t.Errorf("the link is in the address: %s", request)
		}
	}
}

func TestPhotosComeInPages(t *testing.T) {
	server := testutil.NewFakeImmich(t, album(2500))
	photos, more, err := open(server).Photos(context.Background(), testutil.PhotoId(900))
	if err != nil || more || len(photos) != 2500 {
		t.Fatalf("%d photos, more = %v, %v", len(photos), more, err)
	}
	if photos[0].TakenAt != "2026-05-11T09:00:00" || photos[2499].Id != testutil.PhotoId(2500) {
		t.Errorf("first = %+v, last = %+v", photos[0], photos[2499])
	}
	if got := server.Count("/search/metadata"); got != 3 {
		t.Errorf("asked %d times, want 3", got)
	}
}

func TestVeryLongAlbumsAreCut(t *testing.T) {
	server := testutil.NewFakeImmich(t, album(immich.MaxPhotos+1))
	photos, more, err := open(server).Photos(context.Background(), testutil.PhotoId(900))
	if err != nil || !more || len(photos) != immich.MaxPhotos {
		t.Errorf("%d photos, more = %v, %v", len(photos), more, err)
	}
}

// Immich lists by date, and moves photos to a later page as it reads their dates.
func TestPhotosThatMoveAreListedOnce(t *testing.T) {
	lisbon := album(1500)
	lisbon.Photos = append(lisbon.Photos, lisbon.Photos[10], lisbon.Photos[999])
	server := testutil.NewFakeImmich(t, lisbon)
	photos, _, err := open(server).Photos(context.Background(), testutil.PhotoId(900))
	if err != nil || len(photos) != 1500 {
		t.Errorf("%d photos, %v", len(photos), err)
	}
}

func TestLinksWithAnyLettersInTheirName(t *testing.T) {
	for _, slug := range []string{"lisbon-2026", "été 2026", "東京"} {
		lisbon := album(1)
		lisbon.Key, lisbon.Slug = "", slug
		server := testutil.NewFakeImmich(t, lisbon)
		origin, link, err := immich.ParseLink(server.URL + "/s/" + url.PathEscape(slug))
		if err != nil {
			t.Fatal(err)
		}
		session := immich.Session{Server: origin, Link: link}
		if _, err := session.Album(context.Background()); err != nil {
			t.Errorf("%s: %v", slug, err)
		}
		picture, err := session.Picture(context.Background(), testutil.PhotoId(1), "thumbnail")
		if err != nil {
			t.Errorf("%s: %v", slug, err)
			continue
		}
		picture.Close()
	}
}

// A server that always has another page must not be asked for ever.
func TestPhotosEndWithAPageOfNothingNew(t *testing.T) {
	server := testutil.NewFakeImmich(t, album(1))
	server.Override(func(w http.ResponseWriter, _ *http.Request) bool {
		_, _ = fmt.Fprintf(w, `{"assets":{"items":[{"id":%q,"type":"IMAGE"}],"nextCursor":"again"}}`, testutil.PhotoId(1))
		return true
	})
	if _, _, err := open(server).Photos(context.Background(), testutil.PhotoId(900)); err != nil {
		t.Fatal(err)
	}
	if got := len(server.Requests()); got != 2 {
		t.Errorf("asked %d times", got)
	}
}

func TestWhatCanBeWrongWithALink(t *testing.T) {
	answer := func(status int, body string) func(http.ResponseWriter, *http.Request) bool {
		return func(w http.ResponseWriter, _ *http.Request) bool {
			w.WriteHeader(status)
			_, _ = w.Write([]byte(body))
			return true
		}
	}
	for name, tc := range map[string]struct {
		change   func(*testutil.ImmichAlbum)
		override func(http.ResponseWriter, *http.Request) bool
		want     error
	}{
		"ended":             {change: func(a *testutil.ImmichAlbum) { a.Key = "another" }, want: immich.ErrLinkEnded},
		"password":          {change: func(a *testutil.ImmichAlbum) { a.Password = true }, want: immich.ErrPassword},
		"single photos":     {change: func(a *testutil.ImmichAlbum) { a.Individual = true }, want: immich.ErrNotAnAlbum},
		"odd album id":      {change: func(a *testutil.ImmichAlbum) { a.Id = "../../admin" }, want: immich.ErrNotAnAlbum},
		"proxy in between":  {override: answer(502, "Bad gateway"), want: immich.ErrUnreachable},
		"proxy that denies": {override: answer(401, "<h1>Sign in</h1>"), want: immich.ErrUnreachable},
		"some web page":     {override: answer(200, "<html>Hello</html>"), want: immich.ErrUnreachable},
		"an endless answer": {override: answer(200, strings.Repeat(" ", 11<<20)), want: immich.ErrUnreachable},
	} {
		t.Run(name, func(t *testing.T) {
			lisbon := album(1)
			if tc.change != nil {
				tc.change(lisbon)
			}
			server := testutil.NewFakeImmich(t, lisbon)
			server.Override(tc.override)
			if _, err := open(server).Album(context.Background()); !errors.Is(err, tc.want) {
				t.Errorf("err = %v, want %v", err, tc.want)
			}
		})
	}
}

// The administrator allowed one server, and the link must not go to another.
func TestRedirectsAreNotFollowed(t *testing.T) {
	other := testutil.NewFakeImmich(t, album(1))
	server := testutil.NewFakeImmich(t, album(1))
	server.Override(func(w http.ResponseWriter, r *http.Request) bool {
		http.Redirect(w, r, other.URL+r.URL.Path, http.StatusTemporaryRedirect)
		return true
	})
	if _, err := open(server).Album(context.Background()); !errors.Is(err, immich.ErrUnreachable) {
		t.Errorf("err = %v", err)
	}
	if _, err := open(server).Picture(context.Background(), testutil.PhotoId(1), "preview"); !errors.Is(err, immich.ErrNoPicture) {
		t.Errorf("err = %v", err)
	}
	if got := len(other.Requests()); got != 0 {
		t.Errorf("the other server was asked %d times", got)
	}
}

func TestErrorsLeaveOutTheAddress(t *testing.T) {
	server := testutil.NewFakeImmich(t)
	session := open(server)
	server.Close()
	_, err := session.Album(context.Background())
	if !errors.Is(err, immich.ErrUnreachable) || strings.Contains(err.Error(), key) || strings.Contains(err.Error(), "/api/") {
		t.Errorf("err = %v", err)
	}
}

func TestPictures(t *testing.T) {
	server := testutil.NewFakeImmich(t, album(1))
	picture, err := open(server).Picture(context.Background(), testutil.PhotoId(1), "thumbnail")
	if err != nil {
		t.Fatal(err)
	}
	defer picture.Close()
	content, err := io.ReadAll(picture)
	if err != nil || string(content) != string(testutil.JPEG) || picture.ContentType != "image/jpeg" {
		t.Errorf("%q %s %v", content, picture.ContentType, err)
	}
	if got := server.Requests(); got[0] != "GET /api/assets/"+testutil.PhotoId(1)+"/thumbnail?size=thumbnail" {
		t.Errorf("asked for %s", got[0])
	}
}

func TestOnlyPicturesGetThrough(t *testing.T) {
	for name, tc := range map[string]struct {
		body string
		want string
	}{
		"jpeg": {string(testutil.JPEG), "image/jpeg"},
		"png":  {"\x89PNG\r\n\x1a\n and more", "image/png"},
		"webp": {"RIFF\x10\x00\x00\x00WEBPVP8 ", "image/webp"},
		"jxl":  {"\xff\x0a and more", "image/jxl"},
		"svg":  {`<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>`, ""},
		"html": {"<!doctype html><script>alert(1)</script>", ""},
		"none": {"", ""},
	} {
		server := testutil.NewFakeImmich(t, album(1))
		server.Override(func(w http.ResponseWriter, _ *http.Request) bool {
			// What the server calls it makes no difference
			w.Header().Set("Content-Type", "image/jpeg")
			_, _ = w.Write([]byte(tc.body))
			return true
		})
		picture, err := open(server).Picture(context.Background(), testutil.PhotoId(1), "preview")
		switch {
		case tc.want == "" && !errors.Is(err, immich.ErrNoPicture):
			t.Errorf("%s: err = %v", name, err)
		case tc.want != "" && (err != nil || picture.ContentType != tc.want):
			t.Errorf("%s: %+v, %v", name, picture, err)
		}
		if picture != nil {
			picture.Close()
		}
	}
}

func TestPicturesThatAreNotAskedFor(t *testing.T) {
	server := testutil.NewFakeImmich(t, album(1))
	for _, tc := range [][2]string{
		{"../../server/version", "preview"}, {"", "preview"}, {testutil.PhotoId(1), "original"},
		{testutil.PhotoId(1), "preview&x=1"}, {strings.ToUpper("abcdef00-0000-4000-8000-000000000000"), "preview"},
	} {
		if _, err := open(server).Picture(context.Background(), tc[0], tc[1]); !errors.Is(err, immich.ErrNoPicture) {
			t.Errorf("%v: err = %v", tc, err)
		}
	}
	if got := server.Requests(); len(got) != 0 {
		t.Errorf("the server was asked for %v", got)
	}
}

func TestHugePicturesAreRefused(t *testing.T) {
	server := testutil.NewFakeImmich(t, album(1))
	server.Override(func(w http.ResponseWriter, _ *http.Request) bool {
		w.Header().Set("Content-Length", "20000000")
		_, _ = w.Write(testutil.JPEG)
		return true
	})
	if _, err := open(server).Picture(context.Background(), testutil.PhotoId(1), "preview"); !errors.Is(err, immich.ErrNoPicture) {
		t.Errorf("err = %v", err)
	}
}

func TestServerVersion(t *testing.T) {
	server := testutil.NewFakeImmich(t)
	version, err := immich.ServerVersion(context.Background(), server.URL)
	if err != nil || version.String() != "4.0.1" || !version.Supported() {
		t.Errorf("%v %v", version, err)
	}
	server.Override(func(w http.ResponseWriter, _ *http.Request) bool {
		_, _ = w.Write([]byte(`{"hello":"world"}`))
		return true
	})
	if _, err := immich.ServerVersion(context.Background(), server.URL); !errors.Is(err, immich.ErrUnreachable) {
		t.Errorf("err = %v", err)
	}
	for version, want := range map[immich.Version]bool{
		{Major: 3, Minor: 1, Patch: 9}: false, {Major: 3, Minor: 2}: true, {Major: 2, Minor: 9}: false, {Major: 4}: true,
	} {
		if version.Supported() != want {
			t.Errorf("%v: supported = %v", version, !want)
		}
	}
}
