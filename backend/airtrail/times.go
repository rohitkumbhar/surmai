package airtrail

import (
	"time"
)

// wallFormat is how Surmai's forms take a local time: the clock at the place,
// without a zone.
const wallFormat = "2006-01-02 15:04:05"

func zone(name string) *time.Location {
	if name == "" {
		return time.UTC
	}
	loc, err := time.LoadLocation(name)
	if err != nil {
		return time.UTC
	}
	return loc
}

// Wall turns an instant AirTrail gives, such as 2026-08-08T10:36:00.000+00:00,
// into the clock at a place, such as 2026-08-08 12:36:00 in Europe/Brussels.
// It is empty when there is no instant.
func Wall(instant *string, zoneName string) string {
	if instant == nil || *instant == "" {
		return ""
	}
	at, err := time.Parse(time.RFC3339Nano, *instant)
	if err != nil {
		return ""
	}
	return at.In(zone(zoneName)).Format(wallFormat)
}

// Instant turns the clock at a place into the instant AirTrail takes. Surmai
// keeps that clock as if it were UTC, so only the fields of wall are read.
func Instant(wall time.Time, zoneName string) string {
	at := time.Date(wall.Year(), wall.Month(), wall.Day(), wall.Hour(), wall.Minute(), wall.Second(), 0, zone(zoneName))
	return at.Format(time.RFC3339)
}
