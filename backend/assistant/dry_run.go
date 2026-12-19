package assistant

import (
	"backend/assistant/email"
	"backend/settings"
	bt "backend/types"
	"fmt"
	"strings"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// DryRunResult is everything the import would do with one email, for the
// assistant test page. Nothing in it has been saved.
type DryRunResult struct {
	DryRun         bool                 `json:"dryRun"`
	Model          string               `json:"model"`
	Email          DryRunEmail          `json:"email"`
	User           DryRunUser           `json:"user"`
	Classification DryRunClassification `json:"classification"`
	ModelInput     string               `json:"modelInput"`
	RawResponse    string               `json:"rawResponse"`
	ParseError     string               `json:"parseError,omitempty"`
	Extracted      *bt.EmailScanResult  `json:"extracted"`
	Bookings       []*BookingPlan       `json:"bookings"`
	Notes          []string             `json:"notes"`
	Instructions   string               `json:"instructions"`
}

// DryRunEmail is what was read from the pasted email.
type DryRunEmail struct {
	Format      string             `json:"format"`
	From        string             `json:"from"`
	Recipients  []string           `json:"recipients"`
	Subject     string             `json:"subject"`
	Date        string             `json:"date"`
	MessageId   string             `json:"messageId"`
	HasText     bool               `json:"hasText"`
	HasHTML     bool               `json:"hasHtml"`
	Attachments []DryRunAttachment `json:"attachments"`
}

// DryRunAttachment describes an attachment that would be copied to the trip.
type DryRunAttachment struct {
	Name string `json:"name"`
	Type string `json:"type"`
	Size int    `json:"size"`
}

// DryRunUser is the Surmai user the email would be imported for.
type DryRunUser struct {
	Email  string `json:"email"`
	Source string `json:"source"`
	Found  bool   `json:"found"`
	Id     string `json:"id,omitempty"`
	Name   string `json:"name,omitempty"`
}

// Where the dry run took the user's address from.
const (
	UserFromHeader = "from_header"
	UserChosen     = "chosen"
	UserNone       = "none"
)

// DryRunClassification is the kind of booking the model saw.
type DryRunClassification struct {
	Category  string `json:"category"`
	IsBooking bool   `json:"isBooking"`
	Imported  bool   `json:"imported"`
}

var importedCategories = map[bt.EmailCategory]bool{
	email.FlightReservation:        true,
	email.GenericTransportation:    true,
	email.CarRentalReservation:     true,
	email.AccommodationReservation: true,
	email.ActivityReservation:      true,
	email.ParkingReservation:       true,
}

// DryRunEmailImport runs one pasted email through the import as far as the
// save, and reports what would be saved. The model is called with the
// configured AI settings; everything after that only reads, through Reader.
// userEmail, when given, picks the user instead of the email's From header.
func DryRunEmailImport(app core.App, raw string, userEmail string) (*DryRunResult, error) {
	pasted, err := email.ParsePastedEmail(app, raw)
	if err != nil {
		return nil, err
	}

	reader := ReadOnly(app)
	msg := &pasted.Email
	result := &DryRunResult{
		DryRun:       true,
		Email:        describeEmail(pasted),
		Bookings:     []*BookingPlan{},
		Notes:        []string{},
		Instructions: email.ClassificationInstruction,
	}
	if config, configErr := settings.FetchAiConfig(app); configErr == nil {
		result.Model = config.Model
	}

	note := func(format string, args ...any) { result.Notes = append(result.Notes, fmt.Sprintf(format, args...)) }

	user := resolveUser(reader, pasted, userEmail, &result.User)
	switch {
	case result.User.Source == UserNone:
		note("The pasted email has no From header, so it cannot be matched to a user and the import would skip it. Paste the raw email with its headers, or choose a user.")
	case !result.User.Found:
		note("No Surmai user has the address %s. The import skips such an email before sending it to the model.", result.User.Email)
	}
	if result.User.Source == UserChosen && msg.From != "" && !strings.EqualFold(msg.From, userEmail) {
		note("The email is from %s, but the trips of %s were matched as you asked. The import itself would use %s.", msg.From, userEmail, msg.From)
	}

	checkRecipientFilter(app, pasted, note)

	if !msg.Date.IsZero() {
		note("The email's Date header is %s. The import does not use it: only the timestamps the model returns count.", msg.Date.Format(time.RFC1123Z))
	}
	if msg.TextBody == "" && msg.HTMLBody == "" {
		note("No text/plain or text/html part was found, so the model would only see the subject.")
	}

	classification, err := email.ClassifyEmail(app, msg)
	if err != nil {
		return nil, err
	}
	result.ModelInput = classification.Input
	result.RawResponse = classification.Raw

	if classification.ParseError != nil {
		result.ParseError = classification.ParseError.Error()
		note("The model's answer is not the JSON the import expects, so the import would log an error and skip the email.")
		return result, nil
	}

	extracted := classification.Result
	result.Extracted = extracted
	result.Classification = DryRunClassification{
		Category:  string(extracted.Category),
		IsBooking: extracted.Category != email.Unknown && extracted.Category != "",
		Imported:  importedCategories[extracted.Category],
	}

	switch {
	case extracted.Category == email.ExpenseReceipt:
		note("Expense receipts are recognised but not imported yet.")
	case !result.Classification.Imported:
		note("The model did not classify this as a booking the import handles, so nothing would be imported.")
	}
	noteIgnoredBookings(extracted, note)

	result.Bookings = PlanEmailBookings(reader, msg, user, extracted)
	if result.Classification.Imported && len(result.Bookings) == 0 {
		note("The model classified the email as %s but listed no bookings of that kind.", extracted.Category)
	}

	return result, nil
}

func describeEmail(pasted *email.PastedEmail) DryRunEmail {
	msg := pasted.Email
	described := DryRunEmail{
		Format:      pasted.Format,
		From:        msg.From,
		Recipients:  pasted.Recipients,
		Subject:     msg.Subject,
		MessageId:   msg.MessageId,
		HasText:     msg.TextBody != "",
		HasHTML:     msg.HTMLBody != "",
		Attachments: []DryRunAttachment{},
	}
	if described.Recipients == nil {
		described.Recipients = []string{}
	}
	if !msg.Date.IsZero() {
		described.Date = msg.Date.Format(time.RFC3339)
	}
	for _, attachment := range msg.Attachments {
		described.Attachments = append(described.Attachments, DryRunAttachment{
			Name: attachment.Name, Type: attachment.FileType, Size: len(attachment.Content),
		})
	}
	return described
}

// resolveUser finds the user the import would attach the bookings for, as it
// does from the sender's address.
func resolveUser(reader Reader, pasted *email.PastedEmail, userEmail string, described *DryRunUser) *core.Record {
	address := strings.TrimSpace(userEmail)
	described.Source = UserChosen
	if address == "" {
		address = pasted.Email.From
		described.Source = UserFromHeader
	}
	if address == "" {
		described.Source = UserNone
		return nil
	}

	described.Email = address
	user, err := reader.FindAuthRecordByEmail("users", address)
	if err != nil {
		return nil
	}
	described.Found = true
	described.Id = user.Id
	described.Name = user.GetString("name")
	return user
}

// checkRecipientFilter says whether email sync's address filter would let the
// email through, comparing addresses exactly as the IMAP fetch does.
func checkRecipientFilter(app core.App, pasted *email.PastedEmail, note func(string, ...any)) {
	config, err := settings.FetchEmailSyncConfig(app)
	if err != nil || config.FilterEmailAddress == "" {
		return
	}
	if pasted.Format != email.PastedEml {
		note("Email sync only reads messages sent to %s. The pasted text has no recipients to check that against.", config.FilterEmailAddress)
		return
	}
	for _, recipient := range pasted.Recipients {
		if recipient == config.FilterEmailAddress {
			return
		}
	}
	note("Email sync only reads messages sent to %s, and this one is not, so the import would never read it.", config.FilterEmailAddress)
}

// noteIgnoredBookings points out bookings the model listed under a category
// other than the one it chose, which the import does not look at.
func noteIgnoredBookings(extracted *bt.EmailScanResult, note func(string, ...any)) {
	lists := []struct {
		category bt.EmailCategory
		name     string
		count    int
	}{
		{email.FlightReservation, "flights", len(extracted.Flights)},
		{email.AccommodationReservation, "hotels", len(extracted.Hotels)},
		{email.ActivityReservation, "activities", len(extracted.Activities)},
		{email.CarRentalReservation, "rentals", len(extracted.Rentals)},
		{email.ParkingReservation, "parkings", len(extracted.Parkings)},
		{email.GenericTransportation, "transportations", len(extracted.Transportations)},
	}
	for _, list := range lists {
		if list.count > 0 && list.category != extracted.Category {
			note("The model also listed %d %s, which the import ignores because it classified the email as %s.", list.count, list.name, extracted.Category)
		}
	}
}
