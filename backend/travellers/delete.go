package travellers

import (
	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// DeletePlan is what deleting a profile does.
type DeletePlan struct {
	Version  string  `json:"version"`
	Profile  Profile `json:"profile"`
	Trips    []Item  `json:"trips"`
	Bookings int     `json:"bookings"`
	// Expenses in which the traveller has a share. Without them it could not be
	// told who owes what, so the profile cannot be deleted while there are any.
	Shares []ExpenseItem  `json:"shares"`
	Access []AccessChange `json:"access"`
}

// PlanDelete works out what deleting a profile does.
func PlanDelete(app core.App, id string) (*DeletePlan, error) {
	plan, _, _, err := planDelete(app, id)
	return plan, asApiError(err)
}

func planDelete(app core.App, id string) (*DeletePlan, *core.Record, *references, error) {
	profile, err := findProfile(app, id)
	if err != nil {
		return nil, nil, nil, err
	}
	people, err := loadPeople(app)
	if err != nil {
		return nil, nil, nil, err
	}
	described, err := describeAll(app, []*core.Record{profile})
	if err != nil {
		return nil, nil, nil, err
	}
	found, err := findReferences(app, []string{id})
	if err != nil {
		return nil, nil, nil, err
	}

	// A share of nothing can go: the others still add up to the same
	owing := []expenseShares{}
	for _, entry := range found.expenses {
		for _, share := range entry.shares {
			if share[travellerKey] == id && amountOf(share) != 0 {
				owing = append(owing, entry)
				break
			}
		}
	}

	access := accessChanges{people: people, changes: map[string]*AccessChange{}}
	for userId := range people.readersOf(profile) {
		access.of(userId).LosesProfile = true
	}
	for _, trip := range found.trips {
		travellers := trip.GetStringSlice("travellers")
		access.trip(trip, travellers, replaceIds(travellers, map[string]string{id: ""}),
			map[string]string{id: profile.GetString("email")})
	}

	plan := &DeletePlan{
		Profile:  described[0],
		Trips:    found.tripItems(),
		Bookings: found.bookings(),
		Shares:   expenseItems(owing, found.trips),
		Access:   access.list(),
	}
	plan.Version, err = versionOf(plan)
	return plan, profile, found, err
}

// Delete removes a profile, and takes it off the trips and bookings it is on,
// in one transaction. version is that of the plan the administrator confirmed.
func Delete(app core.App, id, version string) error {
	err := app.RunInTransaction(func(txApp core.App) error {
		plan, profile, found, err := planDelete(txApp, id)
		if err != nil {
			return err
		}
		if len(plan.Shares) > 0 {
			return conflict("This traveler has a share in an expense. Merge the profile into another one, or change how the expense is split first.")
		}
		if plan.Version != version {
			return errPlanChanged
		}
		nobody := map[string]string{id: ""}
		if err := found.repoint(txApp, nobody); err != nil {
			return err
		}
		if err := found.repointShares(txApp, nobody); err != nil {
			return err
		}
		return txApp.Delete(profile)
	})
	if err != nil {
		return asApiError(err)
	}

	app.Logger().Info("Deleted a traveller profile", "id", id)
	return nil
}
