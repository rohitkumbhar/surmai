package migrations

import (
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	m "ganigeorgiev.com/pocketbase/pocketbase/migrations"
)

// The points of interest around the destinations of trips, for the destination
// explorer. They are plain tables and not collections: there can be hundreds of
// thousands, written a square of the map at a time, and they are searched by
// position with an R-tree, which collections do not have. See backend/pois.
//
// Tables that exist are left as they are: this migration had another number
// before it was released, so a test database may have run it already.
func init() {
	statements := []string{
		`CREATE TABLE IF NOT EXISTS explorer_squares (
			name     TEXT PRIMARY KEY,
			-- what the source called this content, and '' until there is any
			version  TEXT NOT NULL DEFAULT '',
			-- waiting for its first content, ready, or uncovered by the source
			state    TEXT NOT NULL DEFAULT 'waiting',
			-- when to fetch it, in unix seconds, and 0 when there is nothing to fetch
			due      INTEGER NOT NULL DEFAULT 0,
			-- which goes first: those a user is waiting for, then the nearest to a destination
			rank     INTEGER NOT NULL DEFAULT 0,
			attempts INTEGER NOT NULL DEFAULT 0,
			fetched  INTEGER NOT NULL DEFAULT 0,
			used     INTEGER NOT NULL DEFAULT 0
		) WITHOUT ROWID`,
		`CREATE INDEX IF NOT EXISTS explorer_squares_due ON explorer_squares (due, rank) WHERE due > 0`,
		`CREATE TABLE IF NOT EXISTS explorer_pois (
			id      INTEGER PRIMARY KEY,
			square  TEXT NOT NULL,
			osm     TEXT NOT NULL,
			name    TEXT NOT NULL,
			nameEn  TEXT NOT NULL,
			-- the names in lower case, to search in
			fold    TEXT NOT NULL,
			lat     REAL NOT NULL,
			lon     REAL NOT NULL,
			tags    TEXT NOT NULL,
			-- a bit for each tag the explorer knows, in the order of explore.Tags
			kinds   INTEGER NOT NULL,
			-- how well-known it is
			fame    INTEGER NOT NULL,
			address TEXT NOT NULL,
			website TEXT NOT NULL,
			phone   TEXT NOT NULL,
			hours   TEXT NOT NULL
		)`,
		`CREATE INDEX IF NOT EXISTS explorer_pois_square ON explorer_pois (square)`,
		`CREATE VIRTUAL TABLE IF NOT EXISTS explorer_pois_area USING rtree(id, south, north, west, east)`,
		`CREATE TABLE IF NOT EXISTS explorer_meta (key TEXT PRIMARY KEY, value BLOB NOT NULL) WITHOUT ROWID`,
	}
	m.Register(func(app core.App) error {
		for _, statement := range statements {
			if _, err := app.DB().NewQuery(statement).Execute(); err != nil {
				return err
			}
		}
		return nil
	}, func(app core.App) error {
		for _, table := range []string{"explorer_pois_area", "explorer_pois", "explorer_squares", "explorer_meta"} {
			if _, err := app.DB().NewQuery("DROP TABLE IF EXISTS " + table).Execute(); err != nil {
				return err
			}
		}
		return nil
	})
}
