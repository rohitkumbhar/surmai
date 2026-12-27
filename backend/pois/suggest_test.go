package pois_test

import (
	"backend/explore"
	"backend/pois"
	"gazetteer/squares"
	"strings"
	"testing"
	"time"
)

var (
	hotelLouvre = squares.Poi{Id: "way/30", Name: "Hôtel du Louvre", Lat: 48.863, Lon: 2.336, Tags: []string{"tourism=hotel"}, Address: "1 Place André Malraux, Paris"}
	hotelFlore  = squares.Poi{Id: "way/31", Name: "Flore Suites", Lat: 48.8541, Lon: 2.3326, Tags: []string{"tourism=apartment"}}
	// The same station, once for each line
	gare      = squares.Poi{Id: "node/32", Name: "Gare de Lyon", Lat: 48.8443, Lon: 2.3737, Tags: []string{"railway=station"}, Fame: 4}
	gareAgain = squares.Poi{Id: "node/33", Name: "Gare de Lyon", Lat: 48.8447, Lon: 2.3741, Tags: []string{"railway=station"}}
	// In Lyon
	lyonLouvre = squares.Poi{Id: "way/34", Name: "Louvre Hôtel", Lat: 45.76, Lon: 4.84, Tags: []string{"tourism=hotel"}}
)

func (f fixture) suggest(t *testing.T, when time.Time, question explore.Question) string {
	t.Helper()
	if question.Near == nil {
		question.Near = []explore.Destination{
			{Id: "paris", Latitude: 48.8566, Longitude: 2.3522}, {Id: "lyon", Latitude: 45.764, Longitude: 4.8357},
		}
	}
	result, err := pois.Suggest(f.app, f.user.Id, question, when)
	if err != nil {
		t.Fatal(err)
	}
	found := []string{}
	for _, place := range result.Places {
		found = append(found, place.Id+"@"+place.DestinationId)
	}
	if result.Preparing {
		found = append(found, "and more")
	}
	return strings.Join(found, " ")
}

func suggestions(t *testing.T) fixture {
	g := newGazetteer(t)
	g.publish(t, "one", louvre, smallMuseum, cafe, hotelLouvre, hotelFlore, gare, gareAgain, lyonLouvre)
	f := withGazetteer(t, g)
	f.trip(t, now, "48.8566", "2.3522")
	f.trip(t, now, "45.764", "4.8357")
	f.run(t, now)
	return f
}

func TestSuggestFindsPlacesByName(t *testing.T) {
	f := suggestions(t)
	cases := []struct {
		name     string
		question explore.Question
		want     string
	}{
		{"nothing typed", explore.Question{Text: " h "}, ""},
		{"nothing like it", explore.Question{Text: "atlantis"}, ""},
		{"without accents", explore.Question{Text: "hotel du lou"}, "way/30@paris"},
		{"with accents, in another order", explore.Question{Text: "LOUVRE, hôtel", Chosen: "paris"}, "way/30@paris way/34@lyon"},
		{"what begins with it, then the best known", explore.Question{Text: "louvre"}, "way/34@lyon relation/1@paris way/30@paris"},
		{"the chosen destination first", explore.Question{Text: "louvre", Chosen: "paris"}, "relation/1@paris way/30@paris way/34@lyon"},
		{"nothing but somewhere to stay", explore.Question{Text: "louvre", Chosen: "paris", Stays: true}, "way/30@paris way/34@lyon"},
		{"by the English name", explore.Question{Text: "louvre museum"}, "relation/1@paris"},
		{"a station once", explore.Question{Text: "gare de lyon"}, "node/32@paris"},
		{"without what is hidden", explore.Question{Text: "flore", Hidden: []string{"food_drink"}}, "way/31@paris"},
		{"only near the trip", explore.Question{Text: "louvre", Near: []explore.Destination{{Id: "x", Latitude: 45.764, Longitude: 4.8357}}}, "way/34@x"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			if got := f.suggest(t, now, c.question); got != c.want {
				t.Errorf("found %q, want %q", got, c.want)
			}
		})
	}
}

// The squares around a trip that is over are not fetched ahead of time.
func TestSuggestFetchesWhatIsNotThere(t *testing.T) {
	g := newGazetteer(t)
	g.publish(t, "one", hotelLouvre)
	f := withGazetteer(t, g)
	question := explore.Question{Text: "louvre", Near: []explore.Destination{{Id: "paris", Latitude: 48.8566, Longitude: 2.3522}}}
	if got := f.suggest(t, now, question); got != "and more" {
		t.Errorf("found %q, want it to be on its way", got)
	}
	f.run(t, now)
	if got := f.suggest(t, now, question); got != "way/30@paris" {
		t.Errorf("found %q", got)
	}
}

func TestTheExplorerShowsHotelsWhenAsked(t *testing.T) {
	f := suggestions(t)
	named := paris("attractions", "outdoors", "food_drink")
	named.Name = "hotel"
	if got := ids(f.search(t, now, named)); got != "" {
		t.Errorf("found %q among the things to do", got)
	}
	if got := ids(f.search(t, now, paris("stays"))); got != "way/30 way/31" {
		t.Errorf("found %q, want the places to stay", got)
	}
}
