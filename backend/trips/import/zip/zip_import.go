package zip

import (
	"archive/zip"
	"backend/access"
	"backend/passports"
	bt "backend/types"
	"bytes"
	"encoding/json"
	"errors"
	"fmt"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/filesystem"
)

// MaxUnpackedSize is how much an archive may hold once it is unpacked. The
// limit on uploads only counts the packed size, and a small archive can unpack
// to more than fits in memory.
const MaxUnpackedSize = 200 << 20

// ErrTooLarge is returned for an archive over MaxUnpackedSize, before anything
// is imported from it.
var ErrTooLarge = errors.New("the archive is too large once it is unpacked")

// checkSize adds up the sizes the archive gives for its files. The zip package
// does not read more of a file than that.
func checkSize(zipReader *zip.Reader) error {
	left := uint64(MaxUnpackedSize)
	for _, file := range zipReader.File {
		if file.UncompressedSize64 > left {
			return ErrTooLarge
		}
		left -= file.UncompressedSize64
	}
	return nil
}

// checkFiles adds up the files the trip names. checkSize counts each file of the
// archive once, but a trip can name the same one any number of times, and it is
// unpacked and stored each time.
func checkFiles(zipReader *zip.Reader, data bt.ExportedTrip) error {
	names := []string{data.Trip.CoverImageFileName}
	for _, profile := range data.TravellerProfiles {
		names = append(names, profile.Attachments...)
	}
	for _, attachment := range data.Attachments {
		names = append(names, attachment.File)
	}

	left := int64(MaxUnpackedSize)
	for _, name := range names {
		// Opened the way it is read later, so that it is the same file
		file, err := zipReader.Open(uploadPath(name))
		if err != nil {
			continue
		}
		info, err := file.Stat()
		_ = file.Close()
		if err != nil {
			continue
		}
		if left -= info.Size(); left < 0 {
			return ErrTooLarge
		}
	}
	return nil
}

func uploadPath(fileName string) string { return "files/" + fileName }

func readFile(zipReader *zip.Reader, name string) ([]byte, error) {
	file, err := zipReader.Open(name)
	if err != nil {
		return nil, err
	}
	defer file.Close()

	var buffer bytes.Buffer
	if _, err := buffer.ReadFrom(file); err != nil {
		return nil, err
	}
	return buffer.Bytes(), nil
}

// readUpload reads one of the files that belong to the trip or a traveller.
func readUpload(zipReader *zip.Reader, fileName, uploadName string) (*filesystem.File, error) {
	content, err := readFile(zipReader, uploadPath(fileName))
	if err != nil {
		return nil, err
	}
	return filesystem.NewFileFromBytes(content, uploadName)
}

func ImportZip(e core.App, zipReader *zip.Reader, ownerId string) (string, error) {

	if err := checkSize(zipReader); err != nil {
		return "", err
	}

	tripFileContents, err := readFile(zipReader, "trip.json")
	if err != nil {
		return "", fmt.Errorf("the archive does not contain trip.json: %w", err)
	}

	var data bt.ExportedTrip
	err = json.Unmarshal(tripFileContents, &data)
	if err != nil {
		return "", err
	}

	if data.Trip == nil {
		return "", fmt.Errorf("trip.json does not describe a trip")
	}

	if err := checkFiles(zipReader, data); err != nil {
		return "", err
	}

	// create trip basic info
	tripId, err := importBasicTripInfo(e, data.Trip, ownerId, zipReader)
	if err != nil {
		return "", err
	}

	// import traveller profiles
	travellerIdMappings := importTravellerProfiles(e, data, ownerId, zipReader, tripId)

	// upload all attachments and return the old id - new id mapping
	attachmentReferenceMapping := importAttachments(e, zipReader, data, tripId)

	// create expenses and return the old id - new id mapping
	expenseMapping := importExpenses(e, attachmentReferenceMapping, data, tripId, travellerIdMappings)

	// create transportations
	importTransportations(e, attachmentReferenceMapping, expenseMapping, data, tripId, travellerIdMappings)

	// create lodgings
	importLodgings(e, attachmentReferenceMapping, expenseMapping, data, tripId, travellerIdMappings)

	// create activities
	activityMapping := importActivities(e, attachmentReferenceMapping, expenseMapping, data, tripId, travellerIdMappings)

	// create the entries of the lists
	importListItems(e, data, tripId, travellerIdMappings, activityMapping)

	importJournal(e, data, tripId)

	return tripId, nil
}

func importListItems(app core.App, tripData bt.ExportedTrip, tripId string, travellerMapping map[string]string, activityMapping map[string]string) {
	if len(tripData.ListItems) == 0 {
		return
	}
	collection, err := app.FindCollectionByNameOrId("trip_list_items")
	if err != nil {
		app.Logger().Error("Cannot import the lists of a trip", "error", err)
		return
	}
	for _, item := range tripData.ListItems {
		record := core.NewRecord(collection)
		record.Set("trip", tripId)
		record.Set("kind", item.Kind)
		record.Set("name", item.Name)
		record.Set("done", item.Done)
		record.Set("quantity", item.Quantity)
		record.Set("traveller", travellerMapping[item.Traveller])
		record.Set("due", item.Due)
		record.Set("link", item.Link)
		record.Set("notes", item.Notes)
		record.Set("activity", activityMapping[item.Activity])
		record.Set("position", item.Position)

		if err := app.Save(record); err != nil {
			app.Logger().Error("Cannot create list entry", "error", err)
		}
	}
}

// importJournal adds the notes of the journal under the names they were written
// by. They belong to no account: an archive can name anyone, and its author may
// not have one here.
func importJournal(app core.App, tripData bt.ExportedTrip, tripId string) {
	if len(tripData.Journal) == 0 {
		return
	}
	collection, err := app.FindCollectionByNameOrId("trip_journal")
	if err != nil {
		app.Logger().Error("Cannot import the journal of a trip", "error", err)
		return
	}
	for _, note := range tripData.Journal {
		if note == nil {
			continue
		}
		record := core.NewRecord(collection)
		record.Set("trip", tripId)
		record.Set("day", note.Day)
		record.Set("text", note.Text)
		record.Set("authorName", note.Author)
		if err := app.Save(record); err != nil {
			app.Logger().Error("Cannot create journal note", "error", err)
		}
	}
}

// importActivities creates the activities and returns the old id - new id mapping.
func importActivities(app core.App, mapping map[string]string, expenseMapping map[string]string, tripData bt.ExportedTrip, tripId string, travellerMapping map[string]string) map[string]string {
	activityMapping := make(map[string]string)

	collection, _ := app.FindCollectionByNameOrId("activities")
	if tripData.Activities != nil {
		for _, a := range tripData.Activities {
			record := core.NewRecord(collection)
			record.Set("name", a.Name)
			record.Set("description", a.Description)
			record.Set("address", a.Address)
			record.Set("confirmationCode", a.ConfirmationCode)
			record.Set("startDate", a.StartDate)
			record.Set("endDate", a.EndDate)
			record.Set("link", a.Link)
			record.Set("cost", a.Cost)
			record.Set("metadata", a.Metadata)
			// Zones from an archive keep their source; older archives have
			// none, and the zones are worked out when the record is saved.
			record.Set("timezone", a.Timezone)
			record.Set("timezoneSource", a.TimezoneSource)
			record.Set("trip", tripId)
			record.Set("attachmentReferences", getMappedAttachments(mapping, a.AttachmentReferences))
			record.Set("expenseId", getOrLinkExpense(app, a.ExpenseId, expenseMapping, tripData, tripId, mapping, travellerMapping))

			record.Set("bookedBy", travellerMapping[a.BookedBy])
			if a.Travellers != nil {
				updatedTravellers := make([]string, 0, len(a.Travellers))
				for _, traveller := range a.Travellers {
					updatedTravellers = append(updatedTravellers, travellerMapping[traveller])
				}
				record.Set("travellers", updatedTravellers)
			}

			if err := app.Save(record); err == nil {
				activityMapping[a.Id] = record.Id
			}
		}
	}
	return activityMapping
}

func importExpenses(app core.App, mapping map[string]string, tripData bt.ExportedTrip, tripId string, travellerMapping map[string]string) map[string]string {
	expenseMapping := make(map[string]string)
	collection, _ := app.FindCollectionByNameOrId("trip_expenses")
	if tripData.Expenses != nil {
		for _, e := range tripData.Expenses {
			record := core.NewRecord(collection)
			record.Set("name", e.Name)
			record.Set("cost", e.Cost)
			record.Set("occurredOn", e.OccurredOn)
			record.Set("notes", e.Notes)
			record.Set("category", e.Category)
			record.Set("trip", tripId)
			record.Set("attachmentReferences", getMappedAttachments(mapping, e.AttachmentReferences))
			record.Set("splits", getMappedSplits(travellerMapping, e.Splits))
			record.Set("paidBy", travellerMapping[e.PaidBy])
			_ = app.Save(record)
			expenseMapping[e.Id] = record.Id
		}
	}
	return expenseMapping
}

func getOrLinkExpense(app core.App, oldExpenseId string, expenseMapping map[string]string, tripData bt.ExportedTrip, tripId string, mapping map[string]string, travellerMapping map[string]string) string {
	if oldExpenseId == "" {
		return ""
	}

	if newId, ok := expenseMapping[oldExpenseId]; ok {
		return newId
	}

	// Not found in mapping, check if it exists in tripData to create it
	for _, e := range tripData.Expenses {
		if e.Id == oldExpenseId {
			collection, _ := app.FindCollectionByNameOrId("trip_expenses")
			record := core.NewRecord(collection)
			record.Set("name", e.Name)
			record.Set("cost", e.Cost)
			record.Set("occurredOn", e.OccurredOn)
			record.Set("notes", e.Notes)
			record.Set("category", e.Category)
			record.Set("trip", tripId)
			record.Set("attachmentReferences", getMappedAttachments(mapping, e.AttachmentReferences))
			record.Set("splits", getMappedSplits(travellerMapping, e.Splits))
			record.Set("paidBy", travellerMapping[e.PaidBy])
			err := app.Save(record)
			if err == nil {
				expenseMapping[oldExpenseId] = record.Id
				return record.Id
			}
		}
	}

	// If still not found, create a generic expense entry as fallback
	collection, _ := app.FindCollectionByNameOrId("trip_expenses")
	record := core.NewRecord(collection)
	record.Set("name", "Imported Expense")
	record.Set("trip", tripId)
	err := app.Save(record)
	if err == nil {
		expenseMapping[oldExpenseId] = record.Id
		return record.Id
	}

	return ""
}

func importLodgings(app core.App, mapping map[string]string, expenseMapping map[string]string, tripData bt.ExportedTrip, tripId string, travellerMapping map[string]string) {
	collection, _ := app.FindCollectionByNameOrId("lodgings")

	if tripData.Lodgings != nil {

		for _, l := range tripData.Lodgings {
			record := core.NewRecord(collection)
			record.Set("type", l.Type)
			record.Set("name", l.Name)
			record.Set("address", l.Address)
			record.Set("confirmationCode", l.ConfirmationCode)
			record.Set("startDate", l.StartDate)
			record.Set("endDate", l.EndDate)
			record.Set("cost", l.Cost)
			record.Set("link", l.Link)
			record.Set("metadata", l.Metadata)
			record.Set("timezone", l.Timezone)
			record.Set("timezoneSource", l.TimezoneSource)
			record.Set("trip", tripId)
			record.Set("attachmentReferences", getMappedAttachments(mapping, l.AttachmentReferences))
			record.Set("expenseId", getOrLinkExpense(app, l.ExpenseId, expenseMapping, tripData, tripId, mapping, travellerMapping))

			record.Set("bookedBy", travellerMapping[l.BookedBy])
			if l.Travellers != nil {
				updatedTravellers := make([]string, 0, len(l.Travellers))
				for _, traveller := range l.Travellers {
					updatedTravellers = append(updatedTravellers, travellerMapping[traveller])
				}
				record.Set("travellers", updatedTravellers)
			}

			err := app.Save(record)

			if err != nil {
				app.Logger().Error("Cannot create Lodging entry", "error", err)
			}
		}
	}
}

func getMappedAttachments(attachmentReferenceMapping map[string]string, existing []string) []string {
	var result = make([]string, 0)

	for _, id := range existing {
		mappedId := attachmentReferenceMapping[id]
		if mappedId != "" {
			result = append(result, mappedId)
		}
	}

	return result
}

func importTransportations(e core.App, attachmentReferenceMapping map[string]string, expenseMapping map[string]string, tripData bt.ExportedTrip, tripId string, travellerMapping map[string]string) {

	collection, _ := e.FindCollectionByNameOrId("transportations")
	if tripData.Transportations != nil {
		for _, tr := range tripData.Transportations {
			record := core.NewRecord(collection)
			record.Set("type", tr.Type)
			record.Set("origin", tr.Origin)
			record.Set("destination", tr.Destination)
			record.Set("departureTime", tr.Departure)
			record.Set("arrivalTime", tr.Arrival)
			record.Set("cost", tr.Cost)
			record.Set("link", tr.Link)
			record.Set("metadata", tr.Metadata)
			record.Set("departureTimezone", tr.DepartureTimezone)
			record.Set("arrivalTimezone", tr.ArrivalTimezone)
			record.Set("timezoneSource", tr.TimezoneSource)
			record.Set("trip", tripId)
			record.Set("attachmentReferences", getMappedAttachments(attachmentReferenceMapping, tr.AttachmentReferences))
			record.Set("expenseId", getOrLinkExpense(e, tr.ExpenseId, expenseMapping, tripData, tripId, attachmentReferenceMapping, travellerMapping))

			record.Set("bookedBy", travellerMapping[tr.BookedBy])
			if tr.Travellers != nil {
				updatedTravellers := make([]string, 0, len(tr.Travellers))
				for _, traveller := range tr.Travellers {
					updatedTravellers = append(updatedTravellers, travellerMapping[traveller])
				}
				record.Set("travellers", updatedTravellers)
			}

			_ = e.Save(record)

		}
	}
}

func importAttachments(e core.App, zipReader *zip.Reader, data bt.ExportedTrip, tripId string) map[string]string {
	attachmentReferenceMapping := make(map[string]string)
	tripAttachments, _ := e.FindCollectionByNameOrId("trip_attachments")
	for _, attachment := range data.Attachments {

		file, err := readUpload(zipReader, attachment.File, attachment.Name)
		if err != nil {
			// the rest of the trip is still worth having
			e.Logger().Warn("Left out an attachment that could not be read from the archive", "trip", tripId, "error", err)
			continue
		}

		record := core.NewRecord(tripAttachments)
		record.Set("name", attachment.Name)
		record.Set("file", file)
		record.Set("trip", tripId)
		_ = e.Save(record)
		attachmentReferenceMapping[attachment.Id] = record.Id
	}

	return attachmentReferenceMapping
}

func importTravellerProfiles(app core.App, data bt.ExportedTrip, ownerId string, zipReader *zip.Reader, tripId string) map[string]string {
	collection, err := app.FindCollectionByNameOrId("traveller_profiles")
	if err != nil {
		return nil
	}

	if data.TravellerProfiles == nil {
		return nil
	}

	var mappedIds = make(map[string]string)
	var tripTravellerIds []string
	for _, tp := range data.TravellerProfiles {

		existing, err := app.FindFirstRecordByData("traveller_profiles", "email", tp.Email)
		if err == nil && existing != nil {
			// Everyone on a trip sees the names of its travellers, so knowing an
			// email must not be enough to put someone's profile on a trip
			if !canSee(app, ownerId, existing) {
				continue
			}
			tripTravellerIds = append(tripTravellerIds, existing.Id)
			mappedIds[tp.Id] = existing.Id
			continue
		}

		record := core.NewRecord(collection)
		record.Set("email", tp.Email)
		record.Set("legalName", tp.LegalName)
		// an archive from before passports had their own list has a passportId
		// and passport dates among the additional fields
		passportList, additional := tp.Passports, tp.AdditionalFields
		if len(passportList) == 0 {
			passportList, additional = passports.FromLegacy(tp.PassportId, tp.AdditionalFields)
		}
		for index := range passportList {
			if passportList[index].Id == "" {
				passportList[index].Id = passports.NewId()
			}
		}
		record.Set("passports", passportList)
		record.Set("additionalFields", additional)
		record.Set("ownerId", ownerId)

		var profileFiles []*filesystem.File
		for _, fileName := range tp.Attachments {
			file, err := readUpload(zipReader, fileName, fileName)
			if err != nil {
				continue
			}
			profileFiles = append(profileFiles, file)
		}
		record.Set("attachments", profileFiles)

		err = app.Save(record)
		if err == nil {
			tripTravellerIds = append(tripTravellerIds, record.Id)
			mappedIds[tp.Id] = record.Id
		}
	}

	if len(tripTravellerIds) > 0 {
		tripRecord, err := app.FindRecordById("trips", tripId)
		if err == nil {
			tripRecord.Set("travellers", tripTravellerIds)
			_ = app.Save(tripRecord)
		}
	}

	return mappedIds

}

func canSee(app core.App, userId string, profile *core.Record) bool {
	user, err := app.FindRecordById("users", userId)
	if err != nil {
		return false
	}
	allowed, err := app.CanAccessRecord(profile, access.RequestInfo(user), profile.Collection().ViewRule)
	return err == nil && allowed
}

func importBasicTripInfo(app core.App, trip *bt.Trip, ownerId string, zipReader *zip.Reader) (string, error) {

	trips, _ := app.FindCollectionByNameOrId("trips")
	record := core.NewRecord(trips)

	record.Set("name", trip.Name)
	record.Set("description", trip.Description)
	record.Set("startDate", trip.StartDate)
	record.Set("endDate", trip.EndDate)
	// An archive from before trips kept days has none, and the days are
	// worked out from the dates when the trip is saved.
	if !trip.StartDay.IsZero() && !trip.EndDay.IsZero() {
		record.Set("startDay", trip.StartDay)
		record.Set("endDay", trip.EndDay)
		record.Set("daysSource", trip.DaysSource)
	}
	record.Set("destinations", trip.Destinations)
	record.Set("participants", trip.Participants)
	record.Set("ownerId", ownerId)
	record.Set("notes", trip.Notes)
	record.Set("budget", trip.Budget)

	if trip.CoverImageFileName != "" {
		file, readError := readUpload(zipReader, trip.CoverImageFileName, trip.CoverImageFileName)
		if readError == nil {
			record.Set("coverImage", file)
		}
	}

	err := app.Save(record)
	if err != nil {
		return "", err
	}

	return record.Id, nil

}

// getMappedSplits points each split at the traveller profile it was imported as.
func getMappedSplits(travellerMapping map[string]string, splits []bt.ExpenseSplit) []bt.ExpenseSplit {
	mapped := make([]bt.ExpenseSplit, 0, len(splits))
	for _, split := range splits {
		if id, ok := travellerMapping[split.TravellerId]; ok {
			split.TravellerId = id
		}
		mapped = append(mapped, split)
	}
	return mapped
}
