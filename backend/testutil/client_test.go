package testutil

import (
	"testing"
	"time"
)

func TestMain(m *testing.M) { Main(m) }

// Building a client triggers OnServe, which in PocketBase also starts the
// cron. Its ticker goroutine reads the ticker without the lock that Stop takes
// in Cleanup, so a test that ran past a minute boundary raced (and could
// panic) while shutting down. A test app must never start it.
func TestClientDoesNotStartTheCron(t *testing.T) {
	app := NewApp(t)
	// With a one millisecond interval a started cron would tick at once,
	// instead of at the next minute boundary.
	app.Cron().SetInterval(time.Millisecond)

	NewClient(t, app)
	time.Sleep(50 * time.Millisecond)

	if app.Cron().HasStarted() {
		t.Fatal("the cron started; it races with Cleanup when the test app shuts down")
	}
}
