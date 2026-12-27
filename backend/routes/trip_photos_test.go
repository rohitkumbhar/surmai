package routes_test

import (
	"archive/zip"
	"backend/photos"
	"backend/routes"
	"backend/testutil"
	"backend/trips"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strconv"
	"strings"
	"testing"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tests"
)

const albumKey = "JUckRMxlgpo7F9BpyqGk_cZEwDzaU_U5LU5_oNZp1ETIBa9dpQ0b5ghNm_22QVJfn3k"

type photosFixture struct {
	t                                        *testing.T
	app                                      *tests.TestApp
	client                                   *testutil.Client
	owner, collaborator, traveller, stranger *core.Record
	trip                                     *core.Record
	immich                                   *testutil.FakeImmich
	lisbon                                   *testutil.ImmichAlbum
}

func newPhotosFixture(t *testing.T) *photosFixture {
	app := testutil.NewApp(t)
	f := &photosFixture{t: t, app: app, client: testutil.NewClient(t, app)}
	f.owner = testutil.CreateUser(t, app, "ana@example.com")
	f.collaborator = testutil.CreateUser(t, app, "ben@example.com")
	f.traveller = testutil.CreateUser(t, app, "chris@example.com")
	f.stranger = testutil.CreateUser(t, app, "stranger@example.com")
	profile := testutil.CreateRecord(t, app, "traveller_profiles", map[string]any{
		"email": "chris@example.com", "legalName": "Chris", "ownerId": f.owner.Id,
	})
	f.trip = testutil.CreateTrip(t, app, f.owner, map[string]any{
		"collaborators": []string{f.collaborator.Id}, "travellers": []string{profile.Id},
	})
	f.lisbon = &testutil.ImmichAlbum{
		Id: testutil.PhotoId(900), Name: "Lisbon", Key: albumKey,
		Photos: []testutil.ImmichPhoto{
			{Id: testutil.PhotoId(1), LocalDateTime: "2026-06-01T09:12:33.000Z"},
			{Id: testutil.PhotoId(2), LocalDateTime: "2026-06-02T23:59:59.000Z", Type: "VIDEO"},
		},
	}
	f.immich = testutil.NewFakeImmich(t, f.lisbon)
	f.allow(f.immich.URL)
	return f
}

func (f *photosFixture) allow(servers ...string) {
	list := []map[string]any{}
	for _, server := range servers {
		list = append(list, map[string]any{"url": server})
	}
	writeSetting(f.t, f.app, "immich", map[string]any{"mode": "listed", "servers": list})
}

func (f *photosFixture) link() string { return f.immich.URL + "/share/" + albumKey }

func (f *photosFixture) post(path, link string, as *core.Record) *httptest.ResponseRecorder {
	body, _ := json.Marshal(map[string]string{"link": link})
	return f.client.Request(http.MethodPost, "/api/surmai/trip/"+f.trip.Id+path, string(body), as)
}

// add puts the album of the link on the trip and returns its record.
func (f *photosFixture) add(as *core.Record) *core.Record {
	f.t.Helper()
	recorder := f.post("/albums", f.link(), as)
	if recorder.Code != http.StatusOK || !strings.Contains(recorder.Body.String(), `"state":"ok"`) {
		f.t.Fatalf("add: %d %s", recorder.Code, recorder.Body)
	}
	albums := f.albums()
	return albums[len(albums)-1]
}

func (f *photosFixture) albums() []*core.Record {
	f.t.Helper()
	albums, err := photos.OfTrip(f.app, f.trip.Id)
	if err != nil {
		f.t.Fatal(err)
	}
	return albums
}

func (f *photosFixture) list(as *core.Record) *httptest.ResponseRecorder {
	return f.client.Request(http.MethodGet, "/api/surmai/trip/"+f.trip.Id+"/photos", "", as)
}

func (f *photosFixture) picture(trip, album, photo, size string, as *core.Record) *httptest.ResponseRecorder {
	return f.client.Request(http.MethodGet, "/api/surmai/trip/"+trip+"/albums/"+album+"/photos/"+photo+"/"+size, "", as)
}

func (f *photosFixture) state(as *core.Record) string {
	f.t.Helper()
	recorder := f.list(as)
	var answer struct{ Albums []struct{ State string } }
	if err := json.Unmarshal(recorder.Body.Bytes(), &answer); err != nil || recorder.Code != http.StatusOK || len(answer.Albums) != 1 {
		f.t.Fatalf("list: %d %s", recorder.Code, recorder.Body)
	}
	return answer.Albums[0].State
}

func TestAddingAnAlbum(t *testing.T) {
	f := newPhotosFixture(t)

	checked := f.post("/albums/check", f.link(), f.collaborator)
	body := checked.Body.String()
	for _, want := range []string{
		`"state":"ok"`, `"name":"Lisbon"`, `"count":2`, `"from":"2026-06-01"`, `"to":"2026-06-02"`,
		`"people":["ana@example.com","ben@example.com"]`,
	} {
		if !strings.Contains(body, want) {
			t.Errorf("check: %s is not in %s", want, body)
		}
	}
	// That a traveler has an account is not for others to know
	if strings.Contains(body, "chris") || strings.Contains(body, "alreadyAdded") {
		t.Errorf("check: %s", body)
	}
	if got := len(f.albums()); got != 0 {
		t.Fatalf("checking a link added %d albums", got)
	}

	album := f.add(f.collaborator)
	if album.GetString("addedBy") != f.collaborator.Id || album.GetString("server") != f.immich.URL {
		t.Errorf("album = %v", album.PublicExport())
	}

	// The same album again replaces the link
	if body := f.post("/albums/check", f.link(), f.owner).Body.String(); !strings.Contains(body, `"alreadyAdded":true`) {
		t.Errorf("check: %s", body)
	}
	if again := f.add(f.owner); again.Id != album.Id || again.GetString("addedBy") != f.owner.Id {
		t.Errorf("again = %v", again.PublicExport())
	}
}

func TestLinksThatCannotBeAdded(t *testing.T) {
	f := newPhotosFixture(t)
	single := &testutil.ImmichAlbum{Id: testutil.PhotoId(901), Key: strings.Repeat("s", 60), Individual: true}
	secret := &testutil.ImmichAlbum{Id: testutil.PhotoId(902), Slug: "secret", Password: true}
	server := testutil.NewFakeImmich(t, single, secret)
	unlisted := testutil.NewFakeImmich(t, f.lisbon)
	f.allow(server.URL)

	for link, want := range map[string]string{
		"hello":                             "not_a_link",
		unlisted.URL + "/share/" + albumKey: "not_allowed",
		strings.Replace(unlisted.URL, "http", "https", 1) + "/s/anything": "not_allowed",
		server.URL + "/share/" + albumKey:                                 "link_ended",
		server.URL + "/share/" + single.Key:                               "not_an_album",
		server.URL + "/s/secret":                                          "password",
	} {
		for _, path := range []string{"/albums/check", "/albums"} {
			recorder := f.post(path, link, f.owner)
			if recorder.Code != http.StatusOK || !strings.Contains(recorder.Body.String(), `"state":"`+want+`"`) {
				t.Errorf("%s %s: %d %s, want %s", path, link, recorder.Code, recorder.Body, want)
			}
		}
	}
	if got := len(f.albums()); got != 0 {
		t.Errorf("%d albums were added", got)
	}
	if got := unlisted.Requests(); len(got) != 0 {
		t.Errorf("a server that is not listed was asked for %v", got)
	}
}

func TestAlbumsAreReachedAtTheInternalAddress(t *testing.T) {
	f := newPhotosFixture(t)
	writeSetting(t, f.app, "immich", map[string]any{"mode": "listed", "servers": []map[string]any{
		{"url": "https://Photos.example/", "internalUrl": f.immich.URL},
	}})
	recorder := f.post("/albums", "https://photos.example/share/"+albumKey, f.owner)
	if !strings.Contains(recorder.Body.String(), `"state":"ok","server":"https://photos.example"`) {
		t.Fatalf("add: %s", recorder.Body)
	}
	if got := f.state(f.owner); got != "ok" {
		t.Errorf("state = %s", got)
	}
}

func TestWhoCanSeeAndAddPhotos(t *testing.T) {
	f := newPhotosFixture(t)
	album := f.add(f.owner)
	for name, tc := range map[string]struct {
		who                    *core.Record
		add, list, get, remove int
	}{
		"anonymous": {nil, 401, 401, 401, 404},
		"stranger":  {f.stranger, 403, 403, 403, 404},
		"traveller": {f.traveller, 403, 200, 200, 404},
		// Last, because it removes the album
		"collaborator": {f.collaborator, 200, 200, 200, 204},
	} {
		if name == "collaborator" {
			continue
		}
		f.checkAccess(name, tc.who, album, tc.add, tc.list, tc.get, tc.remove)
	}
	f.checkAccess("collaborator", f.collaborator, album, 200, 200, 200, 204)
	if got := len(f.albums()); got != 0 {
		t.Errorf("%d albums are left", got)
	}
}

func (f *photosFixture) checkAccess(name string, who, album *core.Record, add, list, get, remove int) {
	f.t.Helper()
	for what, tc := range map[string]struct{ got, want int }{
		"check": {f.post("/albums/check", f.link(), who).Code, add},
		"add":   {f.post("/albums", f.link(), who).Code, add},
		"list":  {f.list(who).Code, list},
		"get":   {f.picture(f.trip.Id, album.Id, testutil.PhotoId(1), "preview", who).Code, get},
	} {
		if tc.got != tc.want {
			f.t.Errorf("%s %s: %d, want %d", name, what, tc.got, tc.want)
		}
	}
	url := "/api/collections/trip_albums/records/" + album.Id
	if got := f.client.Request(http.MethodDelete, url, "", who).Code; got != remove {
		f.t.Errorf("%s remove: %d, want %d", name, got, remove)
	}
}

func TestPhotosOfATrip(t *testing.T) {
	f := newPhotosFixture(t)
	album := f.add(f.owner)

	body := f.list(f.traveller).Body.String()
	want := `{"albums":[{"id":"` + album.Id + `","name":"Lisbon","state":"ok","photos":[` +
		`{"id":"` + testutil.PhotoId(1) + `","takenAt":"2026-06-01T09:12:33","width":4000,"height":3000},` +
		`{"id":"` + testutil.PhotoId(2) + `","takenAt":"2026-06-02T23:59:59","video":true,"width":4000,"height":3000}]}]}`
	if strings.TrimSpace(body) != want {
		t.Errorf("list = %s\nwant   %s", body, want)
	}

	// The list is asked for once, whoever wants it
	f.list(f.owner)
	f.picture(f.trip.Id, album.Id, testutil.PhotoId(1), "thumbnail", f.owner)
	if got := f.immich.Count("/search/metadata"); got != 1 {
		t.Errorf("Immich was asked for the list %d times", got)
	}
}

func TestATripWithoutAlbums(t *testing.T) {
	f := newPhotosFixture(t)
	if body := strings.TrimSpace(f.list(f.owner).Body.String()); body != `{"albums":[]}` {
		t.Errorf("list = %s", body)
	}
}

func TestAPicture(t *testing.T) {
	f := newPhotosFixture(t)
	album := f.add(f.owner)
	recorder := f.picture(f.trip.Id, album.Id, testutil.PhotoId(1), "thumbnail", f.traveller)
	content, _ := io.ReadAll(recorder.Body)
	if recorder.Code != http.StatusOK || string(content) != string(testutil.JPEG) {
		t.Fatalf("%d %q", recorder.Code, content)
	}
	for header, want := range map[string]string{
		"Content-Type": "image/jpeg", "Cache-Control": "private, max-age=3600", "Vary": "Authorization",
		"X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox",
		"Content-Length": strconv.Itoa(len(testutil.JPEG)),
	} {
		if got := strings.Join(recorder.Header().Values(header), ", "); !strings.Contains(got, want) {
			t.Errorf("%s = %q, want %q", header, got, want)
		}
	}

	other := testutil.CreateTrip(t, f.app, f.stranger, nil)
	for name, got := range map[string]int{
		"a photo that is not in the album": f.picture(f.trip.Id, album.Id, testutil.PhotoId(77), "preview", f.owner).Code,
		"the original":                     f.picture(f.trip.Id, album.Id, testutil.PhotoId(1), "original", f.owner).Code,
		"an album that does not exist":     f.picture(f.trip.Id, "nothing00000000", testutil.PhotoId(1), "preview", f.owner).Code,
		"an album of another trip":         f.picture(other.Id, album.Id, testutil.PhotoId(1), "preview", f.stranger).Code,
	} {
		if got != http.StatusNotFound {
			t.Errorf("%s: %d", name, got)
		}
	}
	if got := f.immich.Count(testutil.PhotoId(77)); got != 0 {
		t.Error("Immich was asked for a photo that is not in the album")
	}
}

// What Immich answers must not reach the web app as it is: it takes a 401 for
// being signed out, and a 502 to 504 for being offline.
func TestAlbumsThatStopWorking(t *testing.T) {
	for want, change := range map[string]func(*photosFixture){
		"link_ended": func(f *photosFixture) { f.immich.Remove(f.lisbon) },
		"password":   func(f *photosFixture) { f.immich.Change(func() { f.lisbon.Password = true }) },
		"unreachable": func(f *photosFixture) {
			f.immich.Override(func(w http.ResponseWriter, _ *http.Request) bool {
				w.WriteHeader(http.StatusBadGateway)
				return true
			})
		},
		"not_allowed": func(f *photosFixture) { f.allow("https://elsewhere.example") },
	} {
		t.Run(want, func(t *testing.T) {
			f := newPhotosFixture(t)
			album := f.add(f.owner)
			change(f)
			if got := f.state(f.traveller); got != want {
				t.Errorf("state = %s", got)
			}
			if got := f.picture(f.trip.Id, album.Id, testutil.PhotoId(1), "preview", f.traveller).Code; got != http.StatusNotFound {
				t.Errorf("picture: %d", got)
			}
			if got := len(f.albums()); got != 1 {
				t.Errorf("%d albums are left", got)
			}
		})
	}
}

// Someone deletes a link with a name, and later gives the name to another album.
func TestALinkThatOpensAnotherAlbumNow(t *testing.T) {
	f := newPhotosFixture(t)
	f.immich.Change(func() { f.lisbon.Key, f.lisbon.Slug = "", "trip" })
	if body := f.post("/albums", f.immich.URL+"/s/trip", f.owner).Body.String(); !strings.Contains(body, `"state":"ok"`) {
		t.Fatalf("add: %s", body)
	}
	f.immich.Change(func() { f.lisbon.Id, f.lisbon.Name = testutil.PhotoId(950), "Private" })
	album := f.albums()[0]
	if body := f.list(f.traveller).Body.String(); !strings.Contains(body, `"state":"link_ended","photos":[]`) {
		t.Errorf("list = %s", body)
	}
	if got := f.picture(f.trip.Id, album.Id, testutil.PhotoId(1), "preview", f.traveller).Code; got != http.StatusNotFound {
		t.Errorf("picture: %d", got)
	}
}

func TestTurningPhotosOff(t *testing.T) {
	f := newPhotosFixture(t)
	f.add(f.owner)
	settings := func() string { return f.client.Request(http.MethodGet, "/site-settings.json", "", nil).Body.String() }
	if body := settings(); !strings.Contains(body, `"photosEnabled":true`) || strings.Contains(body, f.immich.URL) {
		t.Errorf("settings = %s", body)
	}
	writeSetting(t, f.app, "immich", map[string]any{"mode": "off", "servers": []map[string]any{{"url": f.immich.URL}}})
	if body := settings(); !strings.Contains(body, `"photosEnabled":false`) {
		t.Errorf("settings = %s", body)
	}
	if got := f.state(f.owner); got != "not_allowed" {
		t.Errorf("state = %s", got)
	}
	if body := f.post("/albums/check", f.link(), f.owner).Body.String(); !strings.Contains(body, `"not_allowed"`) {
		t.Errorf("check = %s", body)
	}
}

func TestPhotosAreOffOnANewServer(t *testing.T) {
	app := testutil.NewApp(t)
	body := testutil.NewClient(t, app).Request(http.MethodGet, "/site-settings.json", "", nil).Body.String()
	if !strings.Contains(body, `"photosEnabled":false`) {
		t.Errorf("settings = %s", body)
	}
}

// The link is someone's secret. It is nowhere in what Surmai answers, and
// nobody can find it out through filters either.
func TestTheLinkStaysSecret(t *testing.T) {
	f := newPhotosFixture(t)
	f.add(f.owner)
	records := "/api/collections/trip_albums/records"
	for name, body := range map[string]string{
		"check":   f.post("/albums/check", f.link(), f.owner).Body.String(),
		"add":     f.post("/albums", f.link(), f.owner).Body.String(),
		"list":    f.list(f.owner).Body.String(),
		"records": f.client.Request(http.MethodGet, records+"?expand=trip,addedBy&fields=*,linkSecret", "", f.owner).Body.String(),
		"trip":    f.client.Request(http.MethodGet, "/api/collections/trips/records/"+f.trip.Id+"?expand=trip_albums_via_trip", "", f.owner).Body.String(),
	} {
		if strings.Contains(body, albumKey) || strings.Contains(body, "linkSecret") {
			t.Errorf("%s gives away the link: %s", name, body)
		}
	}
	guess := f.client.Request(http.MethodGet, records+"?filter=(linkSecret~'JUck')", "", f.owner)
	if strings.Contains(guess.Body.String(), `"totalItems":1`) {
		t.Errorf("a filter finds the link: %s", guess.Body)
	}
	if body := f.client.Request(http.MethodGet, records, "", f.traveller).Body.String(); !strings.Contains(body, `"addedByName":"ana@example.com"`) {
		t.Errorf("records = %s", body)
	}

	// Nor in an export
	export, err := os.CreateTemp(t.TempDir(), "export-*.zip")
	if err != nil {
		t.Fatal(err)
	}
	defer export.Close()
	if err := trips.ExportTripArchive(f.app, f.trip, export, &core.RequestInfo{Auth: f.owner}); err != nil {
		t.Fatal(err)
	}
	archive, err := zip.OpenReader(export.Name())
	if err != nil {
		t.Fatal(err)
	}
	defer archive.Close()
	for _, file := range archive.File {
		reader, err := file.Open()
		if err != nil {
			t.Fatal(err)
		}
		content, _ := io.ReadAll(reader)
		reader.Close()
		if strings.Contains(string(content), albumKey) || strings.Contains(string(content), f.lisbon.Id) {
			t.Errorf("%s in the export has the album", file.Name)
		}
	}
}

func TestAlbumsAreOnlyMadeFromCheckedLinks(t *testing.T) {
	f := newPhotosFixture(t)
	album := f.add(f.owner)
	records := "/api/collections/trip_albums/records"
	body := `{"trip":"` + f.trip.Id + `","addedBy":"` + f.owner.Id + `","server":"http://127.0.0.1","albumId":"x","linkKind":"key","linkSecret":"y"}`
	if got := f.client.Request(http.MethodPost, records, body, f.owner).Code; got != http.StatusForbidden {
		t.Errorf("create: %d", got)
	}
	if got := f.client.Request(http.MethodPatch, records+"/"+album.Id, `{"server":"http://127.0.0.1"}`, f.owner).Code; got != http.StatusForbidden {
		t.Errorf("update: %d", got)
	}
}

func TestAlbumsGoWithWhoAddedThem(t *testing.T) {
	remove := func(f *photosFixture, body string) {
		f.t.Helper()
		recorder := f.client.Request(http.MethodPatch, "/api/collections/trips/records/"+f.trip.Id, body, f.owner)
		if recorder.Code != http.StatusOK {
			f.t.Fatalf("%d %s", recorder.Code, recorder.Body)
		}
	}
	for name, tc := range map[string]struct {
		addedBy func(*photosFixture) *core.Record
		change  func(*photosFixture)
		left    int
	}{
		"taken off the trip": {
			func(f *photosFixture) *core.Record { return f.collaborator },
			func(f *photosFixture) { remove(f, `{"collaborators-":"`+f.collaborator.Id+`"}`) }, 0,
		},
		"replaced by others": {
			func(f *photosFixture) *core.Record { return f.collaborator },
			func(f *photosFixture) { remove(f, `{"collaborators":["`+f.stranger.Id+`"]}`) }, 0,
		},
		"account deleted": {
			func(f *photosFixture) *core.Record { return f.collaborator },
			func(f *photosFixture) {
				if err := f.app.Delete(f.collaborator); err != nil {
					f.t.Fatal(err)
				}
			}, 0,
		},
		"someone else leaves": {
			func(f *photosFixture) *core.Record { return f.owner },
			func(f *photosFixture) { remove(f, `{"collaborators-":"`+f.collaborator.Id+`"}`) }, 1,
		},
		"someone joins": {
			func(f *photosFixture) *core.Record { return f.collaborator },
			func(f *photosFixture) { remove(f, `{"collaborators+":"`+f.stranger.Id+`"}`) }, 1,
		},
		"trip renamed": {
			func(f *photosFixture) *core.Record { return f.collaborator },
			func(f *photosFixture) { remove(f, `{"name":"Portugal"}`) }, 1,
		},
		"trip deleted": {
			func(f *photosFixture) *core.Record { return f.owner },
			func(f *photosFixture) {
				if err := f.app.Delete(f.trip); err != nil {
					f.t.Fatal(err)
				}
			}, 0,
		},
	} {
		t.Run(name, func(t *testing.T) {
			f := newPhotosFixture(t)
			f.add(tc.addedBy(f))
			tc.change(f)
			if got := len(f.albums()); got != tc.left {
				t.Errorf("%d albums are left, want %d", got, tc.left)
			}
		})
	}
}

func TestLimitsOnAlbums(t *testing.T) {
	f := newPhotosFixture(t)
	var albums []*testutil.ImmichAlbum
	for i := range photos.MaxAlbums + 1 {
		albums = append(albums, &testutil.ImmichAlbum{Id: testutil.PhotoId(i), Slug: "album-" + strconv.Itoa(i)})
	}
	server := testutil.NewFakeImmich(t, albums...)
	f.allow(server.URL)
	for i, album := range albums {
		want := http.StatusOK
		if i == photos.MaxAlbums {
			want = http.StatusBadRequest
		}
		if got := f.post("/albums", server.URL+"/s/"+album.Slug, f.owner); got.Code != want {
			t.Errorf("album %d: %d %s", i, got.Code, got.Body)
		}
	}

	// Guessing at links ends after a while, and only for whoever does it
	for range routes.AlbumLinksPerHour {
		f.post("/albums/check", server.URL+"/s/guess", f.collaborator)
	}
	if got := f.post("/albums/check", server.URL+"/s/guess", f.collaborator).Code; got != http.StatusTooManyRequests {
		t.Errorf("one guess too many: %d", got)
	}
	if got := f.post("/albums/check", server.URL+"/s/album-1", f.owner).Code; got != http.StatusOK {
		t.Errorf("someone else: %d", got)
	}
}

func TestCheckingAnImmichServer(t *testing.T) {
	f := newPhotosFixture(t)
	check := func(body string, as *core.Record) *httptest.ResponseRecorder {
		return f.client.Request(http.MethodPost, "/api/surmai/settings/immich/check", body, as)
	}
	admin := testutil.Superuser(t, f.app)
	if got := check(`{"url":"`+f.immich.URL+`"}`, f.owner).Code; got != http.StatusForbidden {
		t.Errorf("a user: %d", got)
	}
	if body := check(`{"url":"https://photos.example","internalUrl":"`+f.immich.URL+`/"}`, admin).Body.String(); !strings.Contains(body, `"reachable":true`) ||
		!strings.Contains(body, `"supported":true`) || !strings.Contains(body, `"version":"4.0.1"`) {
		t.Errorf("check = %s", body)
	}
	if got := check(`{"url":"photos"}`, admin).Code; got != http.StatusBadRequest {
		t.Errorf("not an address: %d", got)
	}
	f.immich.Close()
	if body := check(`{"url":"`+f.immich.URL+`"}`, admin).Body.String(); !strings.Contains(body, `"reachable":false`) {
		t.Errorf("check = %s", body)
	}
}
