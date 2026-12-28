package travellers

import (
	"fmt"
	"slices"

	"backend/passports"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/filesystem"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/router"
)

// How many profiles can be merged into another at once.
const maxMerged = 20

// MergePlan is what merging profiles does.
type MergePlan struct {
	// Version identifies this plan. Merging needs it, so that nothing happens
	// that was not shown.
	Version string    `json:"version"`
	Keep    Profile   `json:"keep"`
	Remove  []Profile `json:"remove"`
	// Result is the kept profile once the others are part of it. Its name and
	// email stay as they are; the others' are in Remove.
	Result Profile `json:"result"`
	// Documents that are listed on a profile but missing from the storage
	MissingDocuments []string `json:"missingDocuments"`
	Trips            []Item   `json:"trips"`
	Bookings         int      `json:"bookings"`
	Expenses         int      `json:"expenses"`
	// Expenses in which two of the profiles had a share, which become one
	CombinedShares int            `json:"combinedShares"`
	Access         []AccessChange `json:"access"`
}

type merge struct {
	plan       MergePlan
	keep       *core.Record
	remove     []*core.Record
	ownerId    string
	managers   []string
	references *references
}

// into maps the merged profiles to the kept one.
func (m *merge) into() map[string]string {
	to := map[string]string{}
	for _, profile := range m.remove {
		to[profile.Id] = m.keep.Id
	}
	return to
}

// PlanMerge works out what merging the removed profiles into the kept one does.
func PlanMerge(app core.App, keepId string, removeIds []string) (*MergePlan, error) {
	merge, err := planMerge(app, keepId, removeIds)
	if err != nil {
		return nil, asApiError(err)
	}
	return &merge.plan, nil
}

func planMerge(app core.App, keepId string, removeIds []string) (*merge, error) {
	if keepId == "" || len(removeIds) == 0 {
		return nil, router.NewBadRequestError("Choose the profile to keep and at least one to merge into it.", nil)
	}
	if len(removeIds) > maxMerged {
		return nil, router.NewBadRequestError(fmt.Sprintf("Merge at most %d profiles at a time.", maxMerged), nil)
	}

	m := &merge{}
	var err error
	if m.keep, err = findProfile(app, keepId); err != nil {
		return nil, err
	}
	seen := map[string]bool{keepId: true}
	for _, id := range removeIds {
		if seen[id] {
			return nil, router.NewBadRequestError("Each profile can be chosen only once.", nil)
		}
		seen[id] = true
		profile, err := findProfile(app, id)
		if err != nil {
			return nil, err
		}
		m.remove = append(m.remove, profile)
	}
	all := append([]*core.Record{m.keep}, m.remove...)

	people, err := loadPeople(app)
	if err != nil {
		return nil, err
	}
	described, err := describeAll(app, all)
	if err != nil {
		return nil, err
	}
	m.plan.Keep, m.plan.Remove = described[0], described[1:]

	// Who controls it: the kept profile's owner. The owners and managers of the
	// others become managers, or the traveller would vanish from their trips.
	for _, profile := range all {
		if m.ownerId == "" && people.byId[profile.GetString("ownerId")] != nil {
			m.ownerId = profile.GetString("ownerId")
		}
	}
	for _, profile := range all {
		for _, id := range append(profile.GetStringSlice("managers"), profile.GetString("ownerId")) {
			if people.byId[id] != nil && id != m.ownerId && !slices.Contains(m.managers, id) {
				m.managers = append(m.managers, id)
			}
		}
	}

	if m.references, err = findReferences(app, removeIds); err != nil {
		return nil, err
	}
	m.plan.Trips = m.references.tripItems()
	m.plan.Bookings = m.references.bookings()
	m.plan.Expenses = m.references.expenseCount()
	for _, entry := range m.references.expenses {
		if shares, _ := redirectShares(entry.shares, m.into()); len(shares) < len(entry.shares) {
			m.plan.CombinedShares++
		}
	}

	m.plan.Result = m.plan.Keep
	m.plan.Result.Owner = people.byId[m.ownerId]
	m.plan.Result.Managers = []Person{}
	for _, id := range m.managers {
		m.plan.Result.Managers = append(m.plan.Result.Managers, *people.byId[id])
	}
	for i, profile := range m.remove {
		m.plan.Result.Passports = combinePassports(m.plan.Result.Passports, m.plan.Remove[i].Passports, profile.Id)
		m.plan.Result.AdditionalFields = combineFields(m.plan.Result.AdditionalFields, m.plan.Remove[i].AdditionalFields)
	}
	if err := m.planDocuments(app); err != nil {
		return nil, err
	}
	m.planAccess(people)

	m.plan.Version, err = versionOf(m.plan)
	return m, err
}

func (m *merge) planDocuments(app core.App) error {
	m.plan.MissingDocuments = []string{}
	files, err := app.NewFilesystem()
	if err != nil {
		return err
	}
	defer files.Close()
	for _, profile := range m.remove {
		for _, name := range profile.GetStringSlice("attachments") {
			exists, err := files.Exists(profile.BaseFilesPath() + "/" + name)
			if err != nil {
				return err
			}
			if exists {
				m.plan.Result.Documents++
			} else {
				m.plan.MissingDocuments = append(m.plan.MissingDocuments, name)
			}
		}
	}
	field, _ := m.keep.Collection().Fields.GetByName("attachments").(*core.FileField)
	if field != nil && field.MaxSelect > 0 && m.plan.Result.Documents > field.MaxSelect {
		return conflict(fmt.Sprintf("Together these profiles have %d documents, and a profile holds at most %d.",
			m.plan.Result.Documents, field.MaxSelect))
	}
	return nil
}

func (m *merge) planAccess(people *people) {
	access := accessChanges{people: people, changes: map[string]*AccessChange{}}

	after := people.readers(m.ownerId, m.managers, m.keep.GetString("email"))
	emailOf := map[string]string{}
	for _, profile := range append([]*core.Record{m.keep}, m.remove...) {
		emailOf[profile.Id] = profile.GetString("email")
		before := people.readersOf(profile)
		for id := range after {
			if !before[id] {
				change := access.of(id)
				// Duplicates often have the same name, so the email tells them apart
				change.SeesProfiles = append(change.SeesProfiles, Item{
					Id: profile.Id, Name: profile.GetString("legalName") + " (" + profile.GetString("email") + ")",
				})
			}
		}
		for id := range before {
			if !after[id] {
				access.of(id).LosesProfile = true
			}
		}
	}
	if m.ownerId != "" && m.ownerId != m.keep.GetString("ownerId") {
		access.of(m.ownerId).BecomesOwner = true
	}
	for _, id := range m.managers {
		if id != m.keep.GetString("ownerId") && !slices.Contains(m.keep.GetStringSlice("managers"), id) {
			access.of(id).BecomesManager = true
		}
	}

	for _, trip := range m.references.trips {
		travellers := trip.GetStringSlice("travellers")
		access.trip(trip, travellers, replaceIds(travellers, m.into()), emailOf)
	}
	m.plan.Access = access.list()
}

// Merge makes the removed profiles part of the kept one, in one transaction:
// everything that referred to them refers to the kept profile, which gets their
// passports, other ID numbers, documents, owners and managers. version is that
// of the plan the administrator confirmed.
func Merge(app core.App, keepId string, removeIds []string, version string) (*MergePlan, error) {
	var done *merge
	err := app.RunInTransaction(func(txApp core.App) error {
		m, err := planMerge(txApp, keepId, removeIds)
		if err != nil {
			return err
		}
		if m.plan.Version != version {
			return errPlanChanged
		}
		done = m
		return m.apply(txApp)
	})
	if err != nil {
		return nil, asApiError(err)
	}

	app.Logger().Info("Merged traveller profiles", "kept", keepId, "removed", removeIds)
	return &done.plan, nil
}

func (m *merge) apply(app core.App) error {
	files, err := app.NewFilesystem()
	if err != nil {
		return err
	}
	// Open until the kept profile is saved, which is when the documents are copied
	defer files.Close()

	documents := []any{}
	for _, name := range m.keep.GetStringSlice("attachments") {
		documents = append(documents, name)
	}
	for _, profile := range m.remove {
		for _, name := range profile.GetStringSlice("attachments") {
			if slices.Contains(m.plan.MissingDocuments, name) {
				continue
			}
			var file *filesystem.File
			if file, err = files.GetReuploadableFile(profile.BaseFilesPath()+"/"+name, false); err != nil {
				return err
			}
			documents = append(documents, file)
		}
	}

	m.keep.Set("ownerId", m.ownerId)
	m.keep.Set("managers", m.managers)
	setList(m.keep, "passports", m.plan.Result.Passports)
	setList(m.keep, "additionalFields", m.plan.Result.AdditionalFields)
	m.keep.Set("attachments", documents)
	if err := app.Save(m.keep); err != nil {
		return err
	}

	if err := m.references.repoint(app, m.into()); err != nil {
		return err
	}
	if err := m.references.repointShares(app, m.into()); err != nil {
		return err
	}

	merged, err := app.FindCollectionByNameOrId(mergedCollection)
	if err != nil {
		return err
	}
	for _, profile := range m.remove {
		// What was merged into this profile earlier now belongs to the kept one.
		// This has to come first, because these go with the profile.
		_, err := app.DB().Update(mergedCollection, dbx.Params{"profile": m.keep.Id}, dbx.HashExp{"profile": profile.Id}).Execute()
		if err != nil {
			return err
		}
		entry := core.NewRecord(merged)
		entry.Set("removedId", profile.Id)
		entry.Set("profile", m.keep.Id)
		if err := app.Save(entry); err != nil {
			return err
		}
		if err := app.Delete(profile); err != nil {
			return err
		}
	}
	return nil
}

// setList leaves a field that never had anything as it was.
func setList[T passports.Passport | map[string]any](record *core.Record, field string, list []T) {
	if len(list) > 0 {
		record.Set(field, list)
	}
}
