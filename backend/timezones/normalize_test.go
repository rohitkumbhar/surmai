package timezones

import (
	"sync"
	"testing"
)

// Bookings saved at the same moment each normalize names at the same time
func TestNamesAreNormalizedForSeveralBookingsAtOnce(t *testing.T) {
	var wait sync.WaitGroup
	for range 16 {
		wait.Go(func() {
			for range 500 {
				if got := normalize("  São   PAULO, Málaga "); got != "sao paulo, malaga" {
					t.Errorf("got %q", got)
					return
				}
			}
		})
	}
	wait.Wait()
}
