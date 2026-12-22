package routes

import (
	"backend/cache"
	"backend/explore"
	"backend/settings"
	bt "backend/types"
	"backend/useragent"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

const (
	exploreCacheDuration = 30 * time.Minute
	maxExploreRequest    = 4 << 10
	maxOverpassResponse  = 16 << 20

	// ExploreSearchesPerMinute is how many searches one user can have sent to
	// the Overpass server in a minute. Public servers block a sender that asks
	// too much, and to them every search comes from this one server. Searches
	// answered from the cache do not count. The explorer sends one for each
	// category, so this is about fifteen full searches.
	ExploreSearchesPerMinute = 60
)

// Public Overpass servers queue queries when busy, so allow for the wait as
// well as the query's own time limit.
var overpassClient = &http.Client{Timeout: (explore.QueryTimeoutSeconds + 35) * time.Second}

type explorePlacesRequest struct {
	// DestinationId names one of the trip's destinations to search around.
	// Without it, Latitude and Longitude are the center of the search.
	DestinationId string   `json:"destinationId"`
	Latitude      *float64 `json:"latitude"`
	Longitude     *float64 `json:"longitude"`
	Radius        int      `json:"radius"`
	Categories    []string `json:"categories"`
	Name          string   `json:"name"`
}

// ExplorePlaces finds things to do around a trip destination or a point, using
// the Overpass endpoint the administrator configured. The query is built here
// from a fixed set of categories, never taken from the request.
func ExplorePlaces(e *core.RequestEvent) error {
	config := settings.FetchPlacesExplorer(e.App)
	if !config.Enabled {
		return e.JSON(http.StatusServiceUnavailable, map[string]string{"error": "the places explorer is not enabled"})
	}

	var payload explorePlacesRequest
	if err := json.NewDecoder(io.LimitReader(e.Request.Body, maxExploreRequest)).Decode(&payload); err != nil {
		return e.BadRequestError("invalid request body", nil)
	}

	search := explore.Search{Radius: payload.Radius, Categories: payload.Categories, Name: payload.Name}
	switch {
	case payload.DestinationId != "":
		trip, _ := e.Get("trip").(*core.Record)
		lat, lon, ok := destinationCoordinates(trip, payload.DestinationId)
		if !ok {
			return e.BadRequestError("the destination is not part of this trip or has no coordinates", nil)
		}
		search.Latitude, search.Longitude = lat, lon
	case payload.Latitude != nil && payload.Longitude != nil:
		search.Latitude, search.Longitude = *payload.Latitude, *payload.Longitude
	default:
		return e.BadRequestError("a destinationId or a latitude and longitude is required", nil)
	}

	search, err := search.Normalize()
	if err != nil {
		return e.BadRequestError(err.Error(), nil)
	}

	cacheKey := search.CacheKey(config.OverpassUrl)
	if cached, found := cache.Get(cacheKey); found {
		if places, ok := cached.([]explore.Place); ok {
			return e.JSON(http.StatusOK, map[string]any{"places": places})
		}
	}

	if e.Auth != nil && cache.Count("explore-searches-"+e.Auth.Id, time.Minute) > ExploreSearchesPerMinute {
		return e.TooManyRequestsError("Too many searches. Try again in a minute.", nil)
	}

	places, err := queryOverpass(e.Request, config.OverpassUrl, search)
	if err != nil {
		e.App.Logger().Error("Overpass query failed", "endpoint", config.OverpassUrl, "error", err)
		return e.JSON(http.StatusBadGateway, map[string]string{"error": "the places service could not be reached"})
	}

	cache.Set(cacheKey, places, exploreCacheDuration)
	return e.JSON(http.StatusOK, map[string]any{"places": places})
}

type overpassError struct {
	status int
	body   string
}

func (err overpassError) Error() string {
	return "overpass returned " + strconv.Itoa(err.status) + ": " + err.body
}

func queryOverpass(incoming *http.Request, endpoint string, search explore.Search) ([]explore.Place, error) {
	form := url.Values{"data": {explore.BuildQuery(search)}}
	request, err := http.NewRequestWithContext(incoming.Context(), http.MethodPost, endpoint, strings.NewReader(form.Encode()))
	if err != nil {
		return nil, err
	}
	request.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	useragent.Apply(request)

	response, err := overpassClient.Do(request)
	if err != nil {
		return nil, err
	}
	defer response.Body.Close()

	body, err := io.ReadAll(io.LimitReader(response.Body, maxOverpassResponse))
	if err != nil {
		return nil, err
	}
	if response.StatusCode != http.StatusOK {
		snippet := string(body)
		if len(snippet) > 300 {
			snippet = snippet[:300]
		}
		return nil, overpassError{status: response.StatusCode, body: snippet}
	}
	return explore.ParseResponse(body, search)
}

func destinationCoordinates(trip *core.Record, destinationId string) (float64, float64, bool) {
	if trip == nil {
		return 0, 0, false
	}
	var destinations []bt.Destination
	if err := trip.UnmarshalJSONField("destinations", &destinations); err != nil {
		return 0, 0, false
	}
	for _, destination := range destinations {
		if destination.Id != destinationId {
			continue
		}
		lat, latErr := strconv.ParseFloat(strings.TrimSpace(destination.Latitude), 64)
		lon, lonErr := strconv.ParseFloat(strings.TrimSpace(destination.Longitude), 64)
		return lat, lon, latErr == nil && lonErr == nil
	}
	return 0, 0, false
}
