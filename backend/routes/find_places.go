package routes

import (
	"backend/datasets"
	"net/http"
	"strconv"
	"strings"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/types"
)

const placesPerPage = 20

type foundPlace struct {
	Id           string        `db:"id" json:"id"`
	Name         string        `db:"name" json:"name"`
	StateName    string        `db:"stateName" json:"stateName"`
	CountryName  string        `db:"countryName" json:"countryName"`
	Latitude     string        `db:"latitude" json:"latitude"`
	Longitude    string        `db:"longitude" json:"longitude"`
	TimeZone     string        `db:"timezone" json:"timezone"`
	Translations types.JSONRaw `db:"translations" json:"translations"`
}

// FindPlaces looks for cities and towns by any of their names. Those called just
// that come first, then those that start with it, and the best known before the
// others, which is how they were loaded.
func FindPlaces(e *core.RequestEvent) error {
	query := e.Request.URL.Query()
	typed := strings.TrimSpace(query.Get("query"))
	text := datasets.SearchText(typed)
	page, _ := strconv.Atoi(query.Get("page"))
	page = min(max(page, 1), 1000)

	places := []foundPlace{}
	if text != "" {
		pattern := func(text string) string {
			return strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(text)
		}
		text = pattern(text)
		// One more than shown tells whether there is another page. The names are
		// between bars, except those of places loaded with an older list.
		err := e.App.DB().NewQuery(`SELECT id, name, stateName, countryName, latitude, longitude, timezone, translations FROM places
			WHERE asciiName LIKE {:within} ESCAPE '\' OR name LIKE {:typed} ESCAPE '\'
			ORDER BY CASE
				WHEN asciiName LIKE {:whole} ESCAPE '\' OR asciiName LIKE {:text} ESCAPE '\' THEN 0
				WHEN asciiName LIKE {:start} ESCAPE '\' OR asciiName LIKE {:first} ESCAPE '\' THEN 1
				WHEN asciiName LIKE {:word} ESCAPE '\' THEN 2
				ELSE 3 END, rowid
			LIMIT {:limit} OFFSET {:offset}`).
			Bind(dbx.Params{
				"within": "%" + text + "%", "typed": "%" + pattern(typed) + "%",
				"whole": "%|" + text + "|%", "text": text, "start": "%|" + text + "%", "first": text + "%", "word": "% " + text + "%",
				"limit": placesPerPage + 1, "offset": (page - 1) * placesPerPage,
			}).WithContext(e.Request.Context()).All(&places)
		if err != nil {
			return e.InternalServerError("the places could not be searched", err)
		}
	}
	more := len(places) > placesPerPage
	return e.JSON(http.StatusOK, map[string]any{"items": places[:min(len(places), placesPerPage)], "more": more})
}
