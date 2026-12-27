package photos

import (
	"backend/immich"
	"backend/settings"
	"context"
	"errors"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// MaxAlbums is how many albums a trip can have.
const MaxAlbums = 10

// StateNotALink is for text that is not a shared link of Immich at all. Only
// someone adding an album gets to see it.
const StateNotALink State = "not_a_link"

// ErrTooMany is for one album more than MaxAlbums.
var ErrTooMany = errors.New("the trip has as many albums as it can")

// Found is what a pasted link opens.
type Found struct {
	State State
	// Server is the address in the link, also when it is not allowed
	Server  string
	Album   *immich.Album
	session immich.Session
}

// Check looks at a pasted link, without saving anything. The address in it is
// only looked up among the servers the administrator allows, never called.
func Check(ctx context.Context, app core.App, link string) Found {
	origin, secret, err := immich.ParseLink(link)
	if err != nil {
		return Found{State: StateNotALink}
	}
	server, allowed := settings.FetchImmich(app).Find(origin)
	if !allowed {
		return Found{State: StateNotAllowed, Server: origin}
	}
	session := immich.Session{Server: server.Reach(), Link: secret}
	album, err := session.Album(ctx)
	if err != nil {
		app.Logger().Warn("Could not open the link of a photo album", "server", session.Server, "error", err)
	}
	return Found{State: StateOf(err), Server: server.Url, Album: album, session: session}
}

// OnTrip returns the record of the album when the trip has it already.
func OnTrip(app core.App, tripId string, found Found) (*core.Record, error) {
	if found.Album == nil {
		return nil, nil
	}
	records := []*core.Record{}
	err := app.RecordQuery("trip_albums").
		AndWhere(dbx.HashExp{"trip": tripId, "server": found.Server, "albumId": found.Album.Id}).
		Limit(1).
		All(&records)
	if err != nil || len(records) == 0 {
		return nil, err
	}
	return records[0], nil
}

// Add puts the album of a link that Check found on a trip. An album that is on
// it already gets the new link, which is how one that ended is replaced.
func Add(app core.App, trip, user *core.Record, found Found) (*core.Record, error) {
	if found.State != StateOk || found.Album == nil {
		return nil, errors.New("there is no album to add")
	}
	var album *core.Record
	err := app.RunInTransaction(func(tx core.App) error {
		existing, err := OnTrip(tx, trip.Id, found)
		if err != nil {
			return err
		}
		album = existing
		if album == nil {
			albums, err := OfTrip(tx, trip.Id)
			if err != nil {
				return err
			}
			if len(albums) >= MaxAlbums {
				return ErrTooMany
			}
			collection, err := tx.FindCollectionByNameOrId("trip_albums")
			if err != nil {
				return err
			}
			album = core.NewRecord(collection)
			album.Set("trip", trip.Id)
			album.Set("server", found.Server)
			album.Set("albumId", found.Album.Id)
		}
		album.Set("name", found.Album.Name)
		album.Set("addedBy", user.Id)
		album.Set("linkKind", found.session.Link.Kind)
		album.Set("linkSecret", found.session.Link.Secret)
		return tx.Save(album)
	})
	if err != nil {
		return nil, err
	}
	Forget(found.session)
	return album, nil
}
