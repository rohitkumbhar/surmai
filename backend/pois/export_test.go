package pois

import (
	"time"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// FileName is the file with the places.
const FileName = fileName

// DB is the database with the places.
func DB(app core.App) *dbx.DB {
	store, err := For(app)
	if err != nil {
		panic(err)
	}
	return store.db
}

// Close has the file opened again, as after a restart.
func Close(app core.App) {
	if store, ok := app.Store().Get(storeKey).(*Store); ok {
		_ = store.db.Close()
	}
	app.Store().Remove(storeKey)
}

// NoGap leaves out the pause between questions to an Overpass server.
func NoGap() func() {
	before := overpassGap
	overpassGap = 0
	return func() { overpassGap = before }
}

// Later lets a test go on as if the pause after a failure were over.
func (s *Store) Later() {
	s.mutex.Lock()
	defer s.mutex.Unlock()
	s.pausedUntil = time.Time{}
}
