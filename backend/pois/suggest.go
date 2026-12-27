package pois

import (
	"backend/explore"
	"backend/settings"
	"cmp"
	"errors"
	"math"
	"slices"
	"strconv"
	"strings"
	"time"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

const (
	// Around the destinations of current and upcoming trips more is there
	// already. This is for the others, such as trips that are over.
	kmToSuggest = 10

	// The same thing is often on the map more than once, such as a station with
	// a point for each line, this many degrees apart at most: about 300 meters.
	sameSpot = 0.003
)

// Suggestions are the places whose names fit what somebody typed.
type Suggestions struct {
	Places []explore.Suggestion `json:"places"`
	// Preparing means that places are still being fetched, so there may be more
	// in a moment.
	Preparing bool `json:"preparing,omitempty"`
}

type match struct {
	row
	Place int
	Far   float64

	destination string
	kind        string
}

// Suggest finds places by name around the destinations of a trip.
func Suggest(app core.App, userId string, question explore.Question, now time.Time) (*Suggestions, error) {
	result := &Suggestions{Places: []explore.Suggestion{}}
	words := question.Words()
	if len(words) == 0 {
		return result, nil
	}
	store, err := For(app)
	if err != nil {
		return nil, err
	}
	config := settings.FetchPlacesExplorer(app)
	from := store.known(config)

	nearest := map[string]match{}
	for _, destination := range question.Near {
		preparing, _, err := store.wantAround(from, userId, destination.Latitude, destination.Longitude, kmToSuggest, now)
		// Whoever looked around too much still gets what is there
		if err != nil && !errors.Is(err, ErrTooMany) {
			return nil, err
		}
		result.Preparing = result.Preparing || preparing

		matches, err := store.named(question, words, destination, float64(config.RadiusKm))
		if err != nil {
			return nil, err
		}
		for _, found := range matches {
			if before, there := nearest[found.Osm]; !there || found.Far < before.Far {
				nearest[found.Osm] = found
			}
		}
	}

	all := make([]match, 0, len(nearest))
	for _, found := range nearest {
		all = append(all, found)
	}
	first := func(yes bool) int {
		if yes {
			return 0
		}
		return 1
	}
	slices.SortFunc(all, func(a, b match) int {
		return cmp.Or(
			cmp.Compare(first(a.destination == question.Chosen), first(b.destination == question.Chosen)),
			cmp.Compare(first(question.Stays && isStay(a.kind)), first(question.Stays && isStay(b.kind))),
			cmp.Compare(a.Place, b.Place),
			cmp.Compare(b.Fame, a.Fame),
			cmp.Compare(a.Far, b.Far),
			cmp.Compare(a.Osm, b.Osm),
		)
	})
	for _, found := range all {
		if slices.ContainsFunc(result.Places, func(other explore.Suggestion) bool {
			return other.Name == found.Name &&
				math.Abs(other.Latitude-found.Lat) < sameSpot && math.Abs(other.Longitude-found.Lon) < sameSpot
		}) {
			continue
		}
		result.Places = append(result.Places, explore.Suggestion{
			Id: found.Osm, Name: found.Name, NameEn: found.NameEn, Kind: found.kind,
			Latitude: found.Lat, Longitude: found.Lon, Address: found.Address, DestinationId: found.destination,
		})
		if len(result.Places) == explore.MaxSuggestions {
			break
		}
	}
	return result, nil
}

func isStay(kind string) bool {
	return slices.Contains(explore.Stays, "tourism="+kind)
}

// named finds the places around a destination whose names have all the words in
// them, in the order in which Suggest puts them.
func (s *Store) named(question explore.Question, words []string, destination explore.Destination, km float64) ([]match, error) {
	wanted := question.Wanted()
	stays := int64(0)
	if question.Stays {
		stays = bitsOf(explore.Stays)
	}
	params := dbx.Params{
		"kinds": bitsOf(wanted), "stays": stays, "first": words[0],
		// More than are shown, since some may be the same thing
		"limit": explore.MaxSuggestions * 4,
	}
	var having strings.Builder
	for i, word := range words {
		key := "word" + strconv.Itoa(i)
		params[key] = word
		having.WriteString(" AND instr(p.fold, {:" + key + "}) > 0")
	}

	var all []match
	for _, side := range circleAround(destination.Latitude, destination.Longitude, km).sides() {
		var found []match
		// Names that begin with it, then those in which a word does, then the others
		err := s.app.DB().NewQuery(`SELECT p.osm, p.name, p.nameEn, p.address, p.lat, p.lon, p.kinds, p.fame, ` + distance + ` AS far,
			CASE WHEN instr(p.fold, {:first}) = 1 THEN 0 WHEN instr(p.fold, ' ' || {:first}) > 0 THEN 1 ELSE 2 END AS place
			FROM explorer_pois_area a JOIN explorer_pois p ON p.id = a.id
			WHERE ` + inCircle + ` AND p.kinds & {:kinds} != 0` + having.String() + `
			ORDER BY p.kinds & {:stays} != 0 DESC, place, p.fame DESC, far
			LIMIT {:limit}`).Bind(params).Bind(side).All(&found)
		if err != nil {
			return nil, err
		}
		all = append(all, found...)
	}
	for i := range all {
		all[i].destination = destination.Id
		for _, tag := range wanted {
			if all[i].Kinds&bitsOf([]string{tag}) != 0 {
				_, all[i].kind, _ = strings.Cut(tag, "=")
				break
			}
		}
	}
	return all, nil
}
