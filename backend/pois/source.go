package pois

import (
	"backend/explore"
	"backend/settings"
	"backend/useragent"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"gazetteer/osm"
	"gazetteer/squares"
	"hash/fnv"
	"io"
	"net/http"
	"net/url"
	"slices"
	"sort"
	"strconv"
	"strings"
	"time"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// Larger than any real file. The address can be anyone's server.
const (
	maxIndex  = 64 << 20
	maxSquare = 128 << 20
)

// The versions of squares that have no fingerprint.
const (
	emptyVersion = "empty"
	// Followed by a hash of what was asked for, so that a change of it is noticed
	overpassVersion = "overpass-"
)

// checkEvery is how often a Gazetteer is asked whether there is anything new. It
// also is when Surmai starts and when the settings are saved.
const checkEvery = 24 * time.Hour

// overpassAge is how long the places of an Overpass server are used, which
// cannot tell whether they changed.
const overpassAge = 30 * 24 * time.Hour

var client = &http.Client{Timeout: 2 * time.Minute}

// A source has the points of interest of squares.
type source interface {
	// prepare makes sure the source can answer, and tells whether squares may
	// have changed since the last time.
	prepare(ctx context.Context, now time.Time) (changed bool, err error)
	// current gives the version of a square to have now, or false when the
	// source does not cover it.
	current(square squares.Square) (version string, covered bool)
	// outdated tells whether what is stored has to be fetched again.
	outdated(version string, fetched time.Time, current string, now time.Time) bool
	fetch(ctx context.Context, square squares.Square, version string) ([]squares.Poi, error)
}

func (s *Store) source(config settings.PlacesExplorer) source {
	if config.Source == settings.GazetteerSource {
		return &gazetteer{store: s, address: strings.TrimRight(config.GazetteerUrl, "/")}
	}
	return &overpass{endpoint: config.OverpassUrl}
}

// errGone is returned for a file that is not there any more, because the index
// is older than it.
var errGone = errors.New("the file is gone")

type statusError struct {
	status int
	body   string
}

func (e statusError) Error() string {
	return "answered " + strconv.Itoa(e.status) + ": " + e.body
}

func send(request *http.Request, accept ...int) (*http.Response, error) {
	useragent.Apply(request)
	response, err := client.Do(request)
	if err != nil {
		return nil, err
	}
	if slices.Contains(append(accept, http.StatusOK), response.StatusCode) {
		return response, nil
	}
	defer response.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(response.Body, 300))
	return nil, statusError{response.StatusCode, strings.Join(strings.Fields(string(body)), " ")}
}

// gazetteer reads the files a Gazetteer publishes.
type gazetteer struct {
	store   *Store
	address string
	index   *squares.Index
}

// indexNote is kept beside the index: where it is from, and when it was last looked at.
type indexNote struct {
	Address string    `json:"address"`
	ETag    string    `json:"etag"`
	Checked time.Time `json:"checked"`
	// Answered is when the Gazetteer last said what it has. Checked can be
	// another time, to have it asked again sooner.
	Answered time.Time `json:"answered"`
}

func (s *Store) indexNote() indexNote {
	var note indexNote
	if stored, err := getMeta(s.app.DB(), "index_note"); err == nil && stored != nil {
		_ = json.Unmarshal(stored, &note)
	}
	return note
}

func (s *Store) saveIndexNote(db dbx.Builder, note indexNote) error {
	text, err := json.Marshal(note)
	if err != nil {
		return err
	}
	return setMeta(db, "index_note", text)
}

func (g *gazetteer) prepare(ctx context.Context, now time.Time) (bool, error) {
	note := g.store.indexNote()
	g.index = g.store.storedIndex(note, g.address)
	if recheck := g.store.recheck.Swap(false); g.index != nil && !recheck && now.Sub(note.Checked) < checkEvery {
		return false, nil
	}

	changed, err := g.refresh(ctx, note, now)
	g.store.noteIndexError(err)
	if err != nil && g.index != nil {
		// The one there is still good enough to go on with. Look again in an hour.
		g.store.app.Logger().Warn("Could not read the index of the Gazetteer", "address", g.address, "error", err)
		note.Checked = now.Add(time.Hour - checkEvery)
		return false, g.store.saveIndexNote(g.store.app.DB(), note)
	}
	return changed, err
}

func (g *gazetteer) refresh(ctx context.Context, note indexNote, now time.Time) (bool, error) {
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, g.address+"/"+squares.IndexPath, nil)
	if err != nil {
		return false, err
	}
	if g.index != nil && note.ETag != "" {
		request.Header.Set("If-None-Match", note.ETag)
	}
	response, err := send(request, http.StatusNotModified)
	if err != nil {
		return false, fmt.Errorf("the index: %w", err)
	}
	defer response.Body.Close()
	if response.StatusCode == http.StatusNotModified && g.index != nil {
		note.Checked, note.Answered = now, now
		return false, g.store.saveIndexNote(g.store.app.DB(), note)
	}

	content, err := io.ReadAll(io.LimitReader(response.Body, maxIndex))
	if err != nil {
		return false, fmt.Errorf("the index: %w", err)
	}
	index, err := squares.ReadIndex(strings.NewReader(string(content)), maxIndex)
	if err != nil {
		return false, fmt.Errorf("the index: %w", err)
	}
	err = g.store.app.RunInTransaction(func(txApp core.App) error {
		tx := txApp.DB()
		if err := setMeta(tx, "index", content); err != nil {
			return err
		}
		return g.store.saveIndexNote(tx, indexNote{Address: g.address, ETag: response.Header.Get("ETag"), Checked: now, Answered: now})
	})
	if err != nil {
		return false, err
	}
	g.index = index
	g.store.setIndex(index)
	return true, nil
}

// storedIndex is the index as last read from this address, if there is one.
func (s *Store) storedIndex(note indexNote, address string) *squares.Index {
	if note.Address != address {
		return nil
	}
	s.mutex.Lock()
	defer s.mutex.Unlock()
	if s.index == nil {
		content, err := getMeta(s.app.DB(), "index")
		if err != nil || content == nil {
			return nil
		}
		if s.index, err = squares.ReadIndex(strings.NewReader(string(content)), maxIndex); err != nil {
			return nil
		}
	}
	return s.index
}

func (s *Store) setIndex(index *squares.Index) {
	s.mutex.Lock()
	defer s.mutex.Unlock()
	s.index = index
}

func (g *gazetteer) current(square squares.Square) (string, bool) {
	if version := g.index.Squares[square.Name()]; version != "" {
		return version, true
	}
	covered := g.index.WholeWorld() || has(g.index.Covered, square.Name()) || has(g.index.Partial, square.Name())
	return emptyVersion, covered
}

// has looks a name up in a sorted list.
func has(sorted []string, name string) bool {
	i := sort.SearchStrings(sorted, name)
	return i < len(sorted) && sorted[i] == name
}

func (g *gazetteer) outdated(version string, _ time.Time, current string, _ time.Time) bool {
	return version != current
}

func (g *gazetteer) fetch(ctx context.Context, square squares.Square, version string) ([]squares.Poi, error) {
	if version == emptyVersion {
		return nil, nil
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, g.address+"/"+squares.Path(square.Name(), version), nil)
	if err != nil {
		return nil, err
	}
	response, err := send(request)
	var status statusError
	if errors.As(err, &status) && status.status == http.StatusNotFound {
		return nil, errGone
	}
	if err != nil {
		return nil, err
	}
	defer response.Body.Close()
	return squares.Decode(io.LimitReader(response.Body, maxSquare), square, version, maxSquare)
}

// overpass asks an Overpass server, which was the only source before Gazetteer.
type overpass struct {
	endpoint string
}

func (o *overpass) prepare(context.Context, time.Time) (bool, error) { return false, nil }

func (o *overpass) current(squares.Square) (string, bool) {
	hash := fnv.New64a()
	_, _ = hash.Write([]byte(strings.Join(explore.Tags(), " ")))
	return overpassVersion + strconv.FormatUint(hash.Sum64(), 16), true
}

func (o *overpass) outdated(version string, fetched time.Time, current string, now time.Time) bool {
	return version != current || now.Sub(fetched) >= overpassAge
}

const (
	overpassSeconds = 90
	overpassMemory  = 256 << 20
)

// overpassQuery asks for everything in the square that the explorer can show.
func overpassQuery(square squares.Square) string {
	south, west, north, east := square.Bounds()
	var query strings.Builder
	fmt.Fprintf(&query, "[out:json][timeout:%d][maxsize:%d][bbox:%.1f,%.1f,%.1f,%.1f];(",
		overpassSeconds, overpassMemory, south, west, north, east)
	keys := osm.Set{}
	for _, tag := range explore.Tags() {
		keys[tag] = true
	}
	byKey := keys.ByKey()
	names := make([]string, 0, len(byKey))
	for key := range byKey {
		names = append(names, key)
	}
	sort.Strings(names)
	for _, key := range names {
		fmt.Fprintf(&query, `nwr["name"]["%s"~"^(%s)$"];`, key, strings.Join(byKey[key], "|"))
	}
	query.WriteString(");out center qt;")
	return query.String()
}

func (o *overpass) fetch(ctx context.Context, square squares.Square, _ string) ([]squares.Poi, error) {
	form := url.Values{"data": {overpassQuery(square)}}
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, o.endpoint, strings.NewReader(form.Encode()))
	if err != nil {
		return nil, err
	}
	request.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	response, err := send(request)
	if err != nil {
		return nil, err
	}
	defer response.Body.Close()
	return parseOverpass(io.LimitReader(response.Body, maxSquare), square)
}

func parseOverpass(content io.Reader, square squares.Square) ([]squares.Poi, error) {
	type position struct{ Lat, Lon float64 }
	var response struct {
		Remark   string `json:"remark"`
		Elements []struct {
			Type   string            `json:"type"`
			Id     int64             `json:"id"`
			Lat    *float64          `json:"lat"`
			Lon    *float64          `json:"lon"`
			Center *position         `json:"center"`
			Tags   map[string]string `json:"tags"`
		} `json:"elements"`
	}
	if err := json.NewDecoder(content).Decode(&response); err != nil {
		return nil, err
	}
	// Overpass answers 200 to a query it had to stop, and says so in a remark
	if strings.Contains(strings.ToLower(response.Remark), "runtime error") {
		return nil, fmt.Errorf("overpass stopped the query: %s", response.Remark)
	}

	kinds := osm.NewSet()
	seen := map[string]bool{}
	var pois []squares.Poi
	for _, element := range response.Elements {
		var at position
		switch {
		case element.Lat != nil && element.Lon != nil:
			at = position{*element.Lat, *element.Lon}
		case element.Center != nil:
			at = *element.Center
		default:
			continue
		}
		id := fmt.Sprintf("%s/%d", element.Type, element.Id)
		// What crosses the edge belongs to the square its middle is in
		if seen[id] || !square.Contains(at.Lat, at.Lon) {
			continue
		}
		if poi, ok := kinds.Poi(id, at.Lat, at.Lon, element.Tags); ok {
			seen[id] = true
			pois = append(pois, poi)
		}
	}
	return pois, nil
}
