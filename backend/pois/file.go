package pois

import (
	"backend/explore"
	"errors"
	"fmt"
	"hash/fnv"
	"io/fs"
	"os"
	"path/filepath"
	"strings"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// fileName is a database of its own beside data.db. What is in it can be fetched
// again at any time, so it is not worth a place in backups, and nothing that
// replicates data.db has to follow each change of it.
const fileName = "explorer.db"

// files are all that belong to it.
var files = []string{fileName, fileName + "-wal", fileName + "-shm"}

// layout is raised when the tables change, or what is put in them.
const layout = 1

var tables = []string{
	`CREATE TABLE squares (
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
	`CREATE INDEX squares_due ON squares (due, rank) WHERE due > 0`,
	`CREATE TABLE pois (
		id      INTEGER PRIMARY KEY,
		square  TEXT NOT NULL,
		osm     TEXT NOT NULL,
		name    TEXT NOT NULL,
		nameEn  TEXT NOT NULL,
		-- all its names, in the form they are searched in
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
		hours   TEXT NOT NULL,
		-- explore.Details as JSON, since they are only shown
		details TEXT NOT NULL
	)`,
	`CREATE INDEX pois_square ON pois (square)`,
	`CREATE VIRTUAL TABLE pois_area USING rtree(id, south, north, west, east)`,
	`CREATE TABLE meta (key TEXT PRIMARY KEY, value BLOB NOT NULL) WITHOUT ROWID`,
}

// fileVersion says what the file was made for: these tables, and the kinds of
// places this version of Surmai keeps.
func fileVersion() int64 {
	hash := fnv.New32a()
	_, _ = fmt.Fprint(hash, layout, " ", strings.Join(explore.Tags(), " "))
	return int64(hash.Sum32()>>1) | 1
}

// open opens the file in the folder. One that is damaged, or was made by another
// version of Surmai, is not converted but replaced by an empty one: the places
// are fetched again within minutes, also the kinds the other version left out.
func open(folder string) (*dbx.DB, error) {
	path := filepath.Join(folder, fileName)
	if _, err := os.Stat(path); err == nil {
		if db, err := connect(path); err == nil {
			var version int64
			if err := db.NewQuery("PRAGMA user_version").Row(&version); err == nil && version == fileVersion() {
				return db, nil
			}
			_ = db.Close()
		}
	}

	for _, name := range files {
		if err := os.Remove(filepath.Join(folder, name)); err != nil && !errors.Is(err, fs.ErrNotExist) {
			return nil, err
		}
	}
	db, err := connect(path)
	if err != nil {
		return nil, err
	}
	err = db.Transactional(func(tx *dbx.Tx) error {
		for _, statement := range append(tables, fmt.Sprintf("PRAGMA user_version = %d", fileVersion())) {
			if _, err := tx.NewQuery(statement).Execute(); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		_ = db.Close()
		return nil, err
	}
	return db, nil
}

func connect(path string) (*dbx.DB, error) {
	// Transactions take their turn to write as they begin: one that read first
	// could not write any more after another had. auto_vacuum gives the room of
	// deleted places back, and has to be set before anything is written.
	db, err := dbx.Open("sqlite", path+"?_txlock=immediate&_pragma=busy_timeout(10000)&_pragma=auto_vacuum(FULL)"+
		"&_pragma=journal_mode(WAL)&_pragma=journal_size_limit(20000000)&_pragma=synchronous(NORMAL)&_pragma=temp_store(MEMORY)")
	if err != nil {
		return nil, err
	}
	db.DB().SetMaxOpenConns(8)
	return db, nil
}

// bindFile closes the file with the app, and leaves it out of backups. Restoring
// one leaves it as it is.
func bindFile(app core.App) {
	app.OnTerminate().BindFunc(func(e *core.TerminateEvent) error {
		opening.Lock()
		if store, ok := e.App.Store().Get(storeKey).(*Store); ok {
			e.App.Store().Remove(storeKey)
			_ = store.db.Close()
		}
		opening.Unlock()
		return e.Next()
	})
	leaveOut := func(e *core.BackupEvent) error {
		e.Exclude = append(e.Exclude, files...)
		return e.Next()
	}
	app.OnBackupCreate().BindFunc(leaveOut)
	app.OnBackupRestore().BindFunc(leaveOut)
}
