package migrations

import (
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	m "ganigeorgiev.com/pocketbase/pocketbase/migrations"
)

// Bookings store local wall-clock times. These fields hold the IANA time zone
// each of those times is in, empty when unknown, and how each zone was found,
// so the app can ask people to confirm guesses and never overwrites a zone
// someone picked. No time value changes; see docs/time-zones.md.
//
// A journey has a zone at each end, and so does a car rental, which can be
// returned somewhere else. A stay or an activity has one.
var bookingTimezoneFields = map[string][]string{
	"transportations": {"departureTimezone", "arrivalTimezone"},
	"lodgings":        {"timezone"},
	"activities":      {"timezone"},
}

func init() {
	m.Register(func(app core.App) error {
		for name, zones := range bookingTimezoneFields {
			collection, err := app.FindCollectionByNameOrId(name)
			if err != nil {
				return err
			}
			for _, zone := range zones {
				if collection.Fields.GetByName(zone) == nil {
					collection.Fields.Add(&core.TextField{Name: zone, Max: 64})
				}
			}
			if collection.Fields.GetByName("timezoneSource") == nil {
				collection.Fields.Add(&core.JSONField{Name: "timezoneSource", MaxSize: 1024})
			}
			if err := app.Save(collection); err != nil {
				return err
			}
		}
		return nil
	}, func(app core.App) error {
		for name, zones := range bookingTimezoneFields {
			collection, err := app.FindCollectionByNameOrId(name)
			if err != nil {
				continue
			}
			for _, zone := range zones {
				collection.Fields.RemoveByName(zone)
			}
			collection.Fields.RemoveByName("timezoneSource")
			if err := app.Save(collection); err != nil {
				return err
			}
		}
		return nil
	})
}
