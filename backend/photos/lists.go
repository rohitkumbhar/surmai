package photos

import (
	"backend/immich"
	"context"
	"sync"
	"time"
)

// lists remembers the photos of each album for a few minutes. Everyone who
// opens a trip, and every picture on it, asks for them.
var lists = &listCache{entries: map[immich.Session]*entry{}}

type listCache struct {
	mu      sync.Mutex
	entries map[immich.Session]*entry
}

type entry struct {
	// ready is closed once result is there
	ready  chan struct{}
	result listed
	until  time.Time
}

// get returns what is remembered for a link, or loads it. Whoever asks while it
// loads waits for the same answer, and loading goes on when the first to ask
// goes away.
func (cache *listCache) get(
	ctx context.Context, session immich.Session, load func(context.Context) (listed, time.Duration),
) listed {
	cache.mu.Lock()
	now := time.Now()
	found := cache.entries[session]
	if found == nil || (!found.until.IsZero() && now.After(found.until)) {
		for key, old := range cache.entries {
			if !old.until.IsZero() && now.After(old.until) {
				delete(cache.entries, key)
			}
		}
		found = &entry{ready: make(chan struct{})}
		cache.entries[session] = found
		go func(e *entry) {
			loadCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), listTimeout)
			defer cancel()
			result, keep := listed{state: StateUnreachable}, keepFailed
			defer func() {
				cache.mu.Lock()
				e.result, e.until = result, time.Now().Add(keep)
				cache.mu.Unlock()
				close(e.ready)
			}()
			result, keep = load(loadCtx)
		}(found)
	}
	cache.mu.Unlock()

	select {
	case <-found.ready:
		return found.result
	case <-ctx.Done():
		return listed{state: StateUnreachable}
	}
}

// Forget drops what is remembered for a link, such as after it was added again.
func Forget(session immich.Session) {
	lists.mu.Lock()
	defer lists.mu.Unlock()
	delete(lists.entries, session)
}
