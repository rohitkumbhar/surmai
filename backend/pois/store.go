// Package pois keeps the points of interest around the destinations of trips,
// for the destination explorer to search.
//
// They come from a Gazetteer, or from an Overpass server, one square of the map
// at a time, and are kept in tables of their own in data.db: see the migration
// that creates explorer_pois.
package pois

import (
	"backend/explore"
	"backend/textmatch"
	"database/sql"
	"encoding/binary"
	"encoding/json"
	"errors"
	"gazetteer/squares"
	"hash/fnv"
	"maps"
	"math"
	"slices"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

const storeKey = "surmai-pois"

// Store is what is going on with the places of an app.
type Store struct {
	app core.App

	// One run at a time, and whether something came up since it began
	running sync.Mutex
	again   atomic.Bool
	// Whether runs start by themselves, which they do not in tests
	started atomic.Bool
	// Whether the trips have to be looked at again
	replan atomic.Bool
	// Whether to ask the source for news without waiting for the day to be over
	recheck atomic.Bool

	// What the runs know of the source
	mutex       sync.Mutex
	pausedUntil time.Time
	failures    int
	lastError   string
	// Why the index could not be read again, while the one there is still used
	indexError string
	index      *squares.Index
}

// BindHooks has the places looked at again when trips or the settings change.
func BindHooks(app core.App) {
	app.OnRecordAfterCreateSuccess("trips").BindFunc(tripChanged)
	app.OnRecordAfterUpdateSuccess("trips").BindFunc(tripChanged)
	app.OnRecordAfterUpdateSuccess("surmai_settings").BindFunc(settingChanged)
}

var opening sync.Mutex

// For returns the store of the app.
func For(app core.App) (*Store, error) {
	opening.Lock()
	defer opening.Unlock()
	if store, ok := app.Store().Get(storeKey).(*Store); ok {
		return store, nil
	}

	// The categories, or how names are compared, changed with an update of
	// Surmai: sort what is there again
	if stored, err := getMeta(app.DB(), "kinds"); err != nil {
		return nil, err
	} else if string(stored) != string(kindsVersion()) {
		if err := sortAgain(app); err != nil {
			return nil, err
		}
	}
	store := &Store{app: app}
	store.replan.Store(true)
	store.recheck.Store(true)
	app.Store().Set(storeKey, store)
	return store, nil
}

func kindsVersion() []byte {
	hash := fnv.New64a()
	_, _ = hash.Write([]byte("names without accents, in all languages; " + strings.Join(explore.Tags(), " ")))
	return binary.BigEndian.AppendUint64(nil, hash.Sum64())
}

func sortAgain(app core.App) error {
	return app.RunInTransaction(func(txApp core.App) error {
		tx := txApp.DB()
		var all []string
		if err := tx.NewQuery("SELECT DISTINCT tags FROM explorer_pois").Column(&all); err != nil {
			return err
		}
		for _, tags := range all {
			_, err := tx.NewQuery("UPDATE explorer_pois SET kinds = {:kinds} WHERE tags = {:tags}").
				Bind(dbx.Params{"kinds": bitsOf(strings.Fields(tags)), "tags": tags}).Execute()
			if err != nil {
				return err
			}
		}

		var named []struct {
			Id                 int64
			Name, NameEn, Fold string
			Details            string
		}
		err := tx.NewQuery("SELECT id, name, nameEn, fold, details FROM explorer_pois").All(&named)
		if err != nil {
			return err
		}
		for _, poi := range named {
			if folded := foldNames(poi.Name, poi.NameEn, detailsOf(poi.Details).Names); folded != poi.Fold {
				_, err := tx.NewQuery("UPDATE explorer_pois SET fold = {:fold} WHERE id = {:id}").
					Bind(dbx.Params{"fold": folded, "id": poi.Id}).Execute()
				if err != nil {
					return err
				}
			}
		}
		return setMeta(tx, "kinds", kindsVersion())
	})
}

// bitsOf gives a bit to each tag the explorer knows.
func bitsOf(tags []string) int64 {
	var bits int64
	for i, known := range explore.Tags() {
		for _, tag := range tags {
			if tag == known {
				bits |= 1 << i
			}
		}
	}
	return bits
}

func getMeta(db dbx.Builder, key string) ([]byte, error) {
	var value []byte
	err := db.NewQuery("SELECT value FROM explorer_meta WHERE key = {:key}").Bind(dbx.Params{"key": key}).Row(&value)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	return value, err
}

func setMeta(db dbx.Builder, key string, value []byte) error {
	_, err := db.NewQuery("INSERT INTO explorer_meta (key, value) VALUES ({:key}, {:value}) ON CONFLICT (key) DO UPDATE SET value = excluded.value").
		Bind(dbx.Params{"key": key, "value": value}).Execute()
	return err
}

// replace stores the content of a square in place of what it had.
func (s *Store) replace(square squares.Square, state, version string, pois []squares.Poi, due, now time.Time) error {
	return s.app.RunInTransaction(func(txApp core.App) error {
		tx := txApp.DB()
		name := square.Name()
		for _, statement := range []string{
			"DELETE FROM explorer_pois_area WHERE id IN (SELECT id FROM explorer_pois WHERE square = {:square})",
			"DELETE FROM explorer_pois WHERE square = {:square}",
		} {
			if _, err := tx.NewQuery(statement).Bind(dbx.Params{"square": name}).Execute(); err != nil {
				return err
			}
		}

		insert := tx.NewQuery(`INSERT INTO explorer_pois
			(square, osm, name, nameEn, fold, lat, lon, tags, kinds, fame, address, website, phone, hours, details) VALUES
			({:square}, {:osm}, {:name}, {:nameEn}, {:fold}, {:lat}, {:lon}, {:tags}, {:kinds}, {:fame}, {:address}, {:website}, {:phone}, {:hours}, {:details})`).Prepare()
		defer insert.Close()
		place := tx.NewQuery("INSERT INTO explorer_pois_area (id, south, north, west, east) VALUES ({:id}, {:lat}, {:lat}, {:lon}, {:lon})").Prepare()
		defer place.Close()
		for _, poi := range pois {
			bits := bitsOf(poi.Tags)
			// The square says where the file belongs; what lies elsewhere is a mistake
			if bits == 0 || poi.Name == "" || !square.Contains(poi.Lat, poi.Lon) {
				continue
			}
			details, err := detailsText(poi)
			if err != nil {
				return err
			}
			result, err := insert.Bind(dbx.Params{
				"square": name, "osm": poi.Id, "name": poi.Name, "nameEn": poi.NameEn,
				"fold": foldNames(poi.Name, poi.NameEn, poi.Names), "lat": poi.Lat, "lon": poi.Lon,
				"tags": strings.Join(poi.Tags, " "), "kinds": bits, "fame": poi.Fame,
				"address": poi.Address, "website": safeWebsite(poi.Website), "phone": poi.Phone, "hours": poi.Hours,
				"details": details,
			}).Execute()
			if err != nil {
				return err
			}
			id, err := result.LastInsertId()
			if err != nil {
				return err
			}
			if _, err := place.Bind(dbx.Params{"id": id, "lat": poi.Lat, "lon": poi.Lon}).Execute(); err != nil {
				return err
			}
		}

		_, err := tx.NewQuery(`UPDATE explorer_squares SET state = {:state}, version = {:version}, due = {:due},
			attempts = 0, fetched = {:now} WHERE name = {:name}`).
			Bind(dbx.Params{"state": state, "version": version, "due": unix(due), "now": now.Unix(), "name": name}).Execute()
		return err
	})
}

func unix(t time.Time) int64 {
	if t.IsZero() {
		return 0
	}
	return t.Unix()
}

// foldNames gives the names in the form they are searched in.
func foldNames(name, nameEn string, others map[string]string) string {
	names := []string{name, nameEn}
	for _, language := range slices.Sorted(maps.Keys(others)) {
		if !slices.Contains(names, others[language]) {
			names = append(names, others[language])
		}
	}
	return textmatch.Fold(strings.Join(names, " "))
}

// detailsText is how the details are kept: as JSON, and nothing if there are none.
func detailsText(poi squares.Poi) (string, error) {
	text, err := json.Marshal(explore.Details{
		Names: poi.Names, Cuisine: poi.Cuisine, Vegetarian: poi.Vegetarian, Vegan: poi.Vegan,
		Wheelchair: poi.Wheelchair, Fee: poi.Fee, Charge: poi.Charge,
	})
	if err != nil || string(text) == "{}" {
		return "", err
	}
	return string(text), nil
}

func detailsOf(text string) explore.Details {
	var details explore.Details
	if text != "" {
		_ = json.Unmarshal([]byte(text), &details)
	}
	return details
}

// Only web links: the tags are written by anyone, and the link is shown to users.
func safeWebsite(website string) string {
	lower := strings.ToLower(website)
	if strings.HasPrefix(lower, "https://") || strings.HasPrefix(lower, "http://") {
		return website
	}
	return ""
}

// A circle on the map. Distances are in degrees, which are only compared, and
// near enough to flat.
type circle struct {
	lat, lon, height, width, squeeze float64
}

const (
	inCircle = `a.south <= {:north} AND a.north >= {:south} AND a.west <= {:east} AND a.east >= {:west}
				  AND ` + distance + ` <= {:far}`
	distance = `((p.lat - {:lat}) * (p.lat - {:lat}) + (p.lon - {:lon}) * (p.lon - {:lon}) * {:squeeze})`
)

func circleAround(lat, lon, km float64) circle {
	const kmPerDegree = 111.195
	squeeze := math.Cos(lat * math.Pi / 180)
	return circle{
		lat: lat, lon: lon, height: km / kmPerDegree, squeeze: squeeze * squeeze,
		width: math.Min(180, km/(kmPerDegree*math.Max(squeeze, 0.01))),
	}
}

// sides gives what inCircle needs: once, or twice for a circle that crosses the
// 180th meridian and so has a part on its other side.
func (c circle) sides() []dbx.Params {
	longitudes := []float64{c.lon}
	if c.lon-c.width < -180 {
		longitudes = append(longitudes, c.lon+360)
	} else if c.lon+c.width > 180 {
		longitudes = append(longitudes, c.lon-360)
	}
	sides := make([]dbx.Params, len(longitudes))
	for i, lon := range longitudes {
		sides[i] = dbx.Params{
			"lat": c.lat, "lon": lon, "squeeze": c.squeeze, "far": c.height * c.height,
			"south": c.lat - c.height, "north": c.lat + c.height, "west": lon - c.width, "east": lon + c.width,
		}
	}
	return sides
}

type row struct {
	Osm, Name, Address, Website, Phone, Hours string
	Details                                   string
	NameEn                                    string `db:"nameEn"`
	Lat, Lon                                  float64
	Kinds                                     int64
	Fame                                      int
}

// find returns the places of a search: the best-known ones first, then the nearest.
func (s *Store) find(search explore.Search) ([]explore.Place, error) {
	around := circleAround(search.Latitude, search.Longitude, float64(search.Radius)/1000)
	tags := explore.Tags()
	places := []explore.Place{}
	seen := map[string]bool{}
	for _, category := range explore.Categories {
		if !contains(search.Categories, category.Key) {
			continue
		}
		wanted := search.Wanted(category)
		params := dbx.Params{"kinds": bitsOf(wanted), "limit": explore.PerCategoryLimit * 2}
		named := ""
		if search.Name != "" {
			named = "AND instr(p.fold, {:name}) > 0"
			params["name"] = textmatch.Fold(search.Name)
		}
		var rows []row
		for _, side := range around.sides() {
			var found []row
			err := s.app.DB().NewQuery(`SELECT p.osm, p.name, p.nameEn, p.address, p.website, p.phone, p.hours, p.details, p.lat, p.lon, p.kinds, p.fame
				FROM explorer_pois_area a JOIN explorer_pois p ON p.id = a.id
				WHERE ` + inCircle + ` AND p.kinds & {:kinds} != 0 ` + named + `
				ORDER BY p.fame DESC, ` + distance + `
				LIMIT {:limit}`).Bind(params).Bind(side).All(&found)
			if err != nil {
				return nil, err
			}
			rows = append(rows, found...)
		}
		sort.SliceStable(rows, func(i, j int) bool { return rows[i].Fame > rows[j].Fame })

		found := 0
		for _, r := range rows {
			// A large park is in every square it touches. The nearest comes first.
			if seen[r.Osm] {
				continue
			}
			kind := ""
			for i, tag := range tags {
				if r.Kinds&(1<<i) != 0 && contains(wanted, tag) {
					_, kind, _ = strings.Cut(tag, "=")
					break
				}
			}
			seen[r.Osm] = true
			places = append(places, explore.Place{
				Id: r.Osm, Name: r.Name, NameEn: r.NameEn, Category: category.Key, Kind: kind,
				Latitude: r.Lat, Longitude: r.Lon, Address: r.Address, Website: r.Website, Phone: r.Phone,
				OpeningHours: r.Hours, Fame: r.Fame, Details: detailsOf(r.Details),
			})
			if found++; found == explore.PerCategoryLimit {
				break
			}
		}
	}
	return places, nil
}

func contains(all []string, one string) bool {
	for _, each := range all {
		if each == one {
			return true
		}
	}
	return false
}
