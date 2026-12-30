package datasets

import (
	"context"
	"strings"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/types"
)

// FoundPlace is a city or town in the places list.
type FoundPlace struct {
	Id           string        `db:"id" json:"id"`
	Name         string        `db:"name" json:"name"`
	StateName    string        `db:"stateName" json:"stateName"`
	CountryName  string        `db:"countryName" json:"countryName"`
	Latitude     string        `db:"latitude" json:"latitude"`
	Longitude    string        `db:"longitude" json:"longitude"`
	TimeZone     string        `db:"timezone" json:"timezone"`
	Translations types.JSONRaw `db:"translations" json:"translations"`
	StateCode    string        `db:"stateCode" json:"-"`
	CountryCode  string        `db:"countryCode" json:"-"`
	// Match is 0 when one of its names is just what was searched for
	Match int `db:"match" json:"-"`
}

// FindPlaces looks for cities and towns by any of their names. Those called just
// that come first, then those that start with it, and the best known before the
// others, which is how they were loaded.
func FindPlaces(ctx context.Context, app core.App, typed string, limit, offset int) ([]FoundPlace, error) {
	places := []FoundPlace{}
	typed = strings.TrimSpace(typed)
	text := SearchText(typed)
	if text == "" {
		return places, nil
	}

	pattern := func(text string) string {
		return strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(text)
	}
	text = pattern(text)
	// The names are between bars, except those of places loaded with an older list.
	err := app.DB().NewQuery(`SELECT id, name, stateName, countryName, latitude, longitude, timezone, translations, stateCode, countryCode,
			CASE
				WHEN asciiName LIKE {:whole} ESCAPE '\' OR asciiName LIKE {:text} ESCAPE '\' THEN 0
				WHEN asciiName LIKE {:start} ESCAPE '\' OR asciiName LIKE {:first} ESCAPE '\' THEN 1
				WHEN asciiName LIKE {:word} ESCAPE '\' THEN 2
				ELSE 3 END AS "match"
			FROM places
			WHERE asciiName LIKE {:within} ESCAPE '\' OR name LIKE {:typed} ESCAPE '\'
			ORDER BY "match", rowid
			LIMIT {:limit} OFFSET {:offset}`).
		Bind(dbx.Params{
			"within": "%" + text + "%", "typed": "%" + pattern(typed) + "%",
			"whole": "%|" + text + "|%", "text": text, "start": "%|" + text + "%", "first": text + "%", "word": "% " + text + "%",
			"limit": limit, "offset": offset,
		}).WithContext(ctx).All(&places)
	return places, err
}
