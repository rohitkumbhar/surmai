package mcpserver

import (
	"backend/explore"
	"backend/pois"
	"backend/textmatch"
	bt "backend/types"
	"context"
	"fmt"
	"slices"
	"strings"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/types"
)

// LodgingTypes are the kinds of lodging the web app has.
var LodgingTypes = []string{"hotel", "home", "vacation_rental", "camp_site"}

type AddLodgingInput struct {
	TripId           string  `json:"tripId" jsonschema:"the trip id, from list_trips"`
	Name             string  `json:"name,omitempty" jsonschema:"the name of the hotel or other place to stay, as the user said it, such as Four Seasons. Do not make it a fuller name: Surmai finds the place on its map"`
	Type             string  `json:"type,omitempty" jsonschema:"hotel, home, vacation_rental or camp_site. Defaults to hotel"`
	CheckIn          string  `json:"checkIn,omitempty" jsonschema:"as YYYY-MM-DDTHH:MM in the local time there, without a UTC offset. Give only the day when the time is not known"`
	CheckOut         string  `json:"checkOut,omitempty" jsonschema:"in the same form"`
	Destination      string  `json:"destination,omitempty" jsonschema:"the trip destination it is in, by name, which gives it its time zone. Leave out when the trip has only one"`
	Address          string  `json:"address,omitempty" jsonschema:"only as the user gave it. Without one Surmai looks for the place on its map"`
	PlaceOnMap       string  `json:"placeOnMap,omitempty" jsonschema:"only after this tool asked which place on the map it is: the one the user chose, exactly as the tool gave it, or None of these"`
	ConfirmationCode string  `json:"confirmationCode,omitempty"`
	Notes            string  `json:"notes,omitempty" jsonschema:"plain text"`
	Link             string  `json:"link,omitempty" jsonschema:"a web address"`
	Amount           float64 `json:"amount,omitempty" jsonschema:"what the whole stay costs, which is added to the trip's expenses. Leave out when it is not known"`
	Currency         string  `json:"currency,omitempty" jsonschema:"the ISO 4217 currency code of amount, such as EUR"`
	Confirmed        bool    `json:"confirmed,omitempty" jsonschema:"only after this tool asked for it: true when the user has confirmed that it is another stay than the one on the trip"`
}

type UpdateLodgingInput struct {
	LodgingId string `json:"lodgingId" jsonschema:"the id of the stay, from get_trip"`
	AddLodgingInput
}

type LodgingOutput struct {
	TripId     string   `json:"tripId"`
	Lodging    Lodging  `json:"lodging"`
	PlaceOnMap string   `json:"placeOnMap,omitempty" jsonschema:"the place on Surmai's map that it was taken to be. Tell the user, so that they can say when it is another"`
	Changes    []Change `json:"changes,omitempty" jsonschema:"what was changed, when the trip had the stay already"`
	Warnings   []string `json:"warnings,omitempty" jsonschema:"what to tell the user about the stay"`
	FilledIn   FilledIn `json:"filledInByUser,omitempty" jsonschema:"what the user just entered or accepted in a form. These are their own details, not placeholders from Surmai"`
}

func planLodging(_ context.Context, c *caller, in AddLodgingInput) (LodgingOutput, error) {
	call, err := c.newCall("add_lodging", in.TripId, "lodgings", "", "stay", nil, in.Confirmed)
	if err != nil {
		return LodgingOutput{}, err
	}
	return c.planStay(call, in)
}

func updateLodging(_ context.Context, c *caller, in UpdateLodgingInput) (LodgingOutput, error) {
	call, err := c.newCall("update_lodging", in.TripId, "lodgings", "", "stay", &in.LodgingId, in.Confirmed)
	if err != nil {
		return LodgingOutput{}, err
	}
	return c.planStay(call, in.AddLodgingInput)
}

const noneOfThese = "None of these"

func (c *caller) planStay(call bookingCall, in AddLodgingInput) (LodgingOutput, error) {
	kind := firstOf(strings.ToLower(strings.TrimSpace(in.Type)), call.was("type"), "hotel")
	if !slices.Contains(LodgingTypes, kind) {
		return LodgingOutput{}, fmt.Errorf("type must be one of %s", strings.Join(LodgingTypes, ", "))
	}
	link, cost, err := linkAndCost(in.Link, in.Amount, in.Currency)
	if err != nil {
		return LodgingOutput{}, err
	}
	checkIn := moment{field: "checkIn", title: "Check in", asks: "do you check in", means: "they check in", current: call.wasAt("startDate"), suggested: "15:00"}.give(in.CheckIn)
	checkOut := moment{field: "checkOut", title: "Check out", asks: "do you check out", means: "they check out", current: call.wasAt("endDate"), suggested: "11:00"}.give(in.CheckOut)
	if call.answer != nil {
		in.Name = call.answer.text("name")
		in.Destination = firstOf(call.answer.text("destination"), in.Destination)
		in.Address = firstOf(call.answer.text("address"), in.Address)
		in.PlaceOnMap = call.answer.text("placeOnMap")
		checkIn.answer(call.answer)
		checkOut.answer(call.answer)
	}

	questions, notes := []string{}, []string{askForTimes}
	oldName := call.was("name")
	name := firstOf(strings.Join(strings.Fields(in.Name), " "), oldName)
	if name == "" {
		questions = append(questions, "What is the name of the place you stay at?")
	}

	var asked []formField
	asking, err := c.findSame(&call, alike{
		what: "stay", updateTool: "update_lodging", idName: "lodgingId", collection: "lodgings", timeField: "startDate", at: checkIn,
		describe: func(r *core.Record) string {
			return fmt.Sprintf("the stay at %s from %s", r.GetString("name"), r.GetDateTime("startDate").Time().Format(c.clockLayout()))
		},
		repeats: func(r *core.Record) bool { return textmatch.Fold(r.GetString("name")) == textmatch.Fold(name) },
	}, &questions, &asked, &notes)
	if err != nil {
		return LodgingOutput{}, err
	}
	if call.current != nil && oldName == "" {
		call.kept = asked
		return c.planStay(call, in)
	}
	asked = append(call.kept, asked...)

	times := c.bookingTimes(call.trip, &questions)
	begins, ends := times.read(checkIn), times.read(checkOut)
	if err := times.missing(call.outcome("stay")); err != nil && !asking {
		return LodgingOutput{}, err
	}
	if !begins.IsZero() && !ends.IsZero() && !ends.After(begins) {
		questions = append(questions, "You check out before you check in. Is it another day?")
	}

	// Where it is: at a destination, and there at an address or on the map
	before := call.metadata()
	var place *bt.Destination
	var placeFields []formField
	if old := placeOf(before, "place"); call.current != nil && in.Destination == "" && old != nil {
		destination := asDestination(old)
		place = &destination
	} else if call.current == nil || in.Destination != "" || len(destinationNames(call.trip)) == 1 {
		place, placeFields = tripPlace(call.trip, in.Destination, &questions)
	}
	address, oldAddress := strings.TrimSpace(in.Address), call.was("address")
	oldPlace := placeOf(before, "place")
	moved := place != nil && !samePlace(asDestination(oldPlace), *place)
	// an address the user gave stays, unlike one from the map or the city's name
	ours := oldAddress == "" || placeOf(before, "location") != nil || place != nil && oldAddress == place.Name || moved && oldPlace != nil
	look := place != nil && name != "" && (call.current == nil || name != oldName || moved || address != "" || in.Name != "" && placeOf(before, "location") == nil)
	var found spots
	var spot *explore.Suggestion
	if look {
		found = c.findSpots(*place, explore.Question{Text: name, Stays: true})
		spot = found.one
		if len(found.several) > 0 && address == "" && (ours || call.current == nil) {
			choices := []string{}
			for i := range found.several {
				label := spotLabel(&found.several[i])
				choices = append(choices, label)
				if label == in.PlaceOnMap {
					spot = &found.several[i]
				}
			}
			field := formField{name: "placeOnMap", title: "Which one is it?", value: in.PlaceOnMap, choices: append(slices.Clone(choices), noneOfThese)}
			asked = append(asked, field)
			if spot == nil && in.PlaceOnMap != noneOfThese {
				questions = append(questions, fmt.Sprintf("Surmai knows several places called %q in %s: %s. Which one is it?", name, place.Name, strings.Join(choices, "; ")))
				notes = append(notes, "Give what the user chose as placeOnMap, or "+noneOfThese+".")
			}
		}
	}
	if address == "" && oldAddress == "" && place == nil && len(placeFields) == 0 {
		questions = append(questions, "What is its address? The trip has no destinations to go by.")
		placeFields = append(placeFields, formField{name: "address", title: "Address", required: true})
	}

	if len(questions) > 0 {
		about := "stay"
		if name != "" {
			about += " at " + name
		}
		hint := "The times are local."
		if place != nil {
			hint = "The times are local to " + place.Name + "."
		}
		if call.current == nil && (checkIn.clock == "" || checkOut.clock == "") {
			hint += " Those filled in already are only suggestions."
		}
		fields := append([]formField{{name: "name", title: "Name", value: name, required: true}}, asked...)
		fields = append(fields, checkIn.fields(c.clockLayout())...)
		fields = append(fields, checkOut.fields(c.clockLayout())...)
		return LodgingOutput{}, c.ask(form{
			tool: call.tool, outcome: call.outcome("stay"), about: call.about(about), questions: questions,
			hint: hint, fields: append(fields, placeFields...), notes: notes,
		})
	}

	b := booking{
		collection: "lodgings",
		same:       dbx.HashExp{"startDate": begins.Format(types.DefaultDateLayout)},
		sameName:   name,
		duplicate:  "the trip already has a stay with this name from this time",
		fields:     map[string]any{"type": kind, "name": name, "startDate": begins, "endDate": ends},
		metadata:   map[string]any{},
		cost:       cost, costName: "Lodging: " + name, category: "lodging", on: begins,
	}
	put(b.fields, "link", link)
	put(b.fields, "confirmationCode", in.ConfirmationCode)
	put(b.metadata, "notes", in.Notes)
	if moved {
		b.metadata["place"] = place
	}
	out := LodgingOutput{TripId: call.trip.Id, FilledIn: filledIn(call.answer)}
	switch {
	case look && spot != nil && (address != "" || ours):
		address = firstOf(address, spot.Address, place.Name)
		b.metadata["location"] = locationOf(spot, address)
		out.PlaceOnMap = spotLabel(spot)
	case look && (address != "" || ours):
		// a stay needs an address, and the city is one when nothing else is known
		address = firstOf(address, place.Name)
		b.metadata["location"] = nil
		if _, _, ok := pois.Coordinates(*place); ok {
			out.Warnings = append(out.Warnings, notOnMap(found, *place, "update_lodging"))
		}
	case address != "":
		b.metadata["location"] = nil
	}
	put(b.fields, "address", address)

	result, err := c.saveBooking(call, b)
	if err != nil {
		return LodgingOutput{}, err
	}
	out.Lodging, out.Changes = toLodging(result.after, result.costAfter), changesOf(result, toLodging)
	if out.Lodging.Timezone == "" {
		out.Warnings = append(out.Warnings, noPlaceWarning)
	}
	if result.before != nil && len(out.Changes) == 0 && out.PlaceOnMap == "" {
		out.Warnings = append(out.Warnings, nothingChanged)
	}
	return out, nil
}

// notOnMap tells that only the city of something is known.
func notOnMap(found spots, city bt.Destination, updateTool string) string {
	if found.preparing {
		return fmt.Sprintf("Surmai is still getting its map of %s, so this is shown in the middle of the city for now. In a few minutes, %s with the same name looks for it again.", city.Name, updateTool)
	}
	if found.many {
		return fmt.Sprintf("Surmai knows many places with this name in %s, so the map shows it in the middle of the city. Ask the user for its full name or address, and change it with %s.", city.Name, updateTool)
	}
	return fmt.Sprintf("Surmai did not find exactly where it is, so the map shows it in the middle of %s. The user can pick its address in Surmai.", city.Name)
}
