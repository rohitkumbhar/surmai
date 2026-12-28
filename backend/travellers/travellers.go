// Package travellers lets the administrators of an instance merge and delete
// traveller profiles, whoever owns them.
//
// A profile is referred to by relations (a trip's and a booking's travellers)
// and from inside JSON, where the database does not protect it (the shares of
// an expense). It also decides who may read a trip: a user whose email is on one
// of the trip's travellers can. Both a merge and a deletion are therefore worked
// out as a plan first, which says what changes and for whom, and the plan is
// carried out only if it is still the one the administrator was shown.
package travellers

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"sort"
	"strings"

	"backend/passports"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/router"
)

const (
	profilesCollection = "traveller_profiles"
	mergedCollection   = "merged_travellers"
	expensesCollection = "trip_expenses"
)

// Person is a user account, as far as an administrator needs to recognise it.
type Person struct {
	Id    string `json:"id"`
	Name  string `json:"name"`
	Email string `json:"email"`
}

// Item is anything that is referred to by name, such as a trip.
type Item struct {
	Id   string `json:"id"`
	Name string `json:"name"`
}

// Profile is a traveller profile as the administration screen lists it.
type Profile struct {
	Id               string               `json:"id"`
	LegalName        string               `json:"legalName"`
	Email            string               `json:"email"`
	Owner            *Person              `json:"owner"`
	Managers         []Person             `json:"managers"`
	Passports        []passports.Passport `json:"passports"`
	AdditionalFields []map[string]any     `json:"additionalFields"`
	Documents        int                  `json:"documents"`
	// The user account with the profile's email, who sees its trips
	Account *Person `json:"account"`
	// Trips is how many trips the traveller is on
	Trips   int    `json:"trips"`
	Created string `json:"created"`
}

// AccessChange is what a merge or a deletion changes for one user.
type AccessChange struct {
	User Person `json:"user"`
	// Profiles whose details the user could not see, and now can
	SeesProfiles []Item `json:"seesProfiles"`
	// The user becomes the owner, or a manager, of the kept profile
	BecomesOwner   bool   `json:"becomesOwner"`
	BecomesManager bool   `json:"becomesManager"`
	LosesProfile   bool   `json:"losesProfile"`
	GainsTrips     []Item `json:"gainsTrips"`
	LosesTrips     []Item `json:"losesTrips"`
}

func (c AccessChange) empty() bool {
	return len(c.SeesProfiles) == 0 && !c.BecomesOwner && !c.BecomesManager && !c.LosesProfile &&
		len(c.GainsTrips) == 0 && len(c.LosesTrips) == 0
}

// conflict is an error about the state of the data rather than the request.
func conflict(message string) error {
	return router.NewApiError(http.StatusConflict, message, nil)
}

// List returns every traveller profile on the instance, by name.
func List(app core.App) ([]Profile, error) {
	records := []*core.Record{}
	if err := app.RecordQuery(profilesCollection).All(&records); err != nil {
		return nil, err
	}
	sort.Slice(records, func(i, j int) bool {
		left, right := strings.ToLower(records[i].GetString("legalName")), strings.ToLower(records[j].GetString("legalName"))
		if left != right {
			return left < right
		}
		return records[i].Id < records[j].Id
	})
	return describeAll(app, records)
}

func describeAll(app core.App, records []*core.Record) ([]Profile, error) {
	people, err := loadPeople(app)
	if err != nil {
		return nil, err
	}

	var counts []struct {
		Id    string `db:"id"`
		Trips int    `db:"trips"`
	}
	err = app.DB().NewQuery("SELECT je.value AS id, COUNT(DISTINCT t.id) AS trips FROM {{trips}} t, " + eachOf("t.travellers") +
		" je GROUP BY je.value").All(&counts)
	if err != nil {
		return nil, err
	}
	trips := map[string]int{}
	for _, count := range counts {
		trips[count.Id] = count.Trips
	}

	profiles := make([]Profile, 0, len(records))
	for _, record := range records {
		profiles = append(profiles, describe(record, people, trips[record.Id]))
	}
	return profiles, nil
}

func describe(record *core.Record, people *people, trips int) Profile {
	profile := Profile{
		Id:               record.Id,
		LegalName:        record.GetString("legalName"),
		Email:            record.GetString("email"),
		Owner:            people.byId[record.GetString("ownerId")],
		Managers:         []Person{},
		Passports:        passportsOf(record),
		AdditionalFields: fieldsOf(record),
		Documents:        len(record.GetStringSlice("attachments")),
		Account:          people.byEmail[record.GetString("email")],
		Trips:            trips,
		Created:          record.GetString("created"),
	}
	for _, id := range record.GetStringSlice("managers") {
		if manager := people.byId[id]; manager != nil {
			profile.Managers = append(profile.Managers, *manager)
		}
	}
	return profile
}

func passportsOf(record *core.Record) []passports.Passport {
	list := []passports.Passport{}
	_ = record.UnmarshalJSONField("passports", &list)
	if list == nil {
		list = []passports.Passport{}
	}
	return list
}

func fieldsOf(record *core.Record) []map[string]any {
	fields := []map[string]any{}
	_ = record.UnmarshalJSONField("additionalFields", &fields)
	if fields == nil {
		fields = []map[string]any{}
	}
	return fields
}

// people holds the instance's users. Emails are matched exactly, as the API
// rules that let a traveller read their trips do.
type people struct {
	byId    map[string]*Person
	byEmail map[string]*Person
}

func loadPeople(app core.App) (*people, error) {
	var rows []Person
	if err := app.DB().Select("id", "name", "email").From("users").All(&rows); err != nil {
		return nil, err
	}
	found := &people{byId: map[string]*Person{}, byEmail: map[string]*Person{}}
	for i := range rows {
		found.byId[rows[i].Id] = &rows[i]
		if rows[i].Email != "" {
			found.byEmail[rows[i].Email] = &rows[i]
		}
	}
	return found, nil
}

// findProfile returns a profile, or the error to answer with when it is gone.
func findProfile(app core.App, id string) (*core.Record, error) {
	record, err := app.FindRecordById(profilesCollection, id)
	if err != nil {
		return nil, router.NewNotFoundError("That traveler profile no longer exists.", err)
	}
	return record, nil
}

// readers returns the ids of the users who can read a profile: its owner, its
// managers and the user with its email.
func (p *people) readers(ownerId string, managers []string, email string) map[string]bool {
	found := map[string]bool{}
	for _, id := range append([]string{ownerId}, managers...) {
		if p.byId[id] != nil {
			found[id] = true
		}
	}
	if account := p.byEmail[email]; account != nil {
		found[account.Id] = true
	}
	return found
}

func (p *people) readersOf(profile *core.Record) map[string]bool {
	return p.readers(profile.GetString("ownerId"), profile.GetStringSlice("managers"), profile.GetString("email"))
}

// accessChanges collects what changes for each user.
type accessChanges struct {
	people  *people
	changes map[string]*AccessChange
}

func (a *accessChanges) of(userId string) *AccessChange {
	if a.changes[userId] == nil {
		a.changes[userId] = &AccessChange{
			User: *a.people.byId[userId], SeesProfiles: []Item{}, GainsTrips: []Item{}, LosesTrips: []Item{},
		}
	}
	return a.changes[userId]
}

// trips records who can read a trip only before, or only after, its travellers
// change. emailsOf gives the emails of the given travellers.
func (a *accessChanges) trip(trip *core.Record, before, after []string, emailOf map[string]string) {
	members := map[string]bool{trip.GetString("ownerId"): true}
	for _, id := range trip.GetStringSlice("collaborators") {
		members[id] = true
	}
	// Only the profiles in emailOf are being changed; anyone else on the trip
	// is there both before and after, and no two profiles share an email.
	accounts := func(ids []string) map[string]bool {
		found := map[string]bool{}
		for _, id := range ids {
			if account := a.people.byEmail[emailOf[id]]; account != nil && !members[account.Id] {
				found[account.Id] = true
			}
		}
		return found
	}
	item := Item{Id: trip.Id, Name: trip.GetString("name")}
	could, can := accounts(before), accounts(after)
	for id := range can {
		if !could[id] {
			change := a.of(id)
			change.GainsTrips = append(change.GainsTrips, item)
		}
	}
	for id := range could {
		if !can[id] {
			change := a.of(id)
			change.LosesTrips = append(change.LosesTrips, item)
		}
	}
}

func (a *accessChanges) list() []AccessChange {
	list := []AccessChange{}
	for _, change := range a.changes {
		if !change.empty() {
			list = append(list, *change)
		}
	}
	sort.Slice(list, func(i, j int) bool {
		left, right := strings.ToLower(list[i].User.Name), strings.ToLower(list[j].User.Name)
		if left != right {
			return left < right
		}
		return list[i].User.Id < list[j].User.Id
	})
	return list
}

// versionOf identifies a plan by what it says.
func versionOf(plan any) (string, error) {
	encoded, err := json.Marshal(plan)
	if err != nil {
		return "", err
	}
	sum := sha256.Sum256(encoded)
	return hex.EncodeToString(sum[:]), nil
}

var errPlanChanged = conflict("Something changed since this was shown. Look at it again before you confirm.")

// eachOf is the SQL to go through the ids in a relation column, whether it
// holds a list or a single id.
func eachOf(column string) string {
	return fmt.Sprintf("json_each(CASE WHEN json_valid(%[1]s) AND json_type(%[1]s) = 'array' THEN %[1]s ELSE json_array(%[1]s) END)", column)
}

// reference is a record that refers to one of the profiles through a relation.
type reference struct {
	record *core.Record
	field  *core.RelationField
}

// references holds everything that refers to a set of profiles.
type references struct {
	relations []reference
	expenses  []expenseShares
	// the trips all of those belong to, in order of their name
	trips []*core.Record
}

// bookings counts the bookings that name the profiles. An entry of a trip's
// lists is not one, and neither is an expense.
func (r *references) bookings() int {
	seen := map[string]bool{}
	for _, ref := range r.relations {
		if name := ref.record.Collection().Name; name != "trips" && name != "trip_list_items" && name != expensesCollection {
			seen[ref.record.Id] = true
		}
	}
	return len(seen)
}

// expenseCount counts the expenses the profiles have a share in or paid for.
func (r *references) expenseCount() int {
	seen := map[string]bool{}
	for _, entry := range r.expenses {
		seen[entry.expense.Id] = true
	}
	for _, ref := range r.relations {
		if ref.record.Collection().Name == expensesCollection {
			seen[ref.record.Id] = true
		}
	}
	return len(seen)
}

// findReferences looks for the profiles in every relation to traveller
// profiles there is, rather than in a list kept here, so that a relation added
// later is not forgotten, and in the shares of expenses.
func findReferences(app core.App, ids []string) (*references, error) {
	found := &references{}
	tripIds := map[string]bool{}

	profiles, err := app.FindCollectionByNameOrId(profilesCollection)
	if err != nil {
		return nil, err
	}
	referring, err := app.FindCollectionReferences(profiles)
	if err != nil {
		return nil, err
	}
	for collection, fields := range referring {
		if collection.Name == mergedCollection || collection.IsView() {
			continue
		}
		for _, field := range fields {
			relation, ok := field.(*core.RelationField)
			if !ok {
				continue
			}
			records := []*core.Record{}
			err := app.RecordQuery(collection).AndWhere(dbx.Exists(dbx.NewExp(
				"SELECT 1 FROM "+eachOf("[["+collection.Name+"."+relation.Name+"]]")+" je WHERE je.value IN ("+placeholders(ids)+")",
				params(ids),
			))).All(&records)
			if err != nil {
				return nil, err
			}
			for _, record := range records {
				found.relations = append(found.relations, reference{record: record, field: relation})
				if collection.Name == "trips" {
					tripIds[record.Id] = true
				} else if tripId := record.GetString("trip"); tripId != "" {
					tripIds[tripId] = true
				}
			}
		}
	}

	if found.expenses, err = findShares(app, ids); err != nil {
		return nil, err
	}
	for _, shares := range found.expenses {
		tripIds[shares.expense.GetString("trip")] = true
	}

	all := make([]string, 0, len(tripIds))
	for id := range tripIds {
		all = append(all, id)
	}
	if found.trips, err = app.FindRecordsByIds("trips", all); err != nil {
		return nil, err
	}
	sort.Slice(found.trips, func(i, j int) bool {
		left, right := found.trips[i], found.trips[j]
		if l, r := left.GetString("name"), right.GetString("name"); l != r {
			return l < r
		}
		return left.Id < right.Id
	})
	return found, nil
}

// tripItems lists the trips by name.
func (r *references) tripItems() []Item {
	items := make([]Item, 0, len(r.trips))
	for _, trip := range r.trips {
		items = append(items, Item{Id: trip.Id, Name: trip.GetString("name")})
	}
	return items
}

// repoint replaces profiles in every relation, or takes them out when they are
// replaced by nothing. It writes only the column with the reference: nobody
// edited the trip or booking, so the hooks that work out its days and time
// zones, and its updated time, are left alone, and a record that would no
// longer pass validation does not get in the way.
func (r *references) repoint(app core.App, to map[string]string) error {
	for _, ref := range r.relations {
		ids := replaceIds(ref.record.GetStringSlice(ref.field.Name), to)
		var value any = ""
		if ref.field.IsMultiple() {
			encoded, err := json.Marshal(ids)
			if err != nil {
				return err
			}
			value = string(encoded)
		} else if len(ids) > 0 {
			value = ids[0]
		}
		if err := setColumn(app, ref.record, ref.field.Name, value); err != nil {
			return err
		}
	}
	return nil
}

func setColumn(app core.App, record *core.Record, column string, value any) error {
	_, err := app.DB().Update(record.Collection().Name, dbx.Params{column: value}, dbx.HashExp{"id": record.Id}).Execute()
	return err
}

// replaceIds replaces ids, keeping their order and naming each only once. An id
// replaced by "" is taken out.
func replaceIds(ids []string, to map[string]string) []string {
	replaced := make([]string, 0, len(ids))
	seen := map[string]bool{}
	for _, id := range ids {
		if other, ok := to[id]; ok {
			id = other
		}
		if id != "" && !seen[id] {
			seen[id] = true
			replaced = append(replaced, id)
		}
	}
	return replaced
}

func placeholders(ids []string) string {
	names := make([]string, len(ids))
	for i := range ids {
		names[i] = fmt.Sprintf("{:profile%d}", i)
	}
	return strings.Join(names, ", ")
}

func params(ids []string) dbx.Params {
	values := dbx.Params{}
	for i, id := range ids {
		values[fmt.Sprintf("profile%d", i)] = id
	}
	return values
}

// asApiError makes sure the caller gets an answer it can show.
func asApiError(err error) error {
	var known *router.ApiError
	if err == nil || errors.As(err, &known) {
		return err
	}
	return router.NewInternalServerError("The traveler profiles could not be changed. Nothing was saved.", err)
}
