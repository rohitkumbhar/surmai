package explore

import (
	"slices"
	"strings"
	"testing"
)

func TestWordsOfAQuestion(t *testing.T) {
	cases := map[string]string{
		"  Hôtel d'Orsay ":        "hotel d orsay",
		"a":                       "",
		" - ":                     "",
		"東京":                      "東京",
		`"); DROP TABLE x`:        "drop table x",
		strings.Repeat("a ", 200): "",
		"a b c d e f g h i j":     "a b c d e f g h",
	}
	for text, want := range cases {
		if got := strings.Join(Question{Text: text}.Words(), " "); got != want {
			t.Errorf("%q = %q, want %q", text, got, want)
		}
	}
}

func TestSuggestionsLeaveOutHiddenCategories(t *testing.T) {
	wanted := Question{Hidden: []string{"food_drink", "stays"}}.Wanted()
	if slices.Contains(wanted, "amenity=cafe") || !slices.Contains(wanted, "tourism=museum") || !slices.Contains(wanted, "tourism=hotel") {
		t.Errorf("wanted = %v", wanted)
	}
	stays, _ := findCategory("stays")
	if only := (Question{Stays: true}).Wanted(); !slices.Equal(only, stays.Tags()) {
		t.Errorf("wanted = %v, want only places to stay", only)
	}
	if only := (Question{Stations: true}).Wanted(); !slices.Equal(only, Stations) {
		t.Errorf("wanted = %v, want only stations", only)
	}
}
