package travellers

import (
	"crypto/sha256"
	"encoding/hex"
	"strings"
	"unicode"

	"backend/passports"
)

// combinePassports adds the passports of another profile to a list. The same
// passport written down twice becomes one, with what either of them left blank
// filled in. Two that disagree on anything are both kept, for a person to sort
// out: a value is never replaced.
func combinePassports(list, others []passports.Passport, profileId string) []passports.Passport {
	combined := append([]passports.Passport{}, list...)
	ids := map[string]bool{}
	for _, passport := range combined {
		ids[passport.Id] = true
	}

	for _, passport := range others {
		if passport == (passports.Passport{Id: passport.Id}) {
			continue
		}
		matched := false
		for i := range combined {
			if samePassport(combined[i], passport) {
				combined[i] = fillPassport(combined[i], passport)
				matched = true
				break
			}
		}
		if matched {
			continue
		}
		if passport.Id == "" || ids[passport.Id] {
			// Copies of one archive carry the same ids. The new id follows from
			// the old ones, so that a preview and the merge agree on it.
			sum := sha256.Sum256([]byte(profileId + "/" + passport.Id + "/" + passport.Number + "/" + passport.ExpiryDate))
			passport.Id = hex.EncodeToString(sum[:])[:15]
		}
		ids[passport.Id] = true
		combined = append(combined, passport)
	}
	return combined
}

// samePassport reports whether two entries describe one passport: nothing they
// both say differs, and they share a number or, when one has no number, a date.
func samePassport(a, b passports.Passport) bool {
	numberA, numberB := plainNumber(a.Number), plainNumber(b.Number)
	agree := func(a, b string) bool { return a == "" || b == "" || strings.EqualFold(a, b) }
	if !agree(numberA, numberB) || !agree(a.IssuingCountry, b.IssuingCountry) || !agree(a.Nationality, b.Nationality) ||
		!agree(a.IssueDate, b.IssueDate) || !agree(a.ExpiryDate, b.ExpiryDate) {
		return false
	}
	if numberA != "" && numberB != "" {
		return true
	}
	return (a.ExpiryDate != "" && a.ExpiryDate == b.ExpiryDate) || (a.IssueDate != "" && a.IssueDate == b.IssueDate)
}

// plainNumber leaves out the spaces and dashes people write in a number.
func plainNumber(number string) string {
	return strings.Map(func(r rune) rune {
		if unicode.IsLetter(r) || unicode.IsDigit(r) {
			return unicode.ToUpper(r)
		}
		return -1
	}, number)
}

func fillPassport(kept, other passports.Passport) passports.Passport {
	fill := func(value *string, from string) {
		if *value == "" {
			*value = from
		}
	}
	fill(&kept.Number, other.Number)
	fill(&kept.IssuingCountry, other.IssuingCountry)
	fill(&kept.Nationality, other.Nationality)
	fill(&kept.IssueDate, other.IssueDate)
	fill(&kept.ExpiryDate, other.ExpiryDate)
	return kept
}

// combineFields adds the other ID numbers of another profile to a list, leaving
// out the ones that are already there. Two different numbers for the same
// programme are both kept.
func combineFields(list, others []map[string]any) []map[string]any {
	text := func(field map[string]any, name string) string {
		value, _ := field[name].(string)
		return strings.TrimSpace(value)
	}
	same := func(a, b map[string]any) bool {
		key := text(a, "key")
		return key == text(b, "key") && strings.EqualFold(text(a, "value"), text(b, "value")) &&
			// only the label tells what an "other" number is for
			(key != "other" || strings.EqualFold(text(a, "label"), text(b, "label")))
	}

	combined := append([]map[string]any{}, list...)
	for _, field := range others {
		known := text(field, "value") == ""
		for _, existing := range combined {
			known = known || same(existing, field)
		}
		if !known {
			combined = append(combined, field)
		}
	}
	return combined
}
