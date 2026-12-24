package notices

import "time"

// SetRetryAfter shortens the waits between attempts.
func SetRetryAfter(waits ...time.Duration) { retryAfter = waits }
