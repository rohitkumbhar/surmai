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

func TestToLegacyWritesOutWhatTheOldVersionHasNoFieldFor(t *testing.T) {
	number, fields := passports.ToLegacy([]passports.Passport{
		{Number: "X1", IssuingCountry: "PT", Nationality: "BR"},
		{Number: "Y2", IssuingCountry: "FR", ExpiryDate: "2031-05-06"},
	}, nil)

	if number != "X1" || len(fields) != 2 {
		t.Fatalf("number = %q, fields = %v", number, fields)
	}
	if fields[0]["value"] != "issued by PT, nationality BR" {
		t.Errorf("first passport's countries = %v", fields[0])
	}
	if fields[1]["label"] != "Passport 2" || fields[1]["value"] != "Y2, issued by FR, expires on 2031-05-06" {
		t.Errorf("second passport = %v", fields[1])
	}
}

func TestAddLegacy(t *testing.T) {
	expiry := func(date string) []map[string]any {
		return []map[string]any{{"key": "passport_expiry_date", "value": date}}
	}
	x := passports.Passport{Id: "x", Number: "X1", IssuingCountry: "PT", ExpiryDate: "2030-01-02"}
	y := passports.Passport{Id: "y", Number: "Y2"}

	for _, test := range []struct {
		name      string
		list      []passports.Passport
		number    string
		fields    []map[string]any
		want      []passports.Passport
		remaining int
	}{
		{"a first passport", nil, "X1", expiry("2030-01-02"), []passports.Passport{{Number: "X1", ExpiryDate: "2030-01-02"}}, 0},
		{"the same number changes nothing", []passports.Passport{x, y}, "x1", nil, []passports.Passport{x, y}, 0},
		{"no number removes nothing", []passports.Passport{x}, "", nil, []passports.Passport{x}, 0},
		{"another number is added", []passports.Passport{x}, "Z3", nil, []passports.Passport{x, {Number: "Z3"}}, 0},
		{"a new date for a known number", []passports.Passport{y, x}, "X1", expiry("2040-01-02"),
			[]passports.Passport{y, {Id: "x", Number: "X1", IssuingCountry: "PT", ExpiryDate: "2040-01-02"}}, 0},
		{"a number for a passport known by its dates", []passports.Passport{{Id: "d", ExpiryDate: "2030-01-02"}}, "X1", nil,
			[]passports.Passport{{Id: "d", Number: "X1", ExpiryDate: "2030-01-02"}}, 0},
		{"dates that could be of either passport stay fields", []passports.Passport{x, y}, "", expiry("2040-01-02"),
			[]passports.Passport{x, y}, 1},
	} {
		t.Run(test.name, func(t *testing.T) {
			got, remaining := passports.AddLegacy(test.list, test.number, test.fields)
			if len(got) != len(test.want) || len(remaining) != test.remaining {
				t.Fatalf("passports = %+v, remaining = %v", got, remaining)
			}
			for i := range got {
				if got[i].Id == "" {
					t.Error("a passport has no id")
				}
				if test.want[i].Id == "" {
					got[i].Id = ""
				}
				if got[i] != test.want[i] {
					t.Errorf("passport %d = %+v, want %+v", i, got[i], test.want[i])
				}
			}
		})
	}
}
