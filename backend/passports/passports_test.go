package passports_test

import (
	"backend/passports"
	"testing"
)

func TestParseDateReadsTheWaysPeopleWroteThem(t *testing.T) {
	for input, want := range map[string]string{
		"2034-12-12":   "2034-12-12",
		"12 Dec 2034":  "2034-12-12",
		" 2 Jan 2030 ": "2030-01-02",
		"Dec 12, 2034": "2034-12-12",
		"2034/12/12":   "2034-12-12",
	} {
		if got, ok := passports.ParseDate(input); !ok || got != want {
			t.Errorf("ParseDate(%q) = %q, %v; want %q", input, got, ok, want)
		}
	}
	if _, ok := passports.ParseDate("next spring"); ok {
		t.Error("read a date out of words")
	}
}

func TestFromLegacyMovesTheNumberAndDates(t *testing.T) {
	list, remaining := passports.FromLegacy(" A6534IIRUGERIO ", []map[string]any{
		{"key": "passport_issue_date", "label": "Passport Issue Date", "value": "13 Dec 2024"},
		{"key": "passport_expiry_date", "label": "Passport Expiry Date", "value": "12 Dec 2034"},
		{"key": "known_traveller_number", "label": "KTN", "value": "73847858342"},
	})

	if len(list) != 1 {
		t.Fatalf("got %d passports, want 1", len(list))
	}
	got := list[0]
	if got.Number != "A6534IIRUGERIO" || got.IssueDate != "2024-12-13" || got.ExpiryDate != "2034-12-12" || got.Id == "" {
		t.Errorf("passport = %+v", got)
	}
	if len(remaining) != 1 || remaining[0]["key"] != "known_traveller_number" {
		t.Errorf("remaining fields = %v, want only the KTN", remaining)
	}
}

func TestFromLegacyKeepsADateItCannotRead(t *testing.T) {
	list, remaining := passports.FromLegacy("X1", []map[string]any{
		{"key": "passport_expiry_date", "label": "Passport Expiry Date", "value": "sometime in 2030"},
	})
	if len(list) != 1 || list[0].ExpiryDate != "" {
		t.Errorf("passports = %+v", list)
	}
	if len(remaining) != 1 || remaining[0]["value"] != "sometime in 2030" {
		t.Errorf("the unreadable date was lost: %v", remaining)
	}
}

func TestFromLegacyWithNothingToMove(t *testing.T) {
	list, remaining := passports.FromLegacy("", []map[string]any{{"key": "nexus", "value": "N1"}})
	if list != nil || len(remaining) != 1 {
		t.Errorf("passports = %v, remaining = %v", list, remaining)
	}
}

func TestToLegacyUndoesFromLegacy(t *testing.T) {
	list, remaining := passports.FromLegacy("X1", []map[string]any{
		{"key": "passport_expiry_date", "value": "2030-01-02"},
		{"key": "nexus", "value": "N1"},
	})
	number, fields := passports.ToLegacy(list, remaining)
	if number != "X1" || len(fields) != 2 || fields[1]["value"] != "2030-01-02" {
		t.Errorf("number = %q, fields = %v", number, fields)
	}
}
