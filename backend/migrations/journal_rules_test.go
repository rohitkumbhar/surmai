package migrations_test

import (
	"backend/testutil"
	"net/http"
	"testing"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

const journalDay = "2026-06-02 00:00:00.000Z"

func TestJournalAccessRules(t *testing.T) {
	app := seeded.App(t)
	client := testutil.NewClient(t, app)
	users := map[string]*core.Record{"anonymous": nil}
	for name, id := range map[string]string{"owner": ownerId, "collaborator": collaboratorId, "traveller": travellerId, "stranger": strangerId} {
		user, err := app.FindRecordById("users", id)
		if err != nil {
			t.Fatal(err)
		}
		users[name] = user
	}
	note := func(author, trip string) *core.Record {
		return testutil.CreateRecord(t, app, "trip_journal", map[string]any{
			"trip": trip, "author": author, "authorName": "Imported Ida", "day": journalDay, "text": "Best ramen of the trip",
		})
	}
	url := records("trip_journal")
	send := func(who, method, path, body string) int {
		return client.Request(method, path, body, users[who]).Code
	}
	ok := func(code int) bool { return code == http.StatusOK || code == http.StatusNoContent }

	t.Run("read", func(t *testing.T) {
		path := url + "/" + note(ownerId, tripId).Id
		for who, allowed := range map[string]bool{"owner": true, "collaborator": true, "traveller": true, "stranger": false, "anonymous": false} {
			if got := send(who, http.MethodGet, path, ""); ok(got) != allowed {
				t.Errorf("%s: %d", who, got)
			}
		}
	})

	t.Run("write as oneself", func(t *testing.T) {
		for who, allowed := range map[string]bool{"owner": true, "collaborator": true, "traveller": true, "stranger": false} {
			body := toJSON(t, map[string]any{"trip": tripId, "author": users[who].Id, "day": journalDay, "text": "Hi"})
			if got := send(who, http.MethodPost, url, body); ok(got) != allowed {
				t.Errorf("%s: %d", who, got)
			}
		}
		for name, author := range map[string]string{"someone else": ownerId, "nobody": ""} {
			for _, who := range []string{"collaborator", "traveller", "anonymous"} {
				body := toJSON(t, map[string]any{"trip": tripId, "author": author, "day": journalDay, "text": "Hi"})
				if got := send(who, http.MethodPost, url, body); ok(got) {
					t.Errorf("%s wrote as %s: %d", who, name, got)
				}
			}
		}
	})

	t.Run("change", func(t *testing.T) {
		for _, tc := range []struct {
			author  string
			allowed []string
		}{
			{ownerId, []string{"owner"}},
			{travellerId, []string{"traveller"}},
			{"", []string{"owner", "collaborator"}},
		} {
			path := url + "/" + note(tc.author, tripId).Id
			for who := range users {
				allowed := false
				for _, name := range tc.allowed {
					allowed = allowed || name == who
				}
				if got := send(who, http.MethodPatch, path, `{"text":"Changed"}`); ok(got) != allowed {
					t.Errorf("%s changing a note by %q: %d", who, tc.author, got)
				}
			}
		}
	})

	t.Run("delete", func(t *testing.T) {
		for author, allowed := range map[string]map[string]bool{
			travellerId: {"owner": true, "collaborator": true, "traveller": true},
			ownerId:     {"owner": true, "collaborator": true},
			"":          {"owner": true, "collaborator": true},
		} {
			for who := range users {
				if got := send(who, http.MethodDelete, url+"/"+note(author, tripId).Id, ""); ok(got) != allowed[who] {
					t.Errorf("%s deleting a note by %q: %d", who, author, got)
				}
			}
		}
	})

	t.Run("who wrote it and the trip are fixed", func(t *testing.T) {
		mine, unsigned := note(collaboratorId, tripId), note("", tripId)
		for _, body := range []string{
			`{"author":"` + ownerId + `"}`, `{"author":""}`, `{"author+":"` + ownerId + `"}`, `{"author-":"` + collaboratorId + `"}`,
			`{"trip":"` + strangerTripId + `"}`,
		} {
			if got := send("collaborator", http.MethodPatch, url+"/"+mine.Id, body); ok(got) {
				t.Errorf("changed with %s: %d", body, got)
			}
		}
		for _, id := range []string{mine.Id, unsigned.Id} {
			before, _ := app.FindRecordById("trip_journal", id)
			if got := send("collaborator", http.MethodPatch, url+"/"+id, `{"authorName":"Forged"}`); !ok(got) {
				t.Fatalf("status %d", got)
			}
			after, _ := app.FindRecordById("trip_journal", id)
			if after.GetString("authorName") != before.GetString("authorName") {
				t.Errorf("the name became %q", after.GetString("authorName"))
			}
		}
	})
}

func TestJournalAuthorName(t *testing.T) {
	app := seeded.App(t)
	author, err := app.FindRecordById("users", collaboratorId)
	if err != nil {
		t.Fatal(err)
	}
	id := testutil.CreateRecord(t, app, "trip_journal", map[string]any{
		"trip": tripId, "author": author.Id, "authorName": "Forged", "day": journalDay, "text": "Hi",
	}).Id
	expect := func(name, account string) {
		t.Helper()
		note, err := app.FindRecordById("trip_journal", id)
		if err != nil {
			t.Fatal(err)
		}
		if note.GetString("authorName") != name || note.GetString("author") != account || note.GetString("text") != "Hi" {
			t.Errorf("note = %q by %q (%q), want %q (%q)", note.GetString("text"), note.GetString("authorName"), note.GetString("author"), name, account)
		}
	}
	expect("collaborator@example.com", author.Id)

	author.Set("name", "Cleo")
	if err := app.Save(author); err != nil {
		t.Fatal(err)
	}
	expect("Cleo", author.Id)

	// The note stays with the trip when the account goes
	if err := app.Delete(author); err != nil {
		t.Fatal(err)
	}
	expect("Cleo", "")
}
