package cache

import (
	"github.com/patrickmn/go-cache"
	"time"
)

var localCache *cache.Cache

func InitCache() {
	localCache = cache.New(5*time.Minute, 10*time.Minute)
}

func Set(key string, value interface{}, expiration time.Duration) {
	localCache.Set(key, value, expiration)
}

func Get(key string) (interface{}, bool) {
	return localCache.Get(key)
}

// Count adds one to the count kept under key and returns it. The count starts
// again once window has passed since the first.
func Count(key string, window time.Duration) int {
	if localCache.Add(key, 1, window) == nil {
		return 1
	}
	count, err := localCache.IncrementInt(key, 1)
	if err != nil {
		// It ran out between the two calls
		localCache.Set(key, 1, window)
		return 1
	}
	return count
}
