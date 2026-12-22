package travellers

import (
	"reflect"
	"testing"

	"backend/passports"
)

func TestCombinePassports(t *testing.T) {
	kept := passports.Passport{Id: "a", Number: "X123", IssuingCountry: "PT", ExpiryDate: "2030-01-02"}

	for _, test := range []struct {
		name  string
		list  []passports.Passport
		other passports.Passport
		want  []passports.Passport
	}{
		{"the same number written differently fills the blanks", []passports.Passport{kept},
			passports.Passport{Id: "b", Number: "x-1 23", Nationality: "PT"},
			[]passports.Passport{{Id: "a", Number: "X123", IssuingCountry: "PT", Nationality: "PT", ExpiryDate: "2030-01-02"}}},
		{"another number is another passport", []passports.Passport{kept},
			passports.Passport{Id: "b", Number: "Y999"},
			[]passports.Passport{kept, {Id: "b", Number: "Y999"}}},
		{"the same number from another country is another passport", []passports.Passport{kept},
			passports.Passport{Id: "b", Number: "X123", IssuingCountry: "BR"},
			[]passports.Passport{kept, {Id: "b", Number: "X123", IssuingCountry: "BR"}}},
		{"a disagreement keeps both", []passports.Passport{kept},
			passports.Passport{Id: "b", Number: "X123", ExpiryDate: "2031-01-02"},
			[]passports.Passport{kept, {Id: "b", Number: "X123", ExpiryDate: "2031-01-02"}}},
		{"without a number a shared date tells", []passports.Passport{kept},
			passports.Passport{Id: "b", ExpiryDate: "2030-01-02", IssueDate: "2020-01-02"},
			[]passports.Passport{{Id: "a", Number: "X123", IssuingCountry: "PT", IssueDate: "2020-01-02", ExpiryDate: "2030-01-02"}}},
		{"without a number or a shared date it is kept", []passports.Passport{kept},
			passports.Passport{Id: "b", IssuingCountry: "PT"},
			[]passports.Passport{kept, {Id: "b", IssuingCountry: "PT"}}},
		{"an empty entry is left out", []passports.Passport{kept}, passports.Passport{Id: "b"}, []passports.Passport{kept}},
	} {
		t.Run(test.name, func(t *testing.T) {
			if got := combinePassports(test.list, []passports.Passport{test.other}, "other"); !reflect.DeepEqual(got, test.want) {
				t.Errorf("got  %+v\nwant %+v", got, test.want)
			}
		})
	}
}

// Two imports of one archive hold passports with the same ids.
func TestCombinedPassportsKeepUniqueIds(t *testing.T) {
	list := []passports.Passport{{Id: "a", Number: "X123"}}
	others := []passports.Passport{{Id: "a", Number: "Y999"}}

	first, second := combinePassports(list, others, "p"), combinePassports(list, others, "p")
	if len(first) != 2 || first[1].Id == "a" || first[1].Id == "" {
		t.Fatalf("got %+v, want the second passport with an id of its own", first)
	}
	if !reflect.DeepEqual(first, second) {
		t.Errorf("combining twice differs: %+v and %+v", first, second)
	}
}

func TestCombineFields(t *testing.T) {
	field := func(key, label, value string) map[string]any {
		return map[string]any{"key": key, "label": label, "value": value}
	}
	got := combineFields(
		[]map[string]any{field("ktn", "KTN", "1"), field("other", "Library", "7")},
		[]map[string]any{field("ktn", "Known traveler", " 1 "), field("ktn", "KTN", "2"), field("other", "Gym", "7"), field("nexus", "NEXUS", "")},
	)
	want := []map[string]any{field("ktn", "KTN", "1"), field("other", "Library", "7"), field("ktn", "KTN", "2"), field("other", "Gym", "7")}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("got  %v\nwant %v", got, want)
	}
}

func TestRedirectShares(t *testing.T) {
	shares := []map[string]any{
		{"travellerId": "a", "amount": 0.1, "note": "kept"},
		{"travellerId": "c", "amount": 5.0},
		{"travellerId": "b", "amount": 0.2},
	}
	got, changed := redirectShares(shares, map[string]string{"b": "a"})
	want := []map[string]any{{"travellerId": "a", "amount": 0.3, "note": "kept"}, {"travellerId": "c", "amount": 5.0}}
	if !changed || !reflect.DeepEqual(got, want) {
		t.Errorf("got %v (changed %v), want %v", got, changed, want)
	}
	if shares[0]["amount"] != 0.1 {
		t.Error("the shares that were passed in were changed")
	}
	if _, changed := redirectShares(shares, map[string]string{"z": "a"}); changed {
		t.Error("shares without the profile are reported as changed")
	}
}
