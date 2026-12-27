package build

import (
	"encoding/json"
	"fmt"
	"gazetteer/osm"
	"gazetteer/squares"
	"os"
	"path/filepath"
	"time"
)

// Replaced files stay this long, for servers that still go by an older index.
const keepRetired = 30 * 24 * time.Hour

// A run that finds less than this share of what the last one did is more
// likely to be wrong than the world is to have changed.
const leastShare = 0.9

type published struct {
	squares, pois, changed, deleted int
	bytes                           int64
}

// publish writes the files of the squares that changed, then the index, and
// last deletes what was replaced long ago. In that order an index never names a
// file that is not there.
func (b *Builder) publish(pieces *splitter, wanted osm.Set, covered, partial map[squares.Square]bool, data time.Time) (published, error) {
	var result published
	now := b.Now().UTC()
	last := b.readState()

	folder := filepath.Join(b.Public(), squares.Folder, "squares")
	if err := os.MkdirAll(folder, 0o755); err != nil {
		return result, err
	}
	index := &squares.Index{
		Version: squares.Version, Updated: now.Format(time.RFC3339),
		Areas: b.Areas, Tags: wanted.List(), Squares: map[string]string{},
	}
	err := pieces.each(func(square squares.Square, pois []squares.Poi) error {
		content, fingerprint, err := squares.Encode(square, index.Updated, pois)
		if err != nil {
			return err
		}
		index.Squares[square.Name()] = fingerprint
		result.squares++
		result.pois += len(pois)

		path := filepath.Join(b.Public(), filepath.FromSlash(squares.Path(square.Name(), fingerprint)))
		if info, err := os.Stat(path); err == nil {
			result.bytes += info.Size()
			return nil
		}
		result.changed++
		result.bytes += int64(len(content))
		return writeFile(path, content)
	})
	if err != nil {
		return result, err
	}

	if last.Made == b.made() &&
		(float64(result.squares) < leastShare*float64(last.Squares) || float64(result.pois) < leastShare*float64(last.Pois)) {
		return result, fmt.Errorf("%w (%d in %d squares, and %d in %d before)",
			ErrTooFew, result.pois, result.squares, last.Pois, last.Squares)
	}

	// A small island can lie in a square that no point of the outline was found in
	for name := range index.Squares {
		if square, err := squares.Parse(name); err == nil && covered != nil && !covered[square] {
			partial[square] = true
		}
	}
	index.Covered, index.Partial = names(covered), names(partial)

	content, err := index.Encode()
	if err != nil {
		return result, err
	}
	if err := writeFile(filepath.Join(b.Public(), squares.IndexPath), content); err != nil {
		return result, err
	}

	result.deleted, err = b.clean(folder, index, last.Retired, now)
	if err != nil {
		return result, err
	}
	next := state{
		Finished: now, Data: data, Made: b.made(),
		Squares: result.squares, Pois: result.pois, Bytes: result.bytes, Retired: last.Retired,
	}
	if err := b.writePage(next); err != nil {
		return result, err
	}
	content, err = json.MarshalIndent(next, "", "  ")
	if err != nil {
		return result, err
	}
	return result, writeFile(b.statePath(), content)
}

// clean notes the files the index no longer names, and deletes those that were
// noted long enough ago.
func (b *Builder) clean(folder string, index *squares.Index, retired map[string]time.Time, now time.Time) (int, error) {
	current := make(map[string]bool, len(index.Squares))
	for square, fingerprint := range index.Squares {
		current[filepath.Base(squares.Path(square, fingerprint))] = true
	}
	entries, err := os.ReadDir(folder)
	if err != nil {
		return 0, err
	}
	deleted, there := 0, map[string]bool{}
	for _, entry := range entries {
		name := entry.Name()
		if current[name] {
			// A square can go back to what it was
			delete(retired, name)
			continue
		}
		since, known := retired[name]
		if !known {
			retired[name] = now
		} else if now.Sub(since) >= keepRetired {
			if err := os.Remove(filepath.Join(folder, name)); err != nil {
				return deleted, err
			}
			deleted++
			continue
		}
		there[name] = true
	}
	for name := range retired {
		if !there[name] {
			delete(retired, name)
		}
	}
	return deleted, nil
}

func names(set map[squares.Square]bool) []string {
	list := make(osm.Set, len(set))
	for square := range set {
		list[square.Name()] = true
	}
	return list.List()
}

// writeFile replaces a file at once, so nobody reads half of one.
func writeFile(path string, content []byte) error {
	temporary := path + ".new"
	if err := os.WriteFile(temporary, content, 0o644); err != nil {
		return err
	}
	return os.Rename(temporary, path)
}
