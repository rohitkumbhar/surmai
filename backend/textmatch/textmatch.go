// Package textmatch compares text the way people do, without minding case,
// accents or spacing.
package textmatch

import (
	"strings"
	"unicode"

	"golang.org/x/text/runes"
	"golang.org/x/text/transform"
	"golang.org/x/text/unicode/norm"
)

// Fold gives the form of a text to compare: in lower case, without accents
// and with single spaces.
func Fold(s string) string {
	// A chain keeps notes while it works, so callers at the same time cannot share one
	stripAccents := transform.Chain(norm.NFD, runes.Remove(runes.In(unicode.Mn)), norm.NFC)
	s, _, _ = transform.String(stripAccents, s)
	return strings.Join(strings.Fields(strings.ToLower(s)), " ")
}
