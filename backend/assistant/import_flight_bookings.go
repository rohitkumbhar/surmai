package assistant

import (
	bt "backend/types"
	"fmt"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

func ProcessFlights(app core.App, msg *bt.Email, user *core.Record, flights []*bt.EmailFlightInfo) {
	importPlans(app, flights, func(flight *bt.EmailFlightInfo) *BookingPlan {
		return PlanFlight(app, msg, user, flight)
	})
}

// PlanFlight works out what importing one flight would save, without saving it.
func PlanFlight(app Reader, msg *bt.Email, user *core.Record, flight *bt.EmailFlightInfo) *BookingPlan {
	departureTrace, departure := traceTimestamp("departure_date", "departureTime", flight.DepartureDate)
	arrivalTrace, arrival := traceTimestamp("arrival_date", "arrivalTime", flight.ArrivalDate)
	plan := newPlan(app, "flight", user, departureTrace, arrivalTrace, departure, arrival)

	planAttachments(app, plan, msg.Attachments)
	// A flight always gets an expense, even when the model found no cost.
	planExpense(app, plan, "transportation", fmt.Sprintf("Flight: %s -> %s", flight.DepartureAirportCode, flight.ArrivalAirportCode), flight.Cost)

	planEntity(app, plan, "transportations", map[string]any{
		"type":          "flight",
		"origin":        flight.DepartureAirportCode,
		"destination":   flight.ArrivalAirportCode,
		"departureTime": departure,
		"arrivalTime":   arrival,
		"metadata":      buildFlightMetadata(app, msg, flight),
		"link":          flight.Link,
	})

	return plan
}

func buildFlightMetadata(app Reader, msg *bt.Email, flight *bt.EmailFlightInfo) map[string]interface{} {
	metadata := map[string]interface{}{
		"flightNumber": flight.FlightNumber,
		"reservation":  flight.ConfirmationCode,
	}

	if provider := lookupAirline(app, flight.Airline.Code, flight.Airline.Name); provider != nil {
		metadata["provider"] = provider
	}

	if flight.DepartureAirportCode != "" {
		if origin := lookupAirport(app, flight.DepartureAirportCode); origin != nil {
			metadata["origin"] = origin
		}
	}

	if flight.ArrivalAirportCode != "" {
		if destination := lookupAirport(app, flight.ArrivalAirportCode); destination != nil {
			metadata["destination"] = destination
		}
	}

	if flight.Seats != "" {
		metadata["seats"] = flight.Seats
	}

	metadata["notes"] = fmt.Sprintf("Extracted from: %s", msg.Subject)

	return metadata
}

func lookupAirline(app Reader, code, name string) map[string]interface{} {
	airlinesCollection, _ := app.FindCollectionByNameOrId("airlines")
	record, err := app.FindRecordsByFilter(airlinesCollection, "code = {:code} || name = {:name}", "code", 1, 0, dbx.Params{
		"code": code,
		"name": name,
	})
	if err == nil && len(record) == 1 {
		return record[0].FieldsData()
	}
	return nil
}

func lookupAirport(app Reader, iataCode string) map[string]interface{} {
	airportsCollection, _ := app.FindCollectionByNameOrId("airports")
	record, err := app.FindRecordsByFilter(airportsCollection, "iataCode = {:code}", "iataCode", 1, 0, dbx.Params{
		"code": iataCode,
	})
	if err == nil && len(record) == 1 {
		return record[0].FieldsData()
	}
	return nil
}
