package settings

import (
	"backend/immich"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// ImmichKey is the surmai_settings record with the Immich servers that photos
// of trips may come from.
const ImmichKey = "immich"

// ImmichListed allows the servers the administrator listed, and no others.
// Anything else in Mode means off.
const ImmichListed = "listed"

// ImmichServer is a server photos may come from. Both addresses are origins,
// such as https://photos.example.com.
type ImmichServer struct {
	// Url is the address people see in their links
	Url string `json:"url"`
	// InternalUrl is where Surmai reaches it, when that is another address,
	// such as one on the home network
	InternalUrl string `json:"internalUrl"`
}

// Reach is the address to call.
func (server ImmichServer) Reach() string {
	if server.InternalUrl != "" {
		return server.InternalUrl
	}
	return server.Url
}

// Immich says where photos of trips may come from.
type Immich struct {
	Mode    string         `json:"mode"`
	Servers []ImmichServer `json:"servers"`
}

// Enabled reports whether there is any server to add an album from.
func (config Immich) Enabled() bool {
	return config.Mode == ImmichListed && len(config.Servers) > 0
}

// Find returns the server at an origin, which may be either of its addresses.
func (config Immich) Find(origin string) (ImmichServer, bool) {
	if config.Mode != ImmichListed || origin == "" {
		return ImmichServer{}, false
	}
	for _, server := range config.Servers {
		if origin == server.Url || origin == server.InternalUrl {
			return server, true
		}
	}
	return ImmichServer{}, false
}

// FetchImmich returns the setting. Photos are off unless an administrator
// chose otherwise, and an entry that is not the address of a server is left out.
func FetchImmich(app core.App) Immich {
	stored := Immich{}
	if !readSetting(app, ImmichKey, &stored) {
		return Immich{}
	}
	config := Immich{Mode: stored.Mode}
	for _, server := range stored.Servers {
		origin, err := immich.Origin(server.Url)
		if err != nil {
			continue
		}
		valid := ImmichServer{Url: origin}
		if server.InternalUrl != "" {
			if valid.InternalUrl, err = immich.Origin(server.InternalUrl); err != nil {
				continue
			}
		}
		config.Servers = append(config.Servers, valid)
	}
	return config
}
