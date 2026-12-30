package routes

import (
	"backend/cruises"
	"backend/localtime"
	"backend/tripdates"
	"backend/trips"
	bt "backend/types"
	"encoding/base64"
	"fmt"
	"net/http"
	"strings"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/types"
	ics "github.com/arran4/golang-ical"
	"github.com/samber/lo"
)

func GenerateIcsData(e *core.RequestEvent) error {
	// Get the trip record
	tripRecord := e.Get("trip").(*core.Record)

	// Convert the trip record to Trip type
	trip := bt.Trip{
		Id:           tripRecord.Id,
		Name:         tripRecord.GetString("name"),
		Description:  tripRecord.GetString("description"),
		StartDate:    tripRecord.GetDateTime("startDate"),
		EndDate:      tripRecord.GetDateTime("endDate"),
		Destinations: trips.Destinations(e.App, tripRecord),
	}
	if first, last, ok := tripdates.Days(tripRecord, nil); ok {
		trip.StartDay, _ = types.ParseDateTime(first)
		trip.EndDay, _ = types.ParseDateTime(last)
	}

	// Get transportations, lodgings, and activities
	transportations := trips.Transportations(e.App, tripRecord)
	lodgings := trips.Lodgings(e.App, tripRecord)
	activities := trips.Activities(e.App, tripRecord)

	allTimezonesAvailable := true

	// Create calendar
	cal := ics.NewCalendar()
	cal.SetMethod(ics.MethodPublish)

	// Add a trip as a full-day event, not busy
	addFullDatTripEvent(e, cal, &trip)

	// Add transportation events
	for _, transportation := range transportations {
		timezoneOk := addTransportationEvent(cal, transportation, &trip, e)
		allTimezonesAvailable = allTimezonesAvailable && timezoneOk
	}

	// Add lodging events
	for _, lodging := range lodgings {
		timezoneOk := createLodgingEvent(cal, lodging, &trip, e)
		allTimezonesAvailable = allTimezonesAvailable && timezoneOk

	}

	// Add activity events (1 hr with end date)
	for _, activity := range activities {
		timezoneOk := createActivityEvent(cal, activity, &trip, e)
		allTimezonesAvailable = allTimezonesAvailable && timezoneOk

	}

	base64Str := base64.StdEncoding.EncodeToString([]byte(cal.Serialize()))
	return e.JSON(http.StatusOK, map[string]interface{}{
		"data":                  base64Str,
		"allTimezonesAvailable": allTimezonesAvailable,
	})
}

func createActivityEvent(cal *ics.Calendar, activity *bt.Activity, trip *bt.Trip, e *core.RequestEvent) bool {

	timezoneAvailable := true

	activityEvent := cal.AddEvent(fmt.Sprintf("activity-%s@surmai.app", activity.Id))
	activityEvent.SetCreatedTime(time.Now())
	activityEvent.SetDtStampTime(time.Now())
	activityEvent.SetSummary(activity.Name)
	description := activity.Description
	if names := getTravellerNames(e, activity.Travellers); len(names) > 0 {
		if description != "" {
			description += "\n"
		}
		description += "Travellers: " + strings.Join(names, ", ")
	}
	activityEvent.SetDescription(description)
	activityEvent.SetLocation(activity.Address)

	if activity.Link != "" {
		activityEvent.SetURL(activity.Link)
	} else {
		activityEvent.SetURL(e.App.Settings().Meta.AppURL + "/trips/" + trip.Id)
	}

	placeTz := activity.Timezone

	if placeTz == "" {
		timezoneAvailable = false
	}

	if activity.EndDate.IsZero() {
		setEventStart(activityEvent, activity.StartDate.Time(), placeTz, time.Hour)
	} else {
		setEventTimes(activityEvent, activity.StartDate.Time(), placeTz, activity.EndDate.Time(), placeTz)
	}

	return timezoneAvailable
}

func createLodgingEvent(cal *ics.Calendar, lodging *bt.Lodging, trip *bt.Trip, e *core.RequestEvent) bool {

	timezoneAvailable := true

	// Check-in event (30 min)
	checkInEvent := cal.AddEvent(fmt.Sprintf("lodging-checkin-%s@surmai.app", lodging.Id))
	checkInEvent.SetCreatedTime(time.Now())
	checkInEvent.SetDtStampTime(time.Now())
	checkInEvent.SetURL(e.App.Settings().Meta.AppURL + "/trips/" + trip.Id)

	placeTz := lodging.Timezone

	if placeTz == "" {
		timezoneAvailable = false
	}

	travellerNames := getTravellerNames(e, lodging.Travellers)
	lodgingDescription := ""
	if len(travellerNames) > 0 {
		lodgingDescription = "Travellers: " + strings.Join(travellerNames, ", ")
	}

	setEventStart(checkInEvent, lodging.StartDate.Time(), placeTz, 30*time.Minute)
	checkInEvent.SetSummary(fmt.Sprintf("Check-in: %s", lodging.Name))
	checkInEvent.SetLocation(lodging.Address)
	if lodgingDescription != "" {
		checkInEvent.SetDescription(lodgingDescription)
	}

	// Stay event (full day)
	stayEvent := cal.AddEvent(fmt.Sprintf("lodging-stay-%s@surmai.app", lodging.Id))
	stayEvent.SetCreatedTime(time.Now())
	stayEvent.SetDtStampTime(time.Now())
	stayEvent.SetAllDayStartAt(lodging.StartDate.Time())
	stayEvent.SetAllDayEndAt(lodging.EndDate.Time())
	stayEvent.SetSummary(fmt.Sprintf("Stay: %s", lodging.Name))
	stayEvent.SetLocation(lodging.Address)
	stayEvent.SetTimeTransparency(ics.TransparencyTransparent) // Not busy
	if lodgingDescription != "" {
		stayEvent.SetDescription(lodgingDescription)
	}

	if lodging.Link != "" {
		stayEvent.SetURL(lodging.Link)
	} else {
		stayEvent.SetURL(e.App.Settings().Meta.AppURL + "/trips/" + trip.Id)
	}

	// Check-out event (30 min)
	checkOutEvent := cal.AddEvent(fmt.Sprintf("lodging-checkout-%s@surmai.app", lodging.Id))
	checkOutEvent.SetCreatedTime(time.Now())
	checkOutEvent.SetDtStampTime(time.Now())

	setEventStart(checkOutEvent, lodging.EndDate.Time(), placeTz, 30*time.Minute)
	checkOutEvent.SetSummary(fmt.Sprintf("Check-out: %s", lodging.Name))
	checkOutEvent.SetLocation(lodging.Address)
	checkOutEvent.SetURL(e.App.Settings().Meta.AppURL + "/trips/" + trip.Id)
	if lodgingDescription != "" {
		checkOutEvent.SetDescription(lodgingDescription)
	}

	return timezoneAvailable

}

func addTransportationEvent(cal *ics.Calendar, transportation *bt.Transportation, trip *bt.Trip, e *core.RequestEvent) bool {

	timezoneAvailable := true

	transportEvent := cal.AddEvent(fmt.Sprintf("transport-%s@surmai.app", transportation.Id))
	transportEvent.SetCreatedTime(time.Now())
	transportEvent.SetDtStampTime(time.Now())
	if transportation.Link != "" {
		transportEvent.SetURL(transportation.Link)
	} else {
		transportEvent.SetURL(e.App.Settings().Meta.AppURL + "/trips/" + trip.Id)
	}

	metadata := transportation.Metadata

	provider := metadata["provider"]
	reservation := metadata["reservation"]
	originAddress := metadata["originAddress"]
	destinationAddress := metadata["destinationAddress"]

	departureTz, arrivalTz := transportation.DepartureTimezone, transportation.ArrivalTimezone
	if departureTz == "" || arrivalTz == "" {
		timezoneAvailable = false
	}
	setEventTimes(transportEvent, transportation.Departure.Time(), departureTz, transportation.Arrival.Time(), arrivalTz)

	eventDescription := make([]string, 0)

	if provider != nil && transportation.Type == "flight" {

		providerMap, ok := provider.(map[string]interface{})

		if !ok {
			eventDescription = append(eventDescription, fmt.Sprintf("Airline: %s", provider))
		} else {
			providerName := providerMap["name"].(string)
			eventDescription = append(eventDescription, fmt.Sprintf("Airline: %s", providerName))
		}

	} else if provider != "" {
		eventDescription = append(eventDescription, fmt.Sprintf("Provider: %s", provider))
	}

	if reservation != "" && transportation.Type == "flight" {
		eventDescription = append(eventDescription, fmt.Sprintf("Confirmation Code: %s", reservation))
	} else if reservation != "" {
		eventDescription = append(eventDescription, fmt.Sprintf("Reservation: %s", reservation))
	}

	if transportation.Type == "rental_car" {
		days := int64(transportation.Arrival.Time().Sub(transportation.Departure.Time()).Hours() / 24.0)
		summary := fmt.Sprintf("Car Rental for %d day(s)", days)
		transportEvent.SetSummary(summary)
		transportEvent.SetLocation(transportation.Origin)

		if originAddress != nil {
			eventDescription = append(eventDescription, fmt.Sprintf("Pickup Address: %s", originAddress))
		}

		if destinationAddress != nil {
			eventDescription = append(eventDescription, fmt.Sprintf("Drop Off Address: %s", destinationAddress))
		}

	} else if transportation.Type == "cruise" {
		summary := fmt.Sprintf("Cruise from %s to %s", transportation.Origin, transportation.Destination)
		if ship, _ := metadata["ship"].(string); strings.TrimSpace(ship) != "" {
			summary = fmt.Sprintf("Cruise on %s from %s to %s", strings.TrimSpace(ship), transportation.Origin, transportation.Destination)
		}
		transportEvent.SetSummary(summary)
		eventDescription = append(eventDescription, cruiseDescription(metadata)...)
	} else {
		summary := fmt.Sprintf("%s from %s to %s", lo.Capitalize(transportation.Type), transportation.Origin, transportation.Destination)
		transportEvent.SetSummary(summary)

		if originAddress != nil {
			eventDescription = append(eventDescription, fmt.Sprintf("Origin Address: %s", originAddress))
		}

		if destinationAddress != nil {
			eventDescription = append(eventDescription, fmt.Sprintf("Destination Address: %s", destinationAddress))
		}
	}

	if names := getTravellerNames(e, transportation.Travellers); len(names) > 0 {
		eventDescription = append(eventDescription, "Travellers: "+strings.Join(names, ", "))
	}

	transportEvent.SetDescription(strings.Join(eventDescription[:], "\n"))

	return timezoneAvailable

}

// cruiseDescription gives the cabin and the ports of a cruise. The ports are
// not events of their own: their times are ship time, with no time zone.
func cruiseDescription(metadata map[string]any) []string {
	lines := []string{}
	if cabin, _ := metadata["cabin"].(string); strings.TrimSpace(cabin) != "" {
		lines = append(lines, "Cabin: "+strings.TrimSpace(cabin))
	}
	calls := cruises.PortCalls(metadata)
	if len(calls) == 0 {
		return lines
	}
	lines = append(lines, "Ports of call (ship time):")
	for _, call := range calls {
		line := "- " + call.Port
		if !call.Arrival.IsZero() {
			line = "- " + call.Arrival.Format("Mon Jan 2 15:04")
			if !call.AllAboard.IsZero() {
				if call.AllAboard.Format(time.DateOnly) == call.Arrival.Format(time.DateOnly) {
					line += "–" + call.AllAboard.Format("15:04")
				} else {
					line += " – " + call.AllAboard.Format("Mon Jan 2 15:04")
				}
			}
			line += " " + call.Port
		}
		if call.Tender {
			line += " (tender)"
		}
		lines = append(lines, line)
	}
	return lines
}

func addFullDatTripEvent(e *core.RequestEvent, cal *ics.Calendar, trip *bt.Trip) {
	tripEvent := cal.AddEvent(fmt.Sprintf("trip-%s@surmai.app", trip.Id))
	tripEvent.SetCreatedTime(time.Now())
	tripEvent.SetDtStampTime(time.Now())
	tripEvent.SetModifiedAt(time.Now())
	// The trip's days are the same for everyone, whoever exports it.
	tripEvent.SetAllDayStartAt(trip.StartDay.Time())
	// DTEND of an all-day event is the day after the last one.
	tripEvent.SetAllDayEndAt(trip.EndDay.Time().AddDate(0, 0, 1))
	tripEvent.SetSummary(trip.Name)
	tripEvent.SetDescription(trip.Description)

	tripEvent.SetURL(e.App.Settings().Meta.AppURL + "/trips/" + trip.Id)
	tripEvent.SetTimeTransparency(ics.TransparencyTransparent) // Not busy
}

// getTravellerNames returns the names of the travellers whose profiles the user
// may see, which are the ones the app shows them.
func getTravellerNames(e *core.RequestEvent, travellerIds []string) []string {
	if len(travellerIds) == 0 {
		return nil
	}
	info, err := e.RequestInfo()
	if err != nil {
		return nil
	}
	var names []string
	for _, id := range travellerIds {
		record, err := e.App.FindRecordById("traveller_profiles", id)
		if err != nil {
			continue
		}
		if allowed, err := e.App.CanAccessRecord(record, info, record.Collection().ViewRule); err != nil || !allowed {
			continue
		}
		name := record.GetString("legalName")
		if name != "" {
			names = append(names, name)
		}
	}
	return names
}

// floatingLayout is an iCalendar time without a Z or a TZID, which calendar
// apps show as it is, wherever they are (RFC 5545, 3.3.5).
const floatingLayout = "20060102T150405"

// setEventTimes sets when an event starts and ends from two stored local times
// and their zones. With both zones known they are instants. Otherwise both stay
// floating: an instant next to a floating time would give the event a wrong
// length, or an end before its start.
func setEventTimes(event *ics.VEvent, start time.Time, startZone string, end time.Time, endZone string) {
	from, startKnown := localtime.Instant(start, startZone)
	to, endKnown := localtime.Instant(end, endZone)
	if startKnown && endKnown {
		event.SetStartAt(from)
		if to.After(from) {
			event.SetEndAt(to)
		}
		return
	}

	event.SetProperty(ics.ComponentPropertyDtStart, localtime.Wall(start).Format(floatingLayout))
	// Going west, clocks can show an arrival before the departure. An event
	// may not end before it starts, so it then has only its start.
	if end.After(start) {
		event.SetProperty(ics.ComponentPropertyDtEnd, localtime.Wall(end).Format(floatingLayout))
	}
}

// setEventStart is setEventTimes for an event that lasts a set time.
func setEventStart(event *ics.VEvent, start time.Time, zone string, length time.Duration) {
	if instant, ok := localtime.Instant(start, zone); ok {
		event.SetStartAt(instant)
		event.SetEndAt(instant.Add(length))
		return
	}
	setEventTimes(event, start, "", start.Add(length), "")
}
