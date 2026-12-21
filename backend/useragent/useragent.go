// Package useragent names Surmai to the services it calls.
//
// Public services such as the Overpass API refuse generic client names: with
// Go's default "Go-http-client/1.1", overpass-api.de answers 406 Not
// Acceptable. Every request Surmai sends out carries this name instead.
package useragent

import (
	"net/http"
	"strings"
	"sync/atomic"
)

const project = "+https://github.com/rohitkumbhar/surmai"

var value atomic.Value

func init() {
	value.Store(build(""))
}

func build(version string) string {
	version = strings.TrimSpace(version)
	if version == "" || version == "dev" {
		return "Surmai (self-hosted travel organizer; " + project + ")"
	}
	return "Surmai/" + strings.TrimPrefix(version, "v") + " (self-hosted travel organizer; " + project + ")"
}

// SetVersion puts the running version in the name, as in "Surmai/0.6.3 (...)".
func SetVersion(version string) {
	value.Store(build(version))
}

// String is the User-Agent Surmai sends.
func String() string {
	return value.Load().(string)
}

// Apply sets Surmai's User-Agent on an outgoing request.
func Apply(request *http.Request) {
	request.Header.Set("User-Agent", String())
}
