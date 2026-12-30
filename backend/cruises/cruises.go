// Package cruises reads the ports of call of a cruise, which the web app keeps
// in the metadata of its transportation.
package cruises

import (
	"backend/localtime"
	"sort"
	"strings"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/tools/types"
)

// PortCall is a stop of a cruise. Its times are ship time, the time on board,
// with no time zone: they are kept as written, like other local times.
type PortCall struct {
	Port      string
	Arrival   time.Time // zero when not given
	AllAboard time.Time // zero when not given
	Tender    bool
}

// PortCalls gives the ports of a cruise in the order the ship calls at them.
// Ports without a name are left out.
func PortCalls(metadata map[string]any) []PortCall {
	list, _ := metadata["portCalls"].([]any)
	calls := []PortCall{}
	for _, item := range list {
		entry, _ := item.(map[string]any)
		place, _ := entry["place"].(map[string]any)
		name, _ := place["name"].(string)
		if strings.TrimSpace(name) == "" {
			continue
		}
		tender, _ := entry["tender"].(bool)
		calls = append(calls, PortCall{
			Port:      strings.TrimSpace(name),
			Arrival:   wallTime(entry["arrival"]),
			AllAboard: wallTime(entry["allAboard"]),
			Tender:    tender,
		})
	}
	sort.SliceStable(calls, func(i, j int) bool { return calls[i].Arrival.Before(calls[j].Arrival) })
	return calls
}

func wallTime(value any) time.Time {
	text, _ := value.(string)
	parsed, err := types.ParseDateTime(text)
	if err != nil || parsed.IsZero() {
		return time.Time{}
	}
	return localtime.Wall(parsed.Time())
}
