package explore

import (
	"backend/textmatch"
	"slices"
	"strings"
	"unicode"
)

const (
	// MaxSuggestions is how many places are suggested. People type on rather
	// than read a longer list.
	MaxSuggestions = 8

	maxWords = 8
)

// Question is what somebody has typed of the name of a place so far.
type Question struct {
	Text string
	// Near are the destinations to look around.
	Near []Destination
	// Chosen is the destination whose places go first, if there is one yet.
	Chosen string
	// Stays leaves out everything but places to sleep.
	Stays bool
	// Stations leaves out everything but stations and ferry terminals.
	Stations bool
	// Hidden are the categories people of this server do not get.
	Hidden []string
}

// Destination is one of a trip, and where it is.
type Destination struct {
	Id                  string
	Latitude, Longitude float64
}

// Words are what the name of a place has to contain. There are none until
// enough is typed to look for.
func (q Question) Words() []string {
	words := strings.FieldsFunc(textmatch.Fold(q.Text), func(r rune) bool {
		return !unicode.IsLetter(r) && !unicode.IsNumber(r)
	})
	if len([]rune(strings.Join(words, ""))) < 2 || len([]rune(q.Text)) > 4*MaxNameLength {
		return nil
	}
	return words[:min(len(words), maxWords)]
}

// Wanted are the tags of the places to suggest, the most telling first.
func (q Question) Wanted() []string {
	// Hiding them from the explorer does not take away this help
	stays, _ := findCategory(StaysCategory)
	if q.Stays {
		return stays.Tags()
	}
	if q.Stations {
		return slices.Clone(Stations)
	}
	wanted := append(stays.Tags(), Stations...)
	for _, category := range Categories {
		if category.Key != StaysCategory && !slices.Contains(q.Hidden, category.Key) {
			wanted = append(wanted, category.Tags()...)
		}
	}
	return wanted
}

// A Suggestion is a place whose name fits what was typed.
type Suggestion struct {
	Id     string `json:"id"`
	Name   string `json:"name"`
	NameEn string `json:"nameEn,omitempty"`
	// Kind is the value of the tag that says what it is, such as "hotel".
	Kind      string  `json:"kind"`
	Latitude  float64 `json:"latitude"`
	Longitude float64 `json:"longitude"`
	Address   string  `json:"address,omitempty"`
	// DestinationId is the nearest destination of the trip.
	DestinationId string `json:"destinationId"`
}
