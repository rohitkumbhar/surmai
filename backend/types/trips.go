package types

import (
	"backend/passports"

	"ganigeorgiev.com/pocketbase/pocketbase/tools/types"
)

type VersionInfo struct {
	Tag    string `json:"tag"`
	Commit string `json:"commit"`
	Dirty  bool   `json:"dirty"`
}

type UploadedFile struct {
	Id          string `json:"id"`
	FileName    string `json:"fileName"`
	FileContent string `json:"fileContent"`
}

type Attachment struct {
	Id   string `json:"id"`
	Name string `json:"name"`
	File string `json:"file"`
}

type Destination struct {
	Id          string `json:"id"`
	Name        string `json:"name"`
	StateName   string `json:"stateName"`
	CountryName string `json:"countryName"`
	TimeZone    string `json:"timezone"`
	Latitude    string `json:"latitude"`
	Longitude   string `json:"longitude"`
}

type Participant struct {
	Name string `json:"name"`
}

type Cost struct {
	Value    float64 `json:"value"`
	Currency string  `json:"currency"`
}

type Transportation struct {
	Id                   string          `json:"id"`
	Type                 string          `json:"type"`
	Origin               string          `json:"origin"`
	Destination          string          `json:"destination"`
	Cost                 *Cost           `json:"cost"`
	Departure            types.DateTime  `json:"departure"`
	Arrival              types.DateTime  `json:"arrival"`
	DepartureTimezone    string          `json:"departureTimezone,omitempty"`
	ArrivalTimezone      string          `json:"arrivalTimezone,omitempty"`
	TimezoneSource       map[string]any  `json:"timezoneSource,omitempty"`
	Attachments          []*UploadedFile `json:"attachments"`
	AttachmentReferences []string        `json:"attachmentReferences"`
	Metadata             map[string]any  `json:"metadata"`
	Link                 string          `json:"link"`
	ExpenseId            string          `json:"expenseId"`
	Travellers           []string        `json:"travellers"`
	BookedBy             string          `json:"bookedBy,omitempty"`
}

type Lodging struct {
	Id                   string          `json:"id"`
	Type                 string          `json:"type"`
	Name                 string          `json:"name"`
	Address              string          `json:"address"`
	ConfirmationCode     string          `json:"confirmationCode"`
	Cost                 *Cost           `json:"cost"`
	StartDate            types.DateTime  `json:"startDate"`
	EndDate              types.DateTime  `json:"endDate"`
	Timezone             string          `json:"timezone,omitempty"`
	TimezoneSource       map[string]any  `json:"timezoneSource,omitempty"`
	Attachments          []*UploadedFile `json:"attachments"`
	AttachmentReferences []string        `json:"attachmentReferences"`
	Metadata             map[string]any  `json:"metadata"`
	Link                 string          `json:"link"`
	ExpenseId            string          `json:"expenseId"`
	Travellers           []string        `json:"travellers"`
	BookedBy             string          `json:"bookedBy,omitempty"`
}

type Activity struct {
	Id                   string          `json:"id"`
	Name                 string          `json:"name"`
	Description          string          `json:"description"`
	Address              string          `json:"address"`
	ConfirmationCode     string          `json:"confirmationCode"`
	Cost                 *Cost           `json:"cost"`
	StartDate            types.DateTime  `json:"startDate"`
	EndDate              types.DateTime  `json:"endDate"`
	Timezone             string          `json:"timezone,omitempty"`
	TimezoneSource       map[string]any  `json:"timezoneSource,omitempty"`
	Attachments          []*UploadedFile `json:"attachments"`
	AttachmentReferences []string        `json:"attachmentReferences"`
	Metadata             map[string]any  `json:"metadata"`
	Link                 string          `json:"link"`
	ExpenseId            string          `json:"expenseId"`
	Travellers           []string        `json:"travellers"`
	BookedBy             string          `json:"bookedBy,omitempty"`
}

type Expense struct {
	Id                   string         `json:"id"`
	Name                 string         `json:"name"`
	Cost                 *Cost          `json:"cost"`
	OccurredOn           types.DateTime `json:"occurredOn"`
	Notes                string         `json:"notes"`
	Category             string         `json:"category"`
	AttachmentReferences []string       `json:"attachmentReferences"`
	Splits               []ExpenseSplit `json:"splits"`
	PaidBy               string         `json:"paidBy,omitempty"`
}

// ExpenseSplit is one traveller's share of an expense.
type ExpenseSplit struct {
	TravellerId string  `json:"travellerId"`
	Amount      float64 `json:"amount"`
}

// ListItem is an entry of a trip's to-do, packing or idea list.
type ListItem struct {
	Id        string         `json:"id"`
	Kind      string         `json:"kind"`
	Name      string         `json:"name"`
	Done      bool           `json:"done"`
	Quantity  int            `json:"quantity,omitempty"`
	Traveller string         `json:"traveller,omitempty"`
	Due       types.DateTime `json:"due,omitzero"`
	Link      string         `json:"link,omitempty"`
	Notes     string         `json:"notes,omitempty"`
	Activity  string         `json:"activity,omitempty"`
	Position  float64        `json:"position"`
}

// JournalNote is what someone wrote about a day of a trip.
type JournalNote struct {
	Day    types.DateTime `json:"day"`
	Text   string         `json:"text"`
	Author string         `json:"author,omitempty"`
}

type Trip struct {
	Id                 string         `json:"id"`
	Name               string         `json:"name"`
	Description        string         `json:"description"`
	StartDate          types.DateTime `json:"startDate"`
	EndDate            types.DateTime `json:"endDate"`
	StartDay           types.DateTime `json:"startDay,omitzero"`
	EndDay             types.DateTime `json:"endDay,omitzero"`
	DaysSource         string         `json:"daysSource,omitempty"`
	Destinations       []Destination  `json:"destinations"`
	Participants       []Participant  `json:"participants"`
	CoverImage         *UploadedFile  `json:"coverImage"`
	CoverImageFileName string         `json:"coverImageFileName"`
	Notes              string         `json:"notes"`
	Budget             *Cost          `json:"budget"`
	Travellers         []string       `json:"travellers"`
}

type TravellerProfile struct {
	Id               string               `json:"id"`
	Email            string               `json:"email"`
	LegalName        string               `json:"legalName"`
	Passports        []passports.Passport `json:"passports"`
	AdditionalFields []map[string]any     `json:"additionalFields"`
	Attachments      []string             `json:"attachments"`

	// PassportId is read from archives exported before passports had their
	// own list, and never written.
	PassportId string `json:"passportId,omitempty"`
}

type ExportedTrip struct {
	Trip              *Trip               `json:"trip"`
	Transportations   []*Transportation   `json:"transportations"`
	Lodgings          []*Lodging          `json:"lodgings"`
	Activities        []*Activity         `json:"activities"`
	Expenses          []*Expense          `json:"expenses"`
	Attachments       []*Attachment       `json:"attachments"`
	TravellerProfiles []*TravellerProfile `json:"travellerProfiles"`
	ListItems         []*ListItem         `json:"listItems"`
	Journal           []*JournalNote      `json:"journal,omitempty"`
}

type Airport struct {
	Id         string `json:"id"`
	Name       string `json:"name"`
	Latitude   string `json:"latitude"`
	Longitude  string `json:"longitude"`
	Timezone   string `json:"timezone"`
	IataCode   string `json:"iataCode"`
	IsoCountry string `json:"isoCountry"`
}

type Airline struct {
	Id   string `json:"id"`
	Name string `json:"name"`
	Code string `json:"code"`
	Logo string `json:"logo,omitempty"`
}
