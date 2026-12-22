package email

import (
	bt "backend/types"
	"fmt"
	"net/url"
	"strings"
)

// maxBookings is the most bookings of one kind an email can add. It is more
// than any real email has, and stops one from filling a trip.
const maxBookings = 50

// checkAnswer takes out of the model's answer what no real booking has, since
// an email may have talked the model into it. It changes the answer and says
// what it removed.
func checkAnswer(result *bt.EmailScanResult, input string) []string {
	removed := []string{}

	result.Flights = checkBookings("flights", result.Flights, &removed)
	result.Hotels = checkBookings("hotels", result.Hotels, &removed)
	result.Activities = checkBookings("activities", result.Activities, &removed)
	result.Rentals = checkBookings("rentals", result.Rentals, &removed)
	result.Parkings = checkBookings("parkings", result.Parkings, &removed)
	result.Transportations = checkBookings("transportations", result.Transportations, &removed)

	links := []*string{}
	for _, booking := range result.Flights {
		links = append(links, &booking.Link)
	}
	for _, booking := range result.Hotels {
		links = append(links, &booking.Link)
	}
	for _, booking := range result.Activities {
		links = append(links, &booking.Link)
	}
	for _, booking := range result.Rentals {
		links = append(links, &booking.Link)
	}
	for _, booking := range result.Parkings {
		links = append(links, &booking.Link)
	}
	for _, booking := range result.Transportations {
		links = append(links, &booking.Link)
	}

	lowerInput := strings.ToLower(input)
	for _, link := range links {
		*link = strings.TrimSpace(*link)
		if *link != "" && !linkFromEmail(*link, lowerInput) {
			removed = append(removed, "A link was left out: it is not a web address that is in the email.")
			*link = ""
		}
	}

	return removed
}

// checkBookings drops empty entries, which the importers cannot read, and any
// past the limit.
func checkBookings[T any](name string, bookings []*T, removed *[]string) []*T {
	kept := make([]*T, 0, len(bookings))
	for _, booking := range bookings {
		if booking != nil {
			kept = append(kept, booking)
		}
	}
	if empty := len(bookings) - len(kept); empty > 0 {
		*removed = append(*removed, fmt.Sprintf("%d empty entries were left out of the %s.", empty, name))
	}
	if len(kept) > maxBookings {
		*removed = append(*removed, fmt.Sprintf("Only the first %d of %d %s were kept.", maxBookings, len(kept), name))
		kept = kept[:maxBookings]
	}
	return kept
}

// linkFromEmail reports whether a link is a web address on a site the email
// mentions. The site is compared rather than the whole link, because models
// drop tracking parameters.
func linkFromEmail(link, lowerInput string) bool {
	parsed, err := url.Parse(link)
	if err != nil || (parsed.Scheme != "https" && parsed.Scheme != "http") {
		return false
	}
	host := strings.TrimPrefix(strings.ToLower(parsed.Hostname()), "www.")
	return host != "" && strings.Contains(lowerInput, host)
}
