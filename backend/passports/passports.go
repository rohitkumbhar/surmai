// Package passports holds a traveller's passports: the structured list on a
// traveller profile that replaced its single passportId field and the
// passport dates kept among its additional fields.
package passports

import (
	"fmt"
	"strings"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/tools/security"
)

// Passport is one passport a traveller holds. Dates are calendar dates,
// YYYY-MM-DD; countries are ISO 3166-1 alpha-2 codes such as "PT".
type Passport struct {
	Id             string `json:"id"`
	Number         string `json:"number"`
	IssuingCountry string `json:"issuingCountry,omitempty"`
	Nationality    string `json:"nationality,omitempty"`
	IssueDate      string `json:"issueDate,omitempty"`
	ExpiryDate     string `json:"expiryDate,omitempty"`
}

// The keys of the additional fields that held passport dates before passports
// had their own fields.
const (
	LegacyIssueDateKey  = "passport_issue_date"
	LegacyExpiryDateKey = "passport_expiry_date"
)

// The ways the old free-text date fields were filled in.
var legacyDateLayouts = []string{
	"2006-01-02",
	"2 Jan 2006",
	"02 Jan 2006",
	"2 January 2006",
	"Jan 2, 2006",
	"January 2, 2006",
	"2006/01/02",
	"2.1.2006",
	"02.01.2006",
}

// ParseDate reads a date written in one of the ways people filled in the old
// fields, as YYYY-MM-DD, or reports that it could not.
func ParseDate(value string) (string, bool) {
	value = strings.TrimSpace(value)
	for _, layout := range legacyDateLayouts {
		if parsed, err := time.Parse(layout, value); err == nil {
			return parsed.Format("2006-01-02"), true
		}
	}
	return "", false
}

// NewId gives a passport an id, like the ids of records.
func NewId() string {
	return security.RandomStringWithAlphabet(15, "abcdefghijklmnopqrstuvwxyz0123456789")
}

func fieldValue(field map[string]any) string {
	value, _ := field["value"].(string)
	return strings.TrimSpace(value)
}

// FromLegacy builds the passport described by a profile's old passportId
// and passport date fields, and returns the additional fields left once those
// dates are moved into it. A date that cannot be read stays among the
// additional fields, so nothing that was written down is lost.
func FromLegacy(passportId string, additional []map[string]any) ([]Passport, []map[string]any) {
	passport := Passport{Number: strings.TrimSpace(passportId)}
	var remaining []map[string]any

	for _, field := range additional {
		key, _ := field["key"].(string)
		switch key {
		case LegacyIssueDateKey, LegacyExpiryDateKey:
			date, ok := ParseDate(fieldValue(field))
			if !ok {
				remaining = append(remaining, field)
				continue
			}
			if key == LegacyIssueDateKey {
				passport.IssueDate = date
			} else {
				passport.ExpiryDate = date
			}
		default:
			remaining = append(remaining, field)
		}
	}

	if passport.Number == "" && passport.IssueDate == "" && passport.ExpiryDate == "" {
		return nil, remaining
	}
	passport.Id = NewId()
	return []Passport{passport}, remaining
}

// AddLegacy adds the passport an older web app saved, as FromLegacy reads it, to
// a profile's list. The passport with the same number gets the dates that were
// sent; a number that is not in the list is added to it. Nothing is ever
// removed or replaced by another number, because the app may have had the
// profile open since before the list was changed.
func AddLegacy(list []Passport, passportId string, additional []map[string]any) ([]Passport, []map[string]any) {
	sent, remaining := FromLegacy(passportId, additional)
	if len(sent) == 0 {
		return list, additional
	}
	passport := sent[0]

	target := -1
	for i, existing := range list {
		if passport.Number != "" && strings.EqualFold(existing.Number, passport.Number) {
			target = i
			break
		}
	}
	if target < 0 && len(list) == 1 && (passport.Number == "" || list[0].Number == "") {
		// One of the two has no number, so they are taken as the same passport
		target = 0
	}
	if target < 0 {
		if passport.Number == "" && len(list) > 0 {
			// Dates alone do not say which of several passports they belong to
			return list, additional
		}
		return append(list, passport), remaining
	}

	updated := append([]Passport{}, list...)
	if updated[target].Number == "" {
		updated[target].Number = passport.Number
	}
	if passport.IssueDate != "" {
		updated[target].IssueDate = passport.IssueDate
	}
	if passport.ExpiryDate != "" {
		updated[target].ExpiryDate = passport.ExpiryDate
	}
	return updated, remaining
}

// ToLegacy is FromLegacy the other way round, for rolling the migration back:
// the first passport's number, and its dates as additional fields. What the
// older version has no field for, the countries and any further passports, is
// written out as additional fields too, so that rolling back loses nothing.
func ToLegacy(list []Passport, additional []map[string]any) (string, []map[string]any) {
	if len(list) == 0 {
		return "", additional
	}
	first := list[0]
	fields := append([]map[string]any{}, additional...)
	if first.IssueDate != "" {
		fields = append(fields, map[string]any{"key": LegacyIssueDateKey, "label": "Passport Issue Date", "value": first.IssueDate})
	}
	if first.ExpiryDate != "" {
		fields = append(fields, map[string]any{"key": LegacyExpiryDateKey, "label": "Passport Expiry Date", "value": first.ExpiryDate})
	}
	if countries := describe(Passport{IssuingCountry: first.IssuingCountry, Nationality: first.Nationality}); countries != "" {
		fields = append(fields, map[string]any{"key": "other", "label": "Passport", "value": countries})
	}
	for i, passport := range list[1:] {
		if details := describe(passport); details != "" {
			fields = append(fields, map[string]any{"key": "other", "label": fmt.Sprintf("Passport %d", i+2), "value": details})
		}
	}
	return first.Number, fields
}

// describe writes a passport out on one line.
func describe(passport Passport) string {
	var parts []string
	for _, part := range []struct{ label, value string }{
		{"", passport.Number},
		{"issued by ", passport.IssuingCountry},
		{"nationality ", passport.Nationality},
		{"issued on ", passport.IssueDate},
		{"expires on ", passport.ExpiryDate},
	} {
		if part.value != "" {
			parts = append(parts, part.label+part.value)
		}
	}
	return strings.Join(parts, ", ")
}
