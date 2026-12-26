// Package photos shows the photos of a trip, from the Immich albums people
// added to it. Surmai keeps the link of each album, never the photos.
package photos

import (
	"backend/immich"
	"backend/settings"
	"context"
	"errors"
	"sync"
	"time"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// State says whether an album can be shown, and why not. It goes to the web
// app, which has words for each.
type State string

const (
	StateOk State = "ok"
	// StateUnreachable: the server does not answer now
	StateUnreachable State = "unreachable"
	// StateLinkEnded: someone has to add a new link
	StateLinkEnded State = "link_ended"
	// StatePassword: the link was given a password
	StatePassword State = "password"
	// StateNotAnAlbum: the album is gone
	StateNotAnAlbum State = "not_an_album"
	// StateNotAllowed: the administrator does not allow the server (any more)
	StateNotAllowed State = "not_allowed"
)

// StateOf turns what the immich package reports into a State.
func StateOf(err error) State {
	switch {
	case err == nil:
		return StateOk
	case errors.Is(err, immich.ErrLinkEnded):
		return StateLinkEnded
	case errors.Is(err, immich.ErrPassword):
		return StatePassword
	case errors.Is(err, immich.ErrNotAnAlbum):
		return StateNotAnAlbum
	default:
		return StateUnreachable
	}
}

// Album is an album of a trip with its photos.
type Album struct {
	Id     string         `json:"id"`
	Name   string         `json:"name"`
	State  State          `json:"state"`
	Photos []immich.Photo `json:"photos"`
	// More is set when the album has more photos than are shown
	More bool `json:"more,omitzero"`
}

const (
	keepListed = 5 * time.Minute
	// Long enough that a page full of pictures asks a server that is down once
	keepFailed = 30 * time.Second
	// For all the pages of a long album together
	listTimeout = 45 * time.Second
)

// OfTrip returns the albums of a trip in the order they were added.
func OfTrip(app core.App, tripId string) ([]*core.Record, error) {
	albums := []*core.Record{}
	err := app.RecordQuery("trip_albums").
		AndWhere(dbx.HashExp{"trip": tripId}).
		OrderBy("created", "id").
		All(&albums)
	return albums, err
}

// List returns the albums of a trip with their photos. An album that cannot be
// shown says why, and does not keep the others from showing.
func List(ctx context.Context, app core.App, records []*core.Record) []Album {
	config := settings.FetchImmich(app)
	albums := make([]Album, len(records))
	var wait sync.WaitGroup
	for index, record := range records {
		wait.Go(func() {
			listed := listing(ctx, app, config, record)
			albums[index] = Album{
				Id: record.Id, Name: record.GetString("name"), State: listed.state, Photos: listed.photos, More: listed.more,
			}
			if albums[index].Photos == nil {
				albums[index].Photos = []immich.Photo{}
			}
		})
	}
	wait.Wait()
	return albums
}

// Picture opens a photo that List shows. Asking for the list first means that a
// link that ended, or was given a password, closes the pictures as well.
func Picture(ctx context.Context, app core.App, record *core.Record, photoId, size string) (*immich.Picture, error) {
	config := settings.FetchImmich(app)
	// The id that goes to Immich is the one from the list, not from the request
	listedId, found := listing(ctx, app, config, record).ids[photoId]
	if !found {
		return nil, immich.ErrNoPicture
	}
	session, allowed := sessionFor(config, record)
	if !allowed {
		return nil, immich.ErrNoPicture
	}
	return session.Picture(ctx, listedId, size)
}

func sessionFor(config settings.Immich, record *core.Record) (immich.Session, bool) {
	server, allowed := config.Find(record.GetString("server"))
	return immich.Session{
		Server: server.Reach(),
		Link:   immich.Link{Kind: record.GetString("linkKind"), Secret: record.GetString("linkSecret")},
	}, allowed
}

type listed struct {
	state State
	// album is the id of the album the link opened
	album  string
	photos []immich.Photo
	ids    map[string]string
	more   bool
}

func listing(ctx context.Context, app core.App, config settings.Immich, record *core.Record) listed {
	session, allowed := sessionFor(config, record)
	if !allowed {
		return listed{state: StateNotAllowed}
	}
	found := lists.get(ctx, session, func(ctx context.Context) (listed, time.Duration) {
		// Asking for the album again is what notices a password
		album, err := session.Album(ctx)
		if err == nil {
			var photos []immich.Photo
			var more bool
			if photos, more, err = session.Photos(ctx, album.Id); err == nil {
				ids := make(map[string]string, len(photos))
				for _, photo := range photos {
					ids[photo.Id] = photo.Id
				}
				return listed{state: StateOk, album: album.Id, photos: photos, ids: ids, more: more}, keepListed
			}
		}
		app.Logger().Warn("Could not list a photo album", "album", record.Id, "server", session.Server, "error", err)
		return listed{state: StateOf(err)}, keepFailed
	})
	// The name in a link can be given to another album later on, which nobody
	// meant to put on this trip
	if found.state == StateOk && found.album != record.GetString("albumId") {
		return listed{state: StateLinkEnded}
	}
	return found
}
