package immich

import (
	"backend/useragent"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"
	"unicode"
)

// What can be wrong with a link or its server. They are told apart because
// each asks for something else of the person who sees it.
var (
	// ErrUnreachable: no Immich answers at the address
	ErrUnreachable = errors.New("Immich does not answer")
	// ErrLinkEnded: the link was removed, has expired or never existed.
	// Immich does not say which.
	ErrLinkEnded = errors.New("the link has expired or was removed")
	// ErrPassword: the link asks for a password
	ErrPassword = errors.New("the link needs a password")
	// ErrNotAnAlbum: the link is for single photos, or its album is gone
	ErrNotAnAlbum = errors.New("the link is not for an album")
	// ErrNoPicture: the photo is not in the album, or has no picture yet
	ErrNoPicture = errors.New("there is no such picture")
)

const (
	timeout = 15 * time.Second

	// The most Immich gives at once, and the most photos of an album shown
	pageSize  = 1000
	MaxPhotos = 5000

	maxAnswer  = 10 << 20
	maxPicture = 10 << 20
	maxName    = 200

	// The first version that lists the album of a shared link the way Photos asks for it
	minMajor, minMinor = 3, 2
)

// Not to be redirected: the administrator allowed this server, not the one it
// points to, and the link would go along.
var client = &http.Client{
	Timeout:       timeout,
	CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
}

// Album is what a shared link opens.
type Album struct {
	Id    string
	Name  string
	Count int
	// The days of the first and last photo, as 2027-04-10, empty when unknown
	From, To string
}

// Photo is a photo or video of an album.
type Photo struct {
	Id string `json:"id"`
	// TakenAt is the local time where it was taken, without a zone. Immich
	// writes it as if it were UTC, the way Surmai writes booking times.
	TakenAt string `json:"takenAt"`
	Video   bool   `json:"video,omitzero"`
	Width   int    `json:"width,omitzero"`
	Height  int    `json:"height,omitzero"`
}

// Session opens one shared link on one server.
type Session struct {
	// Server is the origin Surmai reaches Immich at
	Server string
	Link   Link
}

var uuid = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)

// ValidId reports whether id has the form Immich gives its ids. Nothing else
// may become part of an address.
func ValidId(id string) bool { return uuid.MatchString(id) }

// Album asks what the link opens.
func (s Session) Album(ctx context.Context) (*Album, error) {
	var answer struct {
		Type  string `json:"type"`
		Album *struct {
			Id         string `json:"id"`
			AlbumName  string `json:"albumName"`
			AssetCount int    `json:"assetCount"`
			StartDate  string `json:"startDate"`
			EndDate    string `json:"endDate"`
		} `json:"album"`
	}
	if err := s.ask(ctx, http.MethodGet, "/api/shared-links/me", nil, &answer); err != nil {
		return nil, err
	}
	if answer.Type != "ALBUM" || answer.Album == nil || !ValidId(answer.Album.Id) {
		return nil, ErrNotAnAlbum
	}
	album := &Album{
		Id:    answer.Album.Id,
		Name:  cleanName(answer.Album.AlbumName),
		Count: max(answer.Album.AssetCount, 0),
	}
	if from, to := localTime(answer.Album.StartDate), localTime(answer.Album.EndDate); from != "" && to != "" {
		album.From, album.To = from[:len(time.DateOnly)], to[:len(time.DateOnly)]
	}
	return album, nil
}

// Photos lists an album in the order the photos were taken, up to MaxPhotos,
// and reports whether there are more.
func (s Session) Photos(ctx context.Context, albumId string) (photos []Photo, more bool, err error) {
	photos = []Photo{}
	seen := map[string]bool{}
	cursor := ""
	for {
		body := map[string]any{
			"filter": map[string]any{
				"albumIds": map[string]any{"any": []string{albumId}},
				// Without the videos inside of live photos, which are "hidden"
				"visibility": map[string]any{"in": []string{"timeline", "archive"}},
				"type":       map[string]any{"in": []string{"IMAGE", "VIDEO"}},
			},
			"orderBy": map[string]any{"field": "localDateTime", "direction": "asc"},
			"size":    pageSize,
		}
		if cursor != "" {
			body["cursor"] = cursor
		}
		var answer struct {
			Assets struct {
				Items []struct {
					Id            string  `json:"id"`
					Type          string  `json:"type"`
					LocalDateTime string  `json:"localDateTime"`
					Width         float64 `json:"width"`
					Height        float64 `json:"height"`
				} `json:"items"`
				NextCursor *string `json:"nextCursor"`
			} `json:"assets"`
		}
		if err := s.ask(ctx, http.MethodPost, "/api/search/metadata", body, &answer); err != nil {
			return nil, false, err
		}
		before := len(seen)
		for _, item := range answer.Assets.Items {
			// While Immich still reads the dates of new photos, some move to a
			// later page and come again
			if !ValidId(item.Id) || seen[item.Id] {
				continue
			}
			if len(photos) == MaxPhotos {
				return photos, true, nil
			}
			seen[item.Id] = true
			photos = append(photos, Photo{
				Id:      item.Id,
				TakenAt: localTime(item.LocalDateTime),
				Video:   item.Type == "VIDEO",
				Width:   int(item.Width),
				Height:  int(item.Height),
			})
		}
		next := answer.Assets.NextCursor
		// A page without anything new would mean going round for good
		if next == nil || *next == "" || len(seen) == before {
			return photos, false, nil
		}
		cursor = *next
	}
}

// The sizes of a picture: small ones for a row, larger ones to fill a screen.
// Never the original, which holds everything the camera wrote into it. Each one
// has the text that asks Immich for it, so that nothing else can be asked.
var sizes = map[string]string{"thumbnail": "/thumbnail?size=thumbnail", "preview": "/thumbnail?size=preview"}

// Picture is an open picture. The caller closes it.
type Picture struct {
	// ContentType is what the picture is by its first bytes
	ContentType string
	// Length is its size in bytes, or -1 when Immich did not say
	Length int64
	io.Reader
	io.Closer
}

// Picture opens a photo of the album as a "thumbnail" or a "preview".
func (s Session) Picture(ctx context.Context, photoId, size string) (*Picture, error) {
	inSize, known := sizes[size]
	if !ValidId(photoId) || !known {
		return nil, ErrNoPicture
	}
	response, err := s.send(ctx, http.MethodGet, "/api/assets/"+photoId+inSize, nil)
	if err != nil {
		return nil, err
	}
	picture, err := openPicture(response)
	if err != nil {
		response.Body.Close()
		return nil, err
	}
	return picture, nil
}

func openPicture(response *http.Response) (*Picture, error) {
	switch {
	case response.StatusCode >= 500:
		return nil, fmt.Errorf("%w: status %d", ErrUnreachable, response.StatusCode)
	case response.StatusCode != http.StatusOK:
		// Immich answers 400 for a photo that is not in the album
		return nil, ErrNoPicture
	case response.ContentLength > maxPicture:
		return nil, fmt.Errorf("%w: it has %d bytes", ErrNoPicture, response.ContentLength)
	}
	start := make([]byte, 16)
	n, err := io.ReadFull(response.Body, start)
	if err != nil && !errors.Is(err, io.ErrUnexpectedEOF) && !errors.Is(err, io.EOF) {
		return nil, fmt.Errorf("%w: %v", ErrUnreachable, plain(err))
	}
	contentType := pictureType(start[:n])
	if contentType == "" {
		return nil, fmt.Errorf("%w: what Immich sent is not a picture", ErrNoPicture)
	}
	rest := io.LimitReader(response.Body, maxPicture-int64(n))
	return &Picture{
		ContentType: contentType,
		Length:      response.ContentLength,
		Reader:      io.MultiReader(bytes.NewReader(start[:n]), rest),
		Closer:      response.Body,
	}, nil
}

// pictureType tells what a picture is by its first bytes, whatever the server
// calls it. Only kinds that cannot hold a script are known: an SVG or a page of
// HTML would run on Surmai's own address.
func pictureType(start []byte) string {
	has := func(at int, magic string) bool {
		return len(start) >= at+len(magic) && string(start[at:at+len(magic)]) == magic
	}
	switch {
	case has(0, "\xff\xd8\xff"):
		return "image/jpeg"
	case has(0, "\x89PNG\r\n\x1a\n"):
		return "image/png"
	case has(0, "RIFF") && has(8, "WEBP"):
		return "image/webp"
	case has(0, "\xff\x0a"), has(0, "\x00\x00\x00\x0cJXL \r\n\x87\n"):
		return "image/jxl"
	}
	return ""
}

// Version is a release of Immich.
type Version struct {
	Major int `json:"major"`
	Minor int `json:"minor"`
	Patch int `json:"patch"`
}

func (v Version) String() string { return fmt.Sprintf("%d.%d.%d", v.Major, v.Minor, v.Patch) }

// Supported reports whether Surmai can list an album of this release.
func (v Version) Supported() bool {
	return v.Major > minMajor || (v.Major == minMajor && v.Minor >= minMinor)
}

// ServerVersion asks a server which release it runs.
func ServerVersion(ctx context.Context, server string) (*Version, error) {
	version := Version{Major: -1}
	if err := (Session{Server: server}).ask(ctx, http.MethodGet, "/api/server/version", nil, &version); err != nil {
		return nil, err
	}
	if version.Major < 0 {
		return nil, fmt.Errorf("%w: something else does", ErrUnreachable)
	}
	return &version, nil
}

// ask sends a request and reads the JSON it is answered with.
func (s Session) ask(ctx context.Context, method, path string, body, answer any) error {
	response, err := s.send(ctx, method, path, body)
	if err != nil {
		return err
	}
	defer response.Body.Close()

	content, err := io.ReadAll(io.LimitReader(response.Body, maxAnswer+1))
	if err != nil {
		return fmt.Errorf("%w: %v", ErrUnreachable, plain(err))
	}
	switch status := response.StatusCode; {
	case status == http.StatusUnauthorized && strings.Contains(strings.ToLower(message(content)), "password"):
		return ErrPassword
	case status == http.StatusUnauthorized && message(content) != "":
		return ErrLinkEnded
	case status == http.StatusBadRequest && message(content) != "":
		// The album was deleted, or the link is for something else
		return ErrNotAnAlbum
	case status != http.StatusOK:
		// A redirect, a proxy without an Immich behind it, or something that is not Immich
		return fmt.Errorf("%w: status %d", ErrUnreachable, status)
	case len(content) > maxAnswer:
		return fmt.Errorf("%w: the answer is too long", ErrUnreachable)
	}
	if err := json.Unmarshal(content, answer); err != nil {
		return fmt.Errorf("%w: the answer is not from Immich", ErrUnreachable)
	}
	return nil
}

func (s Session) send(ctx context.Context, method, path string, body any) (*http.Response, error) {
	var content io.Reader
	if body != nil {
		encoded, err := json.Marshal(body)
		if err != nil {
			return nil, err
		}
		content = bytes.NewReader(encoded)
	}
	inAddress := s.Link.Kind == KindSlug && !ascii(s.Link.Secret)
	if inAddress {
		// Immich misreads other letters in a header. A name someone made up is
		// in the address anyway whenever the link is opened in a browser.
		separator := "?"
		if strings.Contains(path, "?") {
			separator = "&"
		}
		path += separator + "slug=" + url.QueryEscape(s.Link.Secret)
	}
	request, err := http.NewRequestWithContext(ctx, method, s.Server+path, content)
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrUnreachable, plain(err))
	}
	if body != nil {
		request.Header.Set("Content-Type", "application/json")
	}
	switch {
	case s.Link.Kind == KindKey:
		request.Header.Set(keyHeader, s.Link.Secret)
	case s.Link.Kind == KindSlug && !inAddress:
		request.Header.Set(slugHeader, s.Link.Secret)
	}
	useragent.Apply(request)

	response, err := client.Do(request)
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrUnreachable, plain(err))
	}
	return response, nil
}

// message is what Immich says is wrong, or empty when it was not Immich.
func message(content []byte) string {
	var answer struct {
		Message any `json:"message"`
	}
	if json.Unmarshal(content, &answer) != nil {
		return ""
	}
	text, _ := answer.Message.(string)
	return text
}

// plain leaves out the address a request was for.
func plain(err error) error {
	var failure *url.Error
	if errors.As(err, &failure) {
		return failure.Err
	}
	return err
}

// localTime reads a time of Immich as the local time it stands for, or gives
// an empty string when it is not one.
func localTime(value string) string {
	parsed, err := time.Parse(time.RFC3339, value)
	if err != nil || parsed.Year() < 1 || parsed.Year() > 9999 {
		return ""
	}
	return parsed.UTC().Format("2006-01-02T15:04:05")
}

// cleanName makes the name of an album fit for one line of text.
func cleanName(name string) string {
	name = strings.Map(func(r rune) rune {
		switch {
		case unicode.IsSpace(r):
			return ' '
		// Among them the marks that turn the direction of the text around
		case unicode.In(r, unicode.Cc, unicode.Cf) && r != '\u200d':
			return -1
		}
		return r
	}, name)
	name = strings.TrimSpace(name)
	if runes := []rune(name); len(runes) > maxName {
		name = string(runes[:maxName])
	}
	return name
}

func ascii(text string) bool {
	for i := range len(text) {
		if text[i] >= 0x80 {
			return false
		}
	}
	return true
}
