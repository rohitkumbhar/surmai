// Package immich reads albums from an Immich server through their shared links.
//
// A shared link opens one album and nothing else, and its owner can end it in
// Immich at any time, so it is all Surmai asks for. The link is a secret: it is
// sent to Immich in a header, and errors leave it out. Only a name with letters
// that Immich cannot read in a header goes in the address.
package immich

import (
	"errors"
	"net/url"
	"regexp"
	"strings"
)

// Link is the secret part of a shared link: a key Immich made up, or a name
// ("slug") the person sharing the album chose.
type Link struct {
	Kind   string
	Secret string
}

const (
	KindKey  = "key"
	KindSlug = "slug"

	keyHeader  = "x-immich-share-key"
	slugHeader = "x-immich-share-slug"
	maxSecret  = 500
)

// ErrNotALink is for an address that is not a shared link of Immich.
var ErrNotALink = errors.New("this is not a shared link of Immich")

var keyPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{20,200}$`)

// ParseLink splits a shared link, such as https://photos.example/share/JUck…
// or https://photos.example/s/lisbon, into the server it is on and its secret.
func ParseLink(link string) (origin string, secret Link, err error) {
	parsed, err := url.Parse(strings.TrimSpace(link))
	if err != nil {
		// The error would repeat the link
		return "", Link{}, ErrNotALink
	}
	origin, err = Origin(parsed.Scheme + "://" + parsed.Host)
	if err != nil || parsed.User != nil {
		return "", Link{}, ErrNotALink
	}

	// A link copied while looking at one photo goes on after the secret
	parts := strings.Split(strings.Trim(parsed.Path, "/"), "/")
	if len(parts) < 2 || parts[1] == "" || len(parts[1]) > maxSecret {
		return "", Link{}, ErrNotALink
	}
	switch {
	case parts[0] == "share" && keyPattern.MatchString(parts[1]):
		return origin, Link{Kind: KindKey, Secret: parts[1]}, nil
	case parts[0] == "s" && !strings.ContainsFunc(parts[1], func(r rune) bool { return r < ' ' || r == 0x7f }):
		return origin, Link{Kind: KindSlug, Secret: parts[1]}, nil
	}
	return "", Link{}, ErrNotALink
}

// Origin gives the scheme, host and port of an http(s) address in one way of
// writing it, so that two of them can be compared. Immich is always at the root
// of its host, so a path is refused, apart from the /api of its own API.
func Origin(address string) (string, error) {
	parsed, err := url.Parse(strings.TrimSpace(address))
	if err != nil || parsed.Hostname() == "" || parsed.User != nil || parsed.RawQuery != "" || parsed.Fragment != "" {
		return "", errors.New("not the address of a server")
	}
	if path := strings.Trim(parsed.Path, "/"); path != "" && path != "api" {
		return "", errors.New("not the address of a server")
	}
	scheme, host := strings.ToLower(parsed.Scheme), strings.ToLower(parsed.Host)
	switch scheme {
	case "https":
		host = strings.TrimSuffix(host, ":443")
	case "http":
		host = strings.TrimSuffix(host, ":80")
	default:
		return "", errors.New("not the address of a server")
	}
	return scheme + "://" + strings.TrimSuffix(host, ":"), nil
}
