package routes

import (
	"backend/cache"
	"backend/immich"
	"backend/photos"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strconv"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

const (
	maxAlbumRequest = 4 << 10

	// AlbumLinksPerHour is how many links one user can have looked up in an
	// hour, so that nobody can go through guesses at the links of others.
	AlbumLinksPerHour = 60
)

type albumFound struct {
	State  photos.State `json:"state"`
	Server string       `json:"server,omitzero"`
	Name   string       `json:"name,omitzero"`
	Count  int          `json:"count,omitzero"`
	From   string       `json:"from,omitzero"`
	To     string       `json:"to,omitzero"`
	// AlreadyAdded is set when adding it would only replace its link
	AlreadyAdded bool `json:"alreadyAdded,omitzero"`
	// People are the names of the owner and the collaborators. Travelers who
	// can read the trip are not among them, because that would tell who of
	// them has an account.
	People []string `json:"people,omitzero"`
}

// findAlbum reads a pasted link from the request and looks up what it opens.
func findAlbum(e *core.RequestEvent) (photos.Found, error) {
	var payload struct {
		Link string `json:"link"`
	}
	if err := json.NewDecoder(io.LimitReader(e.Request.Body, maxAlbumRequest)).Decode(&payload); err != nil {
		// Without the error, which could repeat a part of the link
		return photos.Found{}, e.BadRequestError("invalid request body", nil)
	}
	if e.Auth == nil || cache.Count("album-links-"+e.Auth.Id, time.Hour) > AlbumLinksPerHour {
		return photos.Found{}, e.TooManyRequestsError("Too many links. Try again later.", nil)
	}
	return photos.Check(e.Request.Context(), e.App, payload.Link), nil
}

// CheckTripAlbum shows what a link opens before it is added to a trip. What can
// be wrong with a link is part of the answer rather than an error, as in
// ListTripPhotos.
func CheckTripAlbum(e *core.RequestEvent) error {
	trip := e.Get("trip").(*core.Record)
	found, err := findAlbum(e)
	if err != nil {
		return err
	}
	answer := albumFound{State: found.State, Server: found.Server}
	if found.Album != nil {
		answer.Name, answer.Count = found.Album.Name, found.Album.Count
		answer.From, answer.To = found.Album.From, found.Album.To
		answer.People = peoplePlanning(e.App, trip)
		existing, err := photos.OnTrip(e.App, trip.Id, found)
		if err != nil {
			return e.InternalServerError("Could not look up the albums of the trip", err)
		}
		answer.AlreadyAdded = existing != nil
	}
	return e.JSON(http.StatusOK, answer)
}

// AddTripAlbum adds the album of a link to a trip.
func AddTripAlbum(e *core.RequestEvent) error {
	trip := e.Get("trip").(*core.Record)
	if e.Auth == nil || e.Auth.Collection().Name != "users" {
		return e.ForbiddenError("Only someone on the trip can add an album", nil)
	}
	found, err := findAlbum(e)
	if err != nil {
		return err
	}
	if found.State != photos.StateOk {
		return e.JSON(http.StatusOK, albumFound{State: found.State, Server: found.Server})
	}
	_, err = photos.Add(e.App, trip, e.Auth, found)
	if errors.Is(err, photos.ErrTooMany) {
		return e.BadRequestError("A trip can have up to "+strconv.Itoa(photos.MaxAlbums)+" albums", nil)
	}
	if err != nil {
		return e.InternalServerError("Could not add the album", err)
	}
	return e.JSON(http.StatusOK, albumFound{State: found.State, Server: found.Server, Name: found.Album.Name})
}

func peoplePlanning(app core.App, trip *core.Record) []string {
	names := []string{}
	for _, id := range append([]string{trip.GetString("ownerId")}, trip.GetStringSlice("collaborators")...) {
		if user, err := app.FindRecordById("users", id); err == nil && user.GetString("name") != "" {
			names = append(names, user.GetString("name"))
		}
	}
	return names
}

// ListTripPhotos lists the photos of every album on a trip.
//
// It answers 200 whatever happens to an album, with a state for each. Passing
// on the 401 Immich has for a link that ended would tell the web app that the
// person is signed out, and a 502 that Surmai itself cannot be reached.
func ListTripPhotos(e *core.RequestEvent) error {
	trip := e.Get("trip").(*core.Record)
	records, err := photos.OfTrip(e.App, trip.Id)
	if err != nil {
		return e.InternalServerError("Could not list the albums of the trip", err)
	}
	return e.JSON(http.StatusOK, map[string]any{"albums": photos.List(e.Request.Context(), e.App, records)})
}

// GetTripPhoto passes on one picture, without keeping it.
func GetTripPhoto(e *core.RequestEvent) error {
	trip := e.Get("trip").(*core.Record)
	album, err := e.App.FindRecordById("trip_albums", e.Request.PathValue("albumId"))
	if err != nil || album.GetString("trip") != trip.Id {
		return e.NotFoundError("There is no such picture", nil)
	}
	picture, err := photos.Picture(
		e.Request.Context(), e.App, album, e.Request.PathValue("photoId"), e.Request.PathValue("size"),
	)
	if err != nil {
		// A page full of them that fail would fill the log; the list has
		// already said why
		return e.NotFoundError("There is no such picture", nil)
	}
	defer picture.Close()

	header := e.Response.Header()
	if picture.Length >= 0 {
		header.Set("Content-Length", strconv.FormatInt(picture.Length, 10))
	}
	header.Set("X-Content-Type-Options", "nosniff")
	header.Set("Content-Security-Policy", "default-src 'none'; sandbox")
	// Kept by this browser for this session only: not for whoever signs in next
	header.Set("Cache-Control", "private, max-age=3600")
	header.Set("Vary", "Authorization")
	return e.Stream(http.StatusOK, picture.ContentType, picture)
}

// CheckImmichServer tells an administrator which release a server runs.
func CheckImmichServer(e *core.RequestEvent) error {
	var payload struct {
		Url         string `json:"url"`
		InternalUrl string `json:"internalUrl"`
	}
	if err := json.NewDecoder(io.LimitReader(e.Request.Body, maxAlbumRequest)).Decode(&payload); err != nil {
		return e.BadRequestError("invalid request body", nil)
	}
	address := payload.InternalUrl
	if address == "" {
		address = payload.Url
	}
	origin, err := immich.Origin(address)
	if err != nil {
		return e.BadRequestError("This is not the address of a server", nil)
	}
	version, err := immich.ServerVersion(e.Request.Context(), origin)
	if err != nil {
		// For the administrator, who can do something about it
		return e.JSON(http.StatusOK, map[string]any{"reachable": false, "error": err.Error()})
	}
	return e.JSON(http.StatusOK, map[string]any{
		"reachable": true, "version": version.String(), "supported": version.Supported(),
	})
}
