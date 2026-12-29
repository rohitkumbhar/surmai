// Package notices tells people about things that happened: an invitation, the
// result of an email import, an announcement. Each notice is a record in the
// notifications collection, which the bell in the app shows. When the
// administrator allows it, saving one also sends it to the devices its user
// turned notifications on for (see push.go).
package notices

import (
	"backend/settings"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/types"
)

const collectionName = "notifications"

// What a notice is about. The app and its service worker have the words for
// each kind in every language, as notice_<kind> and notice_<kind>_text.
const (
	Announcement       = "announcement"
	Invitation         = "invitation"
	InvitationAccepted = "invitation_accepted"
	InvitationDeclined = "invitation_declined"
	BookingsImported   = "bookings_imported"
	BookingsUnmatched  = "bookings_unmatched"
	BookingsUnsaved    = "bookings_unsaved"
	ImportFailed       = "import_failed"
	ImportEmpty        = "import_empty"
	DatasetsFailed     = "datasets_failed"

	FlightDelayed         = "flight_delayed"
	FlightOnTime          = "flight_on_time"
	FlightGate            = "flight_gate"
	FlightGateChanged     = "flight_gate_changed"
	FlightTerminalChanged = "flight_terminal_changed"
	FlightCancelled       = "flight_cancelled"
	FlightReinstated      = "flight_reinstated"
	FlightDiverted        = "flight_diverted"
	FlightBaggage         = "flight_baggage"
)

// Groups are what a person can turn off for a device.
const (
	GroupAnnouncements = "announcements"
	GroupInvitations   = "invitations"
	GroupImports       = "imports"
	GroupFlights       = "flights"
)

var groups = map[string]string{
	Announcement:       GroupAnnouncements,
	Invitation:         GroupInvitations,
	InvitationAccepted: GroupInvitations,
	InvitationDeclined: GroupInvitations,
	BookingsImported:   GroupImports,
	BookingsUnmatched:  GroupImports,
	BookingsUnsaved:    GroupImports,
	ImportFailed:       GroupImports,
	ImportEmpty:        GroupImports,
	DatasetsFailed:     GroupAnnouncements,

	FlightDelayed:         GroupFlights,
	FlightOnTime:          GroupFlights,
	FlightGate:            GroupFlights,
	FlightGateChanged:     GroupFlights,
	FlightTerminalChanged: GroupFlights,
	FlightCancelled:       GroupFlights,
	FlightReinstated:      GroupFlights,
	FlightDiverted:        GroupFlights,
	FlightBaggage:         GroupFlights,
}

// EmailSubject is the one value in a notice's data that never leaves for a
// device: the subject of a booking email often has a confirmation code in it,
// and a notification shows on a locked screen.
const EmailSubject = "email"

// Parts is the name in a notice's data for what its text is made of.
const Parts = "parts"

// Notice is something to tell one user.
type Notice struct {
	Kind string
	// Subject and Text say it in English, for an app from before notices had a
	// kind, and for a language without a translation
	Subject string
	Text    string
	// Data has the values that go into the translated text. A date or a time in
	// it is shown the reader's way. With a list under Parts, the text is made of
	// those parts, flight_status_<part>, instead of notice_<kind>_text.
	Data map[string]any
	// Link is the path in the app it is about
	Link string
	// Key keeps a user from being told the same thing twice. It is unique per
	// user; empty means every one counts.
	Key string
	// Replace puts it in the place of an earlier notice with the same key, on
	// the user's devices as well, for news that makes the old one wrong
	Replace bool
	// Expiry is when it is no longer of use, and is removed
	Expiry types.DateTime
}

// Tell saves a notice for a user. What it is about has already happened, so a
// failure is logged and does not get in its way.
func Tell(app core.App, userId string, notice Notice) {
	if err := save(app, userId, notice); err != nil {
		app.Logger().Error("Could not save a notification", "user", userId, "kind", notice.Kind, "error", err)
	}
}

// TellAdministrators saves a notice for the user accounts of the administrators,
// which have the same email.
func TellAdministrators(app core.App, notice Notice) {
	administrators, err := app.FindAllRecords(core.CollectionNameSuperusers)
	if err != nil {
		app.Logger().Error("Could not find the administrators", "kind", notice.Kind, "error", err)
	}
	for _, administrator := range administrators {
		if user, err := app.FindAuthRecordByEmail("users", administrator.Email()); err == nil {
			Tell(app, user.Id, notice)
		}
	}
}

func save(app core.App, userId string, notice Notice) error {
	if notice.Key != "" {
		if existing, _ := find(app, userId, notice.Key); existing != nil {
			if !notice.Replace {
				return nil
			}
			return app.RunInTransaction(func(txApp core.App) error {
				if err := txApp.Delete(existing); err != nil {
					return err
				}
				return create(txApp, userId, notice)
			})
		}
	}
	return create(app, userId, notice)
}

func create(app core.App, userId string, notice Notice) error {
	collection, err := app.FindCollectionByNameOrId(collectionName)
	if err != nil {
		return err
	}
	record := core.NewRecord(collection)
	record.Set("userId", userId)
	record.Set("sender", "Surmai")
	record.Set("kind", notice.Kind)
	record.Set("subject", notice.Subject)
	record.Set("text", notice.Text)
	record.Set("data", notice.Data)
	record.Set("link", notice.Link)
	record.Set("key", notice.Key)
	record.Set("expiry", notice.Expiry)
	return app.Save(record)
}

func find(app core.App, userId, key string) (*core.Record, error) {
	return app.FindFirstRecordByFilter(collectionName, "userId = {:user} && key = {:key}", dbx.Params{"user": userId, "key": key})
}

// Settle marks a notice as read once there is nothing left to do about it,
// such as an invitation that was answered.
func Settle(app core.App, userId, key string) {
	record, err := find(app, userId, key)
	if err != nil || record.GetBool("read") {
		return
	}
	record.Set("read", true)
	if err := app.Save(record); err != nil {
		app.Logger().Error("Could not mark a notification as read", "user", userId, "error", err)
	}
}

// NameOf is what to call a user in a notice to someone else.
func NameOf(user *core.Record) string {
	if user != nil {
		if name := user.GetString("name"); name != "" {
			return name
		}
	}
	return "Someone"
}

// BindHooks sends saved notices to devices, and forgets the devices of a user
// whose password or email changed: a device signed in with the old password
// must not go on hearing about their trips.
func BindHooks(app core.App) {
	app.OnRecordAfterCreateSuccess(collectionName).BindFunc(func(e *core.RecordEvent) error {
		if settings.FetchPushSettings(app).Enabled {
			go push(app, e.Record.Fresh())
		}
		return e.Next()
	})

	app.OnRecordUpdate("users").BindFunc(func(e *core.RecordEvent) error {
		before := e.Record.Original().TokenKey()
		if err := e.Next(); err != nil {
			return err
		}
		if e.Record.TokenKey() == before {
			return nil
		}
		if _, err := e.App.DB().Delete(devicesCollection, dbx.HashExp{"user": e.Record.Id}).Execute(); err != nil {
			e.App.Logger().Error("Could not forget the devices of a user whose password changed", "user", e.Record.Id, "error", err)
		}
		return nil
	})
}
