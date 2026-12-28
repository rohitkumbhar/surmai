package migrations

import (
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	m "ganigeorgiev.com/pocketbase/pocketbase/migrations"
)

// Keeping the places of the destination explorer in data.db, as 1798700000 began,
// was a mistake. They are copies that can be fetched again, but each change of
// them went to the backups. And Litestream, which writes to data.db as well, could
// come between: sorting the places again after an update then failed with
// "database is locked (517)", and no places were fetched until the next restart.
//
// They have a file of their own now, and are fetched again: see backend/pois.
// Reverting this makes the tables as they were, but empty, for a version of Surmai
// from before. That one fetches the places again, too.
func init() {
	tables := []string{
		`CREATE TABLE explorer_squares (
			name     TEXT PRIMARY KEY,
			version  TEXT NOT NULL DEFAULT '',
			state    TEXT NOT NULL DEFAULT 'waiting',
			due      INTEGER NOT NULL DEFAULT 0,
			rank     INTEGER NOT NULL DEFAULT 0,
			attempts INTEGER NOT NULL DEFAULT 0,
			fetched  INTEGER NOT NULL DEFAULT 0,
			used     INTEGER NOT NULL DEFAULT 0
		) WITHOUT ROWID`,
		`CREATE INDEX explorer_squares_due ON explorer_squares (due, rank) WHERE due > 0`,
		`CREATE TABLE explorer_pois (
			id      INTEGER PRIMARY KEY,
			square  TEXT NOT NULL,
			osm     TEXT NOT NULL,
			name    TEXT NOT NULL,
			nameEn  TEXT NOT NULL,
			fold    TEXT NOT NULL,
			lat     REAL NOT NULL,
			lon     REAL NOT NULL,
			tags    TEXT NOT NULL,
			kinds   INTEGER NOT NULL,
			fame    INTEGER NOT NULL,
			address TEXT NOT NULL,
			website TEXT NOT NULL,
			phone   TEXT NOT NULL,
			hours   TEXT NOT NULL,
			details TEXT NOT NULL DEFAULT ''
		)`,
		`CREATE INDEX explorer_pois_square ON explorer_pois (square)`,
		`CREATE VIRTUAL TABLE explorer_pois_area USING rtree(id, south, north, west, east)`,
		`CREATE TABLE explorer_meta (key TEXT PRIMARY KEY, value BLOB NOT NULL) WITHOUT ROWID`,
	}
	m.Register(func(app core.App) error {
		for _, table := range []string{"explorer_pois_area", "explorer_pois", "explorer_squares", "explorer_meta"} {
			if _, err := app.DB().NewQuery("DROP TABLE IF EXISTS " + table).Execute(); err != nil {
				return err
			}
		}
		return nil
	}, func(app core.App) error {
		for _, table := range tables {
			if _, err := app.DB().NewQuery(table).Execute(); err != nil {
				return err
			}
		}
		return nil
	})
}
