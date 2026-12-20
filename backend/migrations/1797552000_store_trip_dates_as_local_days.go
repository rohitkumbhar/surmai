package migrations

import (
	"backend/tripdates"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	m "ganigeorgiev.com/pocketbase/pocketbase/migrations"
)

// Trip start and end dates used to be the browser's local midnight and end of
// day saved as instants, unlike every other date in Surmai, which is the local
// wall-clock time written as UTC. This stores them the same way as the rest:
// the first day at midnight UTC and the last day at 23:59:59 UTC. See
// backend/tripdates for how the picked days are recovered.
//
// There is no way back: the zone each trip was created in was never stored,
// so the down migration leaves the dates in the new form.
func init() {
	m.Register(func(app core.App) error {
		changed, err := tripdates.MigrateLegacy(app)
		if err != nil {
			return err
		}
		if changed > 0 {
			app.Logger().Info("Stored trip dates as local days", "trips", changed)
		}
		return nil
	}, func(app core.App) error {
		return nil
	})
}
