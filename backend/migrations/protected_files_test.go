package migrations_test

import (
	"backend/testutil"
	"net/http"
	"testing"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/filesystem"
)

// A document opens only for who may see its record, and only for as long as
// they may: its address alone is not enough.
func TestDocumentsNeedAToken(t *testing.T) {
	app := testutil.NewApp(t)
	owner := testutil.CreateUser(t, app, "owner@example.com")
	collaborator := testutil.CreateUser(t, app, "collaborator@example.com")
	traveller := testutil.CreateUser(t, app, "traveller@example.com")
	stranger := testutil.CreateUser(t, app, "stranger@example.com")

	file := func(name string) *filesystem.File {
		f, err := filesystem.NewFileFromBytes([]byte("%PDF-1.4 secret"), name)
		if err != nil {
			t.Fatal(err)
		}
		return f
	}
	profile := testutil.CreateRecord(t, app, "traveller_profiles", map[string]any{
		"email": "traveller@example.com", "legalName": "Traveller", "ownerId": owner.Id, "attachments": []any{file("passport.pdf")},
	})
	trip := testutil.CreateTrip(t, app, owner, map[string]any{
		"collaborators": []string{collaborator.Id}, "travellers": []string{profile.Id},
	})
	ticket := testutil.CreateRecord(t, app, "trip_attachments", map[string]any{
		"trip": trip.Id, "name": "ticket", "file": file("ticket.pdf"),
	})

	client := testutil.NewClient(t, app)
	get := func(record *core.Record, field string, who *core.Record) int {
		t.Helper()
		url := "/api/files/" + record.Collection().Id + "/" + record.Id + "/" + record.GetStringSlice(field)[0]
		if who != nil {
			token, err := who.NewFileToken()
			if err != nil {
				t.Fatal(err)
			}
			url += "?token=" + token
		}
		return client.Request(http.MethodGet, url, "", nil).Code
	}

	for name, tc := range map[string]struct {
		who              *core.Record
		ticket, passport int
	}{
		"owner":        {owner, 200, 200},
		"collaborator": {collaborator, 200, 404},
		"traveller":    {traveller, 200, 200},
		"stranger":     {stranger, 404, 404},
		"anonymous":    {nil, 404, 404},
	} {
		if got := get(ticket, "file", tc.who); got != tc.ticket {
			t.Errorf("%s opens the ticket: %d, want %d", name, got, tc.ticket)
		}
		if got := get(profile, "attachments", tc.who); got != tc.passport {
			t.Errorf("%s opens the passport: %d, want %d", name, got, tc.passport)
		}
	}

	trip.Set("collaborators", []string{})
	if err := app.Save(trip); err != nil {
		t.Fatal(err)
	}
	if got := get(ticket, "file", collaborator); got != http.StatusNotFound {
		t.Errorf("a former collaborator opens the ticket: %d, want 404", got)
	}
}

// Only images shown as plain pictures may be open to anyone with the address.
// A new file field fails here until someone decides which it is.
func TestFileFieldsAreProtected(t *testing.T) {
	open := map[string]bool{"trips.coverImage": true, "users.avatar": true}
	app := testutil.NewApp(t)
	collections, err := app.FindAllCollections()
	if err != nil {
		t.Fatal(err)
	}
	for _, collection := range collections {
		for _, field := range collection.Fields {
			if file, ok := field.(*core.FileField); ok {
				if name := collection.Name + "." + file.Name; file.Protected == open[name] {
					t.Errorf("%s: protected = %v", name, file.Protected)
				}
			}
		}
	}
}
