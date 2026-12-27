package pois

import "time"

// StoreKey is where the store of an app is, to have it opened again.
const StoreKey = storeKey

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
