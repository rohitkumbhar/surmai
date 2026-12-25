package textmatch

import (
	"sync"
	"testing"
)

// Bookings saved at the same moment each fold names at the same time
func TestFoldBySeveralCallersAtOnce(t *testing.T) {
	var wait sync.WaitGroup
	for range 16 {
		wait.Go(func() {
			for range 500 {
				if got := Fold("  São   PAULO, Málaga "); got != "sao paulo, malaga" {
					t.Errorf("got %q", got)
					return
				}
			}
		})
	}
	wait.Wait()
}
