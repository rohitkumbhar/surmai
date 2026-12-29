package migrations_test

import (
	"fmt"
	"net/http"
	"testing"
)

func records(collection string) string {
	return "/api/collections/" + collection + "/records"
}

func TestTravellerProfileAccessRules(t *testing.T) {
	// When the traveller signed up, they became the owner of the profile the
	// owner had created for them, and the owner became a manager.
	readers := []actor{owner, traveller, superuser}
	base := records("traveller_profiles")

	expectation{
		allowed:       readers,
		allowedStatus: 200,
		allowedBody:   []string{`"totalItems":1`},
		deniedStatus:  listFiltered,
		deniedBody:    []string{`"totalItems":0`},
	}.run(t, request{name: "list", method: http.MethodGet, url: base + "?filter=" + filter("id", profileId)})

	expectation{
		allowed:       readers,
		allowedStatus: 200,
		allowedBody:   []string{profileId, `"managers":[{`},
		deniedStatus:  notFound,
	}.run(t, request{name: "view", method: http.MethodGet, url: base + "/" + profileId})

	expectation{
		allowed:       readers,
		allowedStatus: 200,
		allowedBody:   []string{`"legalName":"Renamed"`},
		deniedStatus:  notFound,
	}.run(t, request{name: "update", method: http.MethodPatch, url: base + "/" + profileId, body: `{"legalName":"Renamed"}`})

	// managers can edit but not delete
	expectation{
		allowed:       []actor{traveller, superuser},
		allowedStatus: 204,
		deniedStatus:  notFound,
	}.run(t, request{name: "delete", method: http.MethodDelete, url: base + "/" + profileId})

	expectation{
		allowed:       []actor{owner, superuser},
		allowedStatus: 200,
		allowedBody:   []string{kidProfileId},
		deniedStatus:  notFound,
	}.run(t, request{name: "view profile without a user", method: http.MethodGet, url: base + "/" + kidProfileId})

	expectation{
		allowed:       []actor{owner, collaborator, traveller, stranger, superuser},
		allowedStatus: 200,
		allowedBody:   []string{`"legalName":"New Person"`},
		deniedStatus:  map[actor]int{anonymous: 400},
	}.run(t, request{
		name: "create", method: http.MethodPost, url: base,
		body: fmt.Sprintf(`{"email":"new@example.com","legalName":"New Person","ownerId":%q}`, strangerId),
	})
}

func TestOnlyProfileOwnerCanChangeManagers(t *testing.T) {
	url := records("traveller_profiles") + "/" + profileId

	// the owner is a manager of the traveller's profile
	testScenario(t, request{name: "manager removes managers", method: http.MethodPatch, url: url, body: `{"managers":[]}`},
		owner, 400, nil)
	testScenario(t, request{
		name: "manager adds a manager", method: http.MethodPatch, url: url,
		body: `{"addManagerEmails":["collaborator@example.com"]}`,
	}, owner, 400, nil)

	testScenario(t, request{
		name: "profile owner adds a manager", method: http.MethodPatch, url: url,
		body: `{"addManagerEmails":["collaborator@example.com"]}`,
	}, traveller, 200, []string{`"managers":["` + ownerId + `","` + collaboratorId + `"]`})

	testScenario(t, request{
		name: "profile owner adds an unknown manager", method: http.MethodPatch, url: url,
		body: `{"addManagerEmails":["nobody@example.com"]}`,
	}, traveller, 400, nil)

	testScenario(t, request{name: "profile owner removes managers", method: http.MethodPatch, url: url, body: `{"managers":[]}`},
		traveller, 200, []string{`"managers":[]`})
	testScenario(t, request{
		name: "profile owner replaces a manager in one save", method: http.MethodPatch, url: url,
		body: `{"managers":[],"addManagerEmails":["collaborator@example.com"]}`,
	}, traveller, 200, []string{`"managers":["` + collaboratorId + `"]`})

	for _, modifier := range []string{"managers-", "managers+", "+managers"} {
		body := fmt.Sprintf(`{%q:%q}`, modifier, ownerId)
		testScenario(t, request{name: "manager changes managers with " + modifier, method: http.MethodPatch, url: url, body: body},
			owner, 400, nil)
	}
}

// The owner field says who controls a profile and the email says who may read
// it, so a manager must not be able to change either.
func TestOnlyProfileOwnerCanChangeOwnerOrEmail(t *testing.T) {
	url := records("traveller_profiles") + "/" + profileId
	patch := func(name, body string) request {
		return request{name: name, method: http.MethodPatch, url: url, body: body}
	}

	// the owner is a manager of the traveller's profile
	testScenario(t, patch("manager takes ownership", fmt.Sprintf(`{"ownerId":%q}`, ownerId)), owner, 400, nil)
	testScenario(t, patch("manager takes ownership with a modifier", fmt.Sprintf(`{"ownerId+":%q}`, ownerId)), owner, 400, nil)
	testScenario(t, patch("manager changes the email", `{"email":"stranger@example.com"}`), owner, 400, nil)

	// the app sends the email back with every save
	testScenario(t, patch("manager saves with the email unchanged", `{"email":"traveller@example.com","legalName":"Renamed"}`),
		owner, 200, []string{`"legalName":"Renamed"`})

	testScenario(t, patch("profile owner changes the email", `{"email":"moved@example.com"}`),
		traveller, 200, []string{`"email":"moved@example.com"`})
	testScenario(t, patch("profile owner hands over the profile", fmt.Sprintf(`{"ownerId":%q}`, ownerId)),
		traveller, 200, []string{`"ownerId":"` + ownerId + `"`})
	testScenario(t, patch("superuser reassigns the profile", fmt.Sprintf(`{"ownerId":%q}`, strangerId)),
		superuser, 200, []string{`"ownerId":"` + strangerId + `"`})
}

func TestNotificationAccessRules(t *testing.T) {
	base := records("notifications")

	expectation{
		allowed:       []actor{owner, superuser},
		allowedStatus: 200,
		allowedBody:   []string{`"totalItems":1`},
		deniedStatus:  listFiltered,
		deniedBody:    []string{`"totalItems":0`},
	}.run(t, request{name: "list", method: http.MethodGet, url: base + "?filter=" + filter("id", notificationId)})

	expectation{
		allowed:       []actor{owner, superuser},
		allowedStatus: 200,
		allowedBody:   []string{`"read":true`},
		deniedStatus:  notFound,
	}.run(t, request{name: "mark as read", method: http.MethodPatch, url: base + "/" + notificationId, body: `{"read":true}`})

	expectation{
		allowed:       []actor{owner, superuser},
		allowedStatus: 200,
		allowedBody:   []string{`"subject":"Note to self"`},
		deniedStatus:  createDenied,
	}.run(t, request{
		name: "create for the owner", method: http.MethodPost, url: base,
		body: fmt.Sprintf(`{"userId":%q,"subject":"Note to self"}`, ownerId),
	})
}

// Update rules are checked against the stored record, so the recipient needs its
// own guard. Without it anyone could write a notification into another inbox.
func TestNotificationCannotBeReaddressed(t *testing.T) {
	url := records("notifications") + "/" + notificationId
	patch := func(name, body string) request {
		return request{name: name, method: http.MethodPatch, url: url, body: body}
	}

	testScenario(t, patch("recipient re-addresses it", fmt.Sprintf(`{"userId":%q}`, strangerId)), owner, 404, nil)
	testScenario(t, patch("recipient re-addresses it with a modifier", fmt.Sprintf(`{"userId+":%q}`, strangerId)), owner, 404, nil)

	testScenario(t, patch("recipient sends the same userId", fmt.Sprintf(`{"userId":%q,"read":true}`, ownerId)),
		owner, 200, []string{`"read":true`})
}

func TestUserAccessRules(t *testing.T) {
	base := records("users")

	expectation{
		allowed:       []actor{owner, superuser},
		allowedStatus: 200,
		allowedBody:   []string{ownerId},
		deniedStatus:  notFound,
	}.run(t, request{name: "view", method: http.MethodGet, url: base + "/" + ownerId})

	expectation{
		allowed:       []actor{owner, superuser},
		allowedStatus: 200,
		allowedBody:   []string{`"name":"Renamed"`},
		deniedStatus:  notFound,
	}.run(t, request{name: "update", method: http.MethodPatch, url: base + "/" + ownerId, body: `{"name":"Renamed"}`})

	expectation{
		allowed:       []actor{superuser},
		allowedStatus: 200,
		allowedBody:   []string{ownerId, strangerId},
		deniedStatus:  superuserOnly,
	}.run(t, request{name: "list", method: http.MethodGet, url: base})
}

func TestSuperuserOnlyCollections(t *testing.T) {
	for _, collection := range []string{"surmai_settings", "account_invitations", "push_devices", "flight_checks", "airtrail_accounts", "airtrail_flights"} {
		t.Run(collection, func(t *testing.T) {
			expectation{
				allowed:       []actor{superuser},
				allowedStatus: 200,
				allowedBody:   []string{`"items":`},
				deniedStatus:  superuserOnly,
			}.run(t, request{name: "list", method: http.MethodGet, url: records(collection)})
		})
	}
}

func TestReferenceDataRules(t *testing.T) {
	for _, collection := range []string{"airports", "places", "airlines", "currency_conversions"} {
		t.Run(collection, func(t *testing.T) {
			expectation{
				allowed:       allActors,
				allowedStatus: 200,
				allowedBody:   []string{`"items":`},
			}.run(t, request{name: "list", method: http.MethodGet, url: records(collection)})

			expectation{
				allowed:       []actor{superuser},
				allowedStatus: 400, // allowed, but the empty body fails validation
				deniedStatus:  superuserOnly,
			}.run(t, request{name: "create", method: http.MethodPost, url: records(collection), body: `{}`})
		})
	}
}

func TestAnnouncementRules(t *testing.T) {
	signedIn := []actor{owner, collaborator, traveller, stranger, superuser}

	expectation{
		allowed:       signedIn,
		allowedStatus: 200,
		allowedBody:   []string{`"totalItems":1`, announcementId},
		deniedStatus:  map[actor]int{anonymous: 200},
		deniedBody:    []string{`"totalItems":0`},
	}.run(t, request{name: "list", method: http.MethodGet, url: records("announcements")})

	expectation{
		allowed:       []actor{superuser},
		allowedStatus: 200,
		allowedBody:   []string{`"subject":"Maintenance"`},
		deniedStatus:  superuserOnly,
	}.run(t, request{name: "create", method: http.MethodPost, url: records("announcements"), body: `{"subject":"Maintenance"}`})
}

func TestInvitationAccessRules(t *testing.T) {
	base := records("invitations")

	// only the recipient sees an invitation here. Who may edit the trip sees
	// the open ones through /api/surmai/trip/{tripId}/invitations
	expectation{
		allowed:       []actor{stranger, superuser},
		allowedStatus: 200,
		allowedBody:   []string{`"totalItems":1`},
		deniedStatus:  listFiltered,
		deniedBody:    []string{`"totalItems":0`},
	}.run(t, request{name: "list", method: http.MethodGet, url: base + "?filter=" + filter("id", invitationId)})

	expectation{
		allowed:       []actor{stranger, superuser},
		allowedStatus: 200,
		allowedBody:   []string{invitationId},
		deniedStatus:  notFound,
	}.run(t, request{name: "view", method: http.MethodGet, url: base + "/" + invitationId})

	expectation{
		allowed:       []actor{superuser},
		allowedStatus: 204,
		deniedStatus:  superuserOnly,
	}.run(t, request{name: "delete", method: http.MethodDelete, url: base + "/" + invitationId})
}
