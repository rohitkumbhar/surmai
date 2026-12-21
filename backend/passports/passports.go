// Package passports holds a traveller's passports: the structured list on a
// traveller profile that replaced its single passportId field and the
// passport dates kept among its additional fields.
package passports

import (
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

// ToLegacy is FromLegacy the other way round, for rolling the migration back:
// the first passport's number, and its dates as additional fields.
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
	return first.Number, fields
}
