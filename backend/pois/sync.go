package pois

import (
	"backend/cache"
	"backend/explore"
	"backend/settings"
	bt "backend/types"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"gazetteer/squares"
	"strconv"
	"strings"
	"time"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/types"
)

const (
	// planEvery is how often the trips are gone through even if none changed,
	// since some end and others come up.
	planEvery = 24 * time.Hour

	// keepUnused is how long a square stays that no trip needs and nobody looks at.
	keepUnused = 30 * 24 * time.Hour

	// maxDestinations is how many destinations of one trip are fetched ahead of
	// time. The others are when someone explores them.
	maxDestinations = 30

	// SquaresPerHour is how many squares one user can have fetched by looking
	// around the map.
	SquaresPerHour = 300

	longestPause = time.Hour
)

// overpassGap is left between questions to an Overpass server. Public ones
// block a sender that asks too much.
var overpassGap = 2 * time.Second

// Start lets runs begin by themselves: when a trip or the settings change, when
// somebody explores a place that is not there yet, and every minute for what is
// left. When the places cannot be opened yet, that is tried again each minute:
// giving up would leave people waiting for places until the next restart.
func Start(app core.App) error {
	app.Store().Set(startedKey, true)
	err := app.Cron().Add("PlacesExplorerJob", "* * * * *", func() {
		store, err := For(app)
		if err != nil {
			app.Logger().Error("Could not prepare the places of the explorer", "error", err)
			return
		}
		store.wake()
	})
	if err != nil {
		return err
	}
	store, err := For(app)
	if err != nil {
		return err
	}
	store.started.Store(true)
	// After an update the file may be empty
	go store.wake()
	return nil
}

func tripChanged(e *core.RecordEvent) error {
	// A new record has no original, so its destinations always differ
	before := e.Record.Original()
	if before.GetString("destinations") != e.Record.GetString("destinations") ||
		before.GetString("endDate") != e.Record.GetString("endDate") || e.Type == core.ModelEventTypeCreate {
		lookAgain(e.App, false)
	}
	return e.Next()
}

func settingChanged(e *core.RecordEvent) error {
	if e.Record.Id == settings.PlacesExplorerKey {
		lookAgain(e.App, true)
	}
	return e.Next()
}

func lookAgain(app core.App, fresh bool) {
	store, err := For(app)
	if err != nil {
		app.Logger().Error("Could not prepare the places of the explorer", "error", err)
		return
	}
	store.replan.Store(true)
	if fresh {
		store.recheck.Store(true)
		store.answered()
	}
	if store.started.Load() {
		go store.wake()
	}
}

// wake starts a run, or has the one that is going look again when it is done.
func (s *Store) wake() {
	s.again.Store(true)
	for s.again.Load() && s.running.TryLock() {
		s.again.Store(false)
		if err := s.run(context.Background(), time.Now); err != nil {
			s.app.Logger().Warn("The places for the explorer could not be fetched", "error", err)
		}
		s.running.Unlock()
	}
}

// Run fetches what is needed and due, and returns when nothing is left or the
// source does not answer.
func Run(app core.App, clock func() time.Time) error {
	store, err := For(app)
	if err != nil {
		return err
	}
	store.running.Lock()
	defer store.running.Unlock()
	return store.run(context.Background(), clock)
}

func (s *Store) run(ctx context.Context, clock func() time.Time) error {
	config := settings.FetchPlacesExplorer(s.app)
	if !config.Enabled || s.paused(clock()) {
		return nil
	}
	from := s.source(config)
	changed, err := from.prepare(ctx, clock())
	if err != nil {
		return s.failed(err, clock())
	}
	if err := s.plan(from, config.RadiusKm, changed, clock()); err != nil {
		return err
	}

	for {
		now := clock()
		var name, version string
		err := s.db.NewQuery("SELECT name, version FROM squares WHERE due > 0 AND due <= {:now} ORDER BY rank, due LIMIT 1").
			Bind(dbx.Params{"now": now.Unix()}).Row(&name, &version)
		if errors.Is(err, sql.ErrNoRows) {
			return nil
		} else if err != nil {
			return err
		}
		square, err := squares.Parse(name)
		if err != nil {
			return err
		}

		current, covered := from.current(square)
		if !covered {
			if err := s.replace(square, "uncovered", "", nil, time.Time{}, now); err != nil {
				return err
			}
			continue
		}
		pois, err := from.fetch(ctx, square, current)
		if errors.Is(err, errGone) {
			// The index is older than the files. Read it again before the next try.
			note := s.indexNote()
			note.Checked = time.Time{}
			if err := s.saveIndexNote(s.db, note); err != nil {
				return err
			}
		}
		if err != nil {
			if putOff := s.putOff(name, now); putOff != nil {
				return putOff
			}
			return s.failed(err, now)
		}
		s.answered()
		if err := s.replace(square, "ready", current, pois, time.Time{}, now); err != nil {
			return err
		}
		if _, ok := from.(*overpass); ok {
			time.Sleep(overpassGap)
		}
	}
}

// putOff has the square wait longer each time, so one that always fails does
// not hold up the others.
func (s *Store) putOff(name string, now time.Time) error {
	_, err := s.db.NewQuery(`UPDATE squares SET attempts = attempts + 1,
		due = {:now} + min(3600, 10 << min(attempts, 9)) WHERE name = {:name}`).
		Bind(dbx.Params{"now": now.Unix(), "name": name}).Execute()
	return err
}

func (s *Store) paused(now time.Time) bool {
	s.mutex.Lock()
	defer s.mutex.Unlock()
	return now.Before(s.pausedUntil)
}

func (s *Store) failed(err error, now time.Time) error {
	s.mutex.Lock()
	defer s.mutex.Unlock()
	s.pausedUntil = now.Add(min(longestPause, 5*time.Second<<min(s.failures, 10)))
	s.failures++
	s.lastError = err.Error()
	return err
}

func (s *Store) noteIndexError(err error) {
	s.mutex.Lock()
	defer s.mutex.Unlock()
	s.indexError = ""
	if err != nil {
		s.indexError = err.Error()
	}
}

func (s *Store) answered() {
	s.mutex.Lock()
	defer s.mutex.Unlock()
	s.pausedUntil, s.failures, s.lastError = time.Time{}, 0, ""
}

// plan queues the squares of current and upcoming trips that are missing or
// outdated, and drops those nobody needs. It does so when the trips or the
// source changed, and once a day.
func (s *Store) plan(from source, radius int, changed bool, now time.Time) error {
	var planned int64
	if stored, err := getMeta(s.db, "planned"); err != nil {
		return err
	} else if stored != nil {
		planned, _ = strconv.ParseInt(string(stored), 10, 64)
	}
	if !s.replan.Swap(false) && !changed && now.Sub(time.Unix(planned, 0)) < planEvery {
		return nil
	}

	needed, err := s.needed(radius, now)
	if err != nil {
		s.replan.Store(true)
		return err
	}
	err = s.db.Transactional(func(tx *dbx.Tx) error {
		if err := setMeta(tx, "planned", strconv.AppendInt(nil, now.Unix(), 10)); err != nil {
			return err
		}
		for square, rank := range needed {
			if err := want(tx, from, square, rank, now); err != nil {
				return err
			}
		}
		old := dbx.Params{"old": now.Add(-keepUnused).Unix()}
		for _, statement := range []string{
			"DELETE FROM pois_area WHERE id IN (SELECT p.id FROM pois p JOIN squares q ON q.name = p.square WHERE q.used < {:old})",
			"DELETE FROM pois WHERE square IN (SELECT name FROM squares WHERE used < {:old})",
			"DELETE FROM squares WHERE used < {:old}",
		} {
			if _, err := tx.NewQuery(statement).Bind(old).Execute(); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		// The next run has to do it, and not the one tomorrow
		s.replan.Store(true)
	}
	return err
}

// needed lists the squares around the destinations of trips that are not over,
// each with its place in line: the square of a destination before those around it.
func (s *Store) needed(radius int, now time.Time) (map[squares.Square]int, error) {
	var trips []struct {
		Destinations string `db:"destinations"`
	}
	// A day and more to spare, for trips that end in a time zone far away
	err := s.app.DB().Select("destinations").From("trips").
		Where(dbx.NewExp("endDate >= {:since}", dbx.Params{"since": now.UTC().Add(-48 * time.Hour).Format(types.DefaultDateLayout)})).
		All(&trips)
	if err != nil {
		return nil, err
	}
	needed := map[squares.Square]int{}
	for _, trip := range trips {
		var destinations []bt.Destination
		if json.Unmarshal([]byte(trip.Destinations), &destinations) != nil {
			continue
		}
		for _, destination := range destinations[:min(len(destinations), maxDestinations)] {
			lat, lon, ok := Coordinates(destination)
			if !ok {
				continue
			}
			for i, square := range squares.Within(lat, lon, float64(radius)) {
				if rank, there := needed[square]; !there || i+1 < rank {
					needed[square] = i + 1
				}
			}
		}
	}
	return needed, nil
}

// Coordinates reads where a destination is. Some have none.
func Coordinates(destination bt.Destination) (lat, lon float64, ok bool) {
	lat, latErr := strconv.ParseFloat(strings.TrimSpace(destination.Latitude), 64)
	lon, lonErr := strconv.ParseFloat(strings.TrimSpace(destination.Longitude), 64)
	ok = latErr == nil && lonErr == nil && lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180 && (lat != 0 || lon != 0)
	return lat, lon, ok
}

type stored struct {
	State, Version     string
	Due, Rank, Fetched int64
	Attempts, Used     int64
}

func lookUp(db dbx.Builder, square squares.Square) (*stored, error) {
	var found stored
	err := db.NewQuery("SELECT state, version, due, rank, fetched, attempts, used FROM squares WHERE name = {:name}").
		Bind(dbx.Params{"name": square.Name()}).One(&found)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	return &found, err
}

// want makes sure a square is there or on its way. What is there stays in use
// until something newer has arrived.
func want(db dbx.Builder, from source, square squares.Square, rank int, now time.Time) error {
	found, err := lookUp(db, square)
	if err != nil {
		return err
	}
	if found == nil {
		_, err := db.NewQuery("INSERT INTO squares (name, due, rank, used) VALUES ({:name}, {:now}, {:rank}, {:now})").
			Bind(dbx.Params{"name": square.Name(), "now": now.Unix(), "rank": rank}).Execute()
		return err
	}

	due := found.Due
	if due == 0 {
		// Without a source it is enough that the square is there: it is looked
		// at again when the trips are gone through
		if from != nil {
			current, covered := from.current(square)
			switch {
			case found.State == "uncovered" && covered,
				found.State == "ready" && (!covered || from.outdated(found.Version, time.Unix(found.Fetched, 0), current, now)):
				due = now.Unix()
			}
		}
	} else if rank == 0 && found.State == "waiting" && found.Attempts == 0 {
		due = min(due, now.Unix())
	}
	if due == found.Due && int64(rank) >= found.Rank && now.Unix()-found.Used < 24*3600 {
		return nil
	}
	_, err = db.NewQuery("UPDATE squares SET due = {:due}, rank = min(rank, {:rank}), used = {:now} WHERE name = {:name}").
		Bind(dbx.Params{"due": due, "rank": rank, "now": now.Unix(), "name": square.Name()}).Execute()
	return err
}

// Result is what a search finds.
type Result struct {
	Places []explore.Place `json:"places"`
	// Preparing means that places are still being fetched, so the same search
	// has more to show in a moment.
	Preparing bool `json:"preparing,omitempty"`
	// Failing means that the source does not answer. It is tried again.
	Failing bool `json:"failing,omitempty"`
	// Uncovered means that the source has nothing on this part of the world.
	Uncovered bool `json:"uncovered,omitempty"`
}

// ErrTooMany is returned to a user who has more fetched than anyone looks at.
var ErrTooMany = errors.New("too many new areas in an hour")

// known gives the source as last seen, or nil. Its index tells whether something
// newer is there. Reading it again is left to the runs, so that nobody who
// searches waits for the source.
func (s *Store) known(config settings.PlacesExplorer) source {
	if config.Source != settings.GazetteerSource {
		return s.source(config)
	}
	g := s.source(config).(*gazetteer)
	if g.index = s.storedIndex(s.indexNote(), g.address); g.index == nil {
		return nil
	}
	return g
}

// wantAround has the squares around a point fetched that are not there yet. It
// tells whether some are still on their way, and whether the source has nothing
// on the one in the middle.
func (s *Store) wantAround(from source, userId string, lat, lon, km float64, now time.Time) (preparing, uncovered bool, err error) {
	center := squares.At(lat, lon)
	missing := false
	for _, square := range squares.Within(lat, lon, km) {
		found, err := lookUp(s.db, square)
		if err != nil {
			return false, false, err
		}
		if found == nil && cache.Count("explore-squares-"+userId, time.Hour) > SquaresPerHour {
			return false, false, ErrTooMany
		}
		if err := want(s.db, from, square, 0, now); err != nil {
			return false, false, err
		}
		if found == nil || found.State == "waiting" || found.Due > 0 {
			missing = true
		}
		preparing = preparing || found == nil || found.State == "waiting"
		uncovered = uncovered || (square == center && found != nil && found.State == "uncovered")
	}
	if missing && s.started.Load() {
		go s.wake()
	}
	return preparing, uncovered, nil
}

// Search finds places, and has the squares fetched that are not there yet.
func Search(app core.App, userId string, search explore.Search, now time.Time) (*Result, error) {
	store, err := For(app)
	if err != nil {
		return nil, err
	}
	from := store.known(settings.FetchPlacesExplorer(app))
	result := &Result{}
	result.Preparing, result.Uncovered, err =
		store.wantAround(from, userId, search.Latitude, search.Longitude, float64(search.Radius)/1000, now)
	if err != nil {
		return nil, err
	}
	if result.Preparing {
		store.mutex.Lock()
		result.Failing = store.failures > 1
		store.mutex.Unlock()
	}

	result.Places, err = store.find(search)
	return result, err
}

// Refresh has the Gazetteer asked for news now, and everything that is kept
// fetched again, even what did not change there. What is there stays in use
// until the new places have arrived.
func Refresh(app core.App, now time.Time) error {
	store, err := For(app)
	if err != nil {
		return err
	}
	_, err = store.db.NewQuery("UPDATE squares SET due = {:now}, attempts = 0").
		Bind(dbx.Params{"now": now.Unix()}).Execute()
	if err != nil {
		return err
	}
	lookAgain(app, true)
	return nil
}

// Status is what administrators see of all this.
type Status struct {
	Squares int `json:"squares"`
	// Waiting are the squares that are still to be fetched, or fetched again.
	Waiting int `json:"waiting"`
	Places  int `json:"places"`
	// Bytes is how large the file with them is.
	Bytes int64 `json:"bytes"`
	// Updated is the date of the data of a Gazetteer, and Areas what it covers.
	Updated string   `json:"updated,omitempty"`
	Areas   []string `json:"areas,omitempty"`
	// Checked is when a Gazetteer last said what it has, and Fetched when places
	// last arrived.
	Checked string `json:"checked,omitempty"`
	Fetched string `json:"fetched,omitempty"`
	Error   string `json:"error,omitempty"`
}

// GetStatus tells how far the places are.
func GetStatus(app core.App) (*Status, error) {
	store, err := For(app)
	if err != nil {
		return nil, err
	}
	status := &Status{}
	var fetched int64
	err = store.db.NewQuery("SELECT count(*), coalesce(sum(due > 0), 0), coalesce(max(fetched), 0) FROM squares").
		Row(&status.Squares, &status.Waiting, &fetched)
	if err != nil {
		return nil, err
	}
	if fetched > 0 {
		status.Fetched = time.Unix(fetched, 0).UTC().Format(time.RFC3339)
	}
	if err := store.db.NewQuery("SELECT count(*) FROM pois").Row(&status.Places); err != nil {
		return nil, err
	}
	err = store.db.NewQuery("SELECT page_count * page_size FROM pragma_page_count(), pragma_page_size()").Row(&status.Bytes)
	if err != nil {
		return nil, err
	}

	config := settings.FetchPlacesExplorer(app)
	fromGazetteer := config.Source == settings.GazetteerSource
	if fromGazetteer {
		note := store.indexNote()
		if index := store.storedIndex(note, strings.TrimRight(config.GazetteerUrl, "/")); index != nil {
			status.Updated, status.Areas = index.Updated, index.Areas
			if !note.Answered.IsZero() {
				status.Checked = note.Answered.UTC().Format(time.RFC3339)
			}
		}
	}
	store.mutex.Lock()
	status.Error = store.lastError
	if status.Error == "" && fromGazetteer {
		status.Error = store.indexError
	}
	store.mutex.Unlock()
	return status, nil
}
