package pois_test

import (
	"archive/zip"
	"backend/pois"
	"fmt"
	"gazetteer/squares"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

func (f fixture) file() string { return filepath.Join(f.app.DataDir(), pois.FileName) }

// parisian has the places of Paris, for a trip that is still to come.
func parisian(t *testing.T) (*gazetteer, fixture) {
	g := newGazetteer(t)
	g.publish(t, "one", louvre, smallMuseum, cafe)
	f := withGazetteer(t, g)
	f.trip(t, now.Add(240*time.Hour), "48.8566", "2.3522")
	f.run(t, now)
	return g, f
}

func (f fixture) places(t *testing.T) int {
	t.Helper()
	status, err := pois.GetStatus(f.app)
	if err != nil {
		t.Fatal(err)
	}
	return status.Places
}

func TestPlacesAreStillThereAfterARestart(t *testing.T) {
	g, f := parisian(t)
	pois.Close(f.app)
	g.takeAsked()
	if got := f.places(t); got != 3 {
		t.Errorf("there are %d places, want the 3 from before", got)
	}
	f.run(t, now)
	if asked := g.takeAsked(); len(asked) != 1 || asked[0] != squares.IndexPath {
		t.Errorf("asked for %v, want only whether there is anything new", asked)
	}
}

func TestAFileThatCannotBeUsedIsMadeAgain(t *testing.T) {
	cases := map[string]func(t *testing.T, f fixture){
		// Which may have left out kinds of places it did not know
		"of another version": func(t *testing.T, f fixture) {
			if _, err := pois.DB(f.app).NewQuery("PRAGMA user_version = 7").Execute(); err != nil {
				t.Fatal(err)
			}
			pois.Close(f.app)
		},
		"damaged": func(t *testing.T, f fixture) {
			pois.Close(f.app)
			if err := os.WriteFile(f.file(), []byte(strings.Repeat("not a database ", 1000)), 0o600); err != nil {
				t.Fatal(err)
			}
		},
		"deleted": func(t *testing.T, f fixture) {
			pois.Close(f.app)
			if err := os.Remove(f.file()); err != nil {
				t.Fatal(err)
			}
		},
	}
	for name, spoil := range cases {
		t.Run(name, func(t *testing.T) {
			_, f := parisian(t)
			spoil(t, f)
			if got := f.places(t); got != 0 {
				t.Errorf("there are %d places, want an empty file", got)
			}
			// The same index and the same squares as before
			f.run(t, now)
			if got := f.places(t); got != 3 {
				t.Errorf("there are %d places after the next run, want all 3 again", got)
			}
		})
	}
}

func TestStartGoesOnUntilTheFileCanBeOpened(t *testing.T) {
	_, f := parisian(t)
	// The job goes by the real time
	f.trip(t, time.Now().Add(240*time.Hour), "48.8566", "2.3522")
	pois.Close(f.app)
	if err := os.Remove(f.file()); err != nil {
		t.Fatal(err)
	}
	// Something is in the way
	if err := os.MkdirAll(filepath.Join(f.file(), "folder"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := pois.Start(f.app); err == nil {
		t.Error("nothing was said about a file that cannot be opened")
	}
	if err := os.RemoveAll(f.file()); err != nil {
		t.Fatal(err)
	}

	job := func() {
		for _, job := range f.app.Cron().Jobs() {
			if job.Id() == "PlacesExplorerJob" {
				job.Run()
				return
			}
		}
		t.Fatal("there is no job to try it again")
	}
	job()
	if got := f.places(t); got != 3 {
		t.Errorf("there are %d places a minute later, want 3", got)
	}

	// Runs start by themselves again, too
	if err := pois.Refresh(f.app, time.Now()); err != nil {
		t.Fatal(err)
	}
	for range 200 {
		if status, _ := pois.GetStatus(f.app); status.Waiting == 0 {
			return
		}
		time.Sleep(20 * time.Millisecond)
	}
	t.Error("refreshing did not fetch anything")
}

func TestPlacesAreNotInBackups(t *testing.T) {
	_, f := parisian(t)
	if err := f.app.CreateBackup("all.zip"); err != nil {
		t.Fatal(err)
	}
	backup, err := zip.OpenReader(filepath.Join(f.app.DataDir(), core.LocalBackupsDirName, "all.zip"))
	if err != nil {
		t.Fatal(err)
	}
	defer backup.Close()
	names := []string{}
	for _, file := range backup.File {
		names = append(names, file.Name)
		if strings.HasPrefix(file.Name, pois.FileName) {
			t.Errorf("%s is in the backup", file.Name)
		}
	}
	if !strings.Contains(strings.Join(names, " "), "data.db") {
		t.Errorf("the backup has %v, want the database of the app", names)
	}

	// Restoring one leaves the places where they are
	event := &core.BackupEvent{App: f.app, Name: "all.zip"}
	if err := f.app.OnBackupRestore().Trigger(event, func(e *core.BackupEvent) error { return nil }); err != nil {
		t.Fatal(err)
	}
	if got := strings.Join(event.Exclude, " "); got != "explorer.db explorer.db-wal explorer.db-shm" {
		t.Errorf("restoring leaves alone %q", got)
	}
}

func TestDeletedPlacesGiveTheirRoomBack(t *testing.T) {
	g := newGazetteer(t)
	many := make([]squares.Poi, 5000)
	for i := range many {
		many[i] = squares.Poi{Id: fmt.Sprintf("node/%d", i), Name: fmt.Sprintf("Musée numéro %d", i), Lat: 48.86, Lon: 2.34, Tags: []string{"tourism=museum"}}
	}
	g.publish(t, "one", many...)
	f := withGazetteer(t, g)
	f.trip(t, now.Add(240*time.Hour), "48.8566", "2.3522")
	f.run(t, now)
	before, _ := pois.GetStatus(f.app)
	g.publish(t, "two", louvre)
	f.run(t, now.Add(25*time.Hour))
	after, _ := pois.GetStatus(f.app)
	if before.Bytes < 500_000 || after.Bytes > before.Bytes/5 {
		t.Errorf("the file had %d bytes with 5000 places, and has %d with one", before.Bytes, after.Bytes)
	}
}

// What another program does with data.db, such as Litestream, is no matter to the
// places, and people can search while they are written.
func TestPlacesAreWrittenWhileOthersAreBusy(t *testing.T) {
	_, f := parisian(t)
	beside, err := core.DefaultDBConnect(filepath.Join(f.app.DataDir(), "data.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer beside.Close()
	if _, err := beside.NewQuery("CREATE TABLE beside (n INTEGER)").Execute(); err != nil {
		t.Fatal(err)
	}
	stop, stopped := make(chan struct{}), make(chan struct{})
	go func() {
		defer close(stopped)
		for {
			select {
			case <-stop:
				return
			case <-time.After(100 * time.Microsecond):
				_, _ = beside.NewQuery("INSERT INTO beside VALUES (1)").Execute()
				if _, err := pois.Search(f.app, f.user.Id, paris("attractions"), now); err != nil {
					t.Error("searching:", err)
				}
			}
		}
	}()
	for range 20 {
		if err := pois.Refresh(f.app, now); err != nil {
			t.Error("refreshing:", err)
		}
		if err := pois.Run(f.app, at(now)); err != nil {
			t.Error("fetching:", err)
		}
	}
	close(stop)
	<-stopped
	if got := f.places(t); got != 3 {
		t.Errorf("there are %d places, want 3", got)
	}
}
