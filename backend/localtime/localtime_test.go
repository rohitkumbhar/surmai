package localtime

import (
	"testing"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/tools/types"
)

func stored(t *testing.T, value string) time.Time {
	t.Helper()
	parsed, err := time.Parse("2006-01-02T15:04", value)
	if err != nil {
		t.Fatal(err)
	}
	return parsed
}

func TestInstant(t *testing.T) {
	tests := []struct {
		name  string
		local string
		zone  string
		want  string // the instant in UTC
	}{
		{"an ordinary time in New York", "2027-04-10T08:15", "America/New_York", "2027-04-10T12:15:00Z"},
		{"an ordinary time in Paris", "2027-01-10T08:15", "Europe/Paris", "2027-01-10T07:15:00Z"},
		{"just before New York springs forward", "2027-03-14T01:59", "America/New_York", "2027-03-14T06:59:00Z"},
		// 02:30 never happens that night, so it means 03:30 EDT.
		{"inside New York's spring-forward gap", "2027-03-14T02:30", "America/New_York", "2027-03-14T07:30:00Z"},
		{"just after New York springs forward", "2027-03-14T03:00", "America/New_York", "2027-03-14T07:00:00Z"},
		// 01:30 happens twice; the first is still EDT.
		{"inside New York's autumn overlap", "2027-11-07T01:30", "America/New_York", "2027-11-07T05:30:00Z"},
		{"just after New York falls back", "2027-11-07T02:00", "America/New_York", "2027-11-07T07:00:00Z"},
		{"inside London's spring-forward gap", "2027-03-28T01:30", "Europe/London", "2027-03-28T01:30:00Z"},
		{"inside London's autumn overlap", "2027-10-31T01:30", "Europe/London", "2027-10-31T00:30:00Z"},
		// Lord Howe Island moves its clocks by 30 minutes.
		{"inside Lord Howe's spring-forward gap", "2027-10-03T02:15", "Australia/Lord_Howe", "2027-10-02T15:45:00Z"},
		{"inside Lord Howe's autumn overlap", "2027-04-04T01:45", "Australia/Lord_Howe", "2027-04-03T14:45:00Z"},
		{"Kathmandu, at +5:45", "2027-04-10T08:15", "Asia/Kathmandu", "2027-04-10T02:30:00Z"},
		{"Kiritimati, at +14", "2027-04-10T08:15", "Pacific/Kiritimati", "2027-04-09T18:15:00Z"},
		{"Honolulu, at -10", "2027-04-10T23:30", "Pacific/Honolulu", "2027-04-11T09:30:00Z"},
		{"UTC itself", "2027-04-10T08:15", "UTC", "2027-04-10T08:15:00Z"},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got, ok := Instant(stored(t, tt.local), tt.zone)
			if !ok {
				t.Fatalf("Instant(%s, %s) reported an unknown zone", tt.local, tt.zone)
			}
			if got.UTC().Format(time.RFC3339) != tt.want {
				t.Errorf("Instant(%s, %s) = %s, want %s", tt.local, tt.zone, got.UTC().Format(time.RFC3339), tt.want)
			}
			// Outside the gap, the instant shows the same wall time in its zone.
			if tt.name != "inside New York's spring-forward gap" && tt.name != "inside London's spring-forward gap" &&
				tt.name != "inside Lord Howe's spring-forward gap" {
				if wall := got.Format("2006-01-02T15:04"); wall != tt.local {
					t.Errorf("Instant(%s, %s) shows %s on the clock", tt.local, tt.zone, wall)
				}
			}
		})
	}
}

func TestInstantWithoutAZone(t *testing.T) {
	for _, zone := range []string{"", "Not/AZone"} {
		if _, ok := Instant(stored(t, "2027-04-10T08:15"), zone); ok {
			t.Errorf("Instant with zone %q reported a known zone", zone)
		}
	}
}

func TestValid(t *testing.T) {
	for zone, want := range map[string]bool{
		"Europe/Paris": true,
		"UTC":          true,
		"":             false,
		"Local":        false,
		"Not/AZone":    false,
		"europe/paris": false,
	} {
		if got := Valid(zone); got != want {
			t.Errorf("Valid(%q) = %v, want %v", zone, got, want)
		}
	}
}

func TestDuration(t *testing.T) {
	// JFK 18:00 to CDG 07:30 the next morning is 7h30m in the air.
	got, ok := Duration(stored(t, "2027-04-10T18:00"), "America/New_York", stored(t, "2027-04-11T07:30"), "Europe/Paris")
	if !ok || got != 7*time.Hour+30*time.Minute {
		t.Errorf("Duration = %v, %v, want 7h30m", got, ok)
	}

	// An overnight train across New York's autumn change lasts an hour longer
	// than its clock times suggest.
	got, ok = Duration(stored(t, "2027-11-06T23:00"), "America/New_York", stored(t, "2027-11-07T05:00"), "America/New_York")
	if !ok || got != 7*time.Hour {
		t.Errorf("Duration across the autumn change = %v, %v, want 7h", got, ok)
	}

	if _, ok := Duration(stored(t, "2027-04-10T18:00"), "", stored(t, "2027-04-11T07:30"), "Europe/Paris"); ok {
		t.Error("Duration without a departure zone should not guess")
	}
}

func TestStoredForm(t *testing.T) {
	value, err := types.ParseDateTime("2027-04-10 08:15:00.000Z")
	if err != nil {
		t.Fatal(err)
	}
	if got := Format(value); got != "2027-04-10T08:15" {
		t.Errorf("Format = %q", got)
	}
	if got := Day(value); got != "2027-04-10" {
		t.Errorf("Day = %q", got)
	}
	if Format(types.DateTime{}) != "" || Day(types.DateTime{}) != "" {
		t.Error("an unset value should format as empty")
	}

	paris, _ := time.LoadLocation("Europe/Paris")
	wall := time.Date(2027, 4, 10, 8, 15, 0, 0, paris)
	if got := Stored(wall).Format(time.RFC3339); got != "2027-04-10T08:15:00Z" {
		t.Errorf("Stored = %s", got)
	}
}
