package flightwatch

import "time"

// SetBetween shortens the wait between two lookups.
func SetBetween(wait time.Duration) { between = wait }
