// Package build makes the files Gazetteer publishes out of OpenStreetMap's.
package build

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"gazetteer/osm"
	"gazetteer/places"
	"io"
	"log/slog"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"time"
)

// Builder makes the files. Data holds everything it keeps between runs: the
// OpenStreetMap files under source, and what is published under public.
type Builder struct {
	Data      string
	Areas     []string
	ExtraTags []string
	Log       *slog.Logger

	// Where the OpenStreetMap files come from
	PlanetURL   string
	ExtractsURL string

	// RetryWait is how long to wait before going on with a download.
	RetryWait time.Duration
	// Now is the time, Dated is how recent the data of an area is, and Features
	// gives its features. Places gives what the list of places is made of. Tests
	// set them.
	Now      func() time.Time
	Dated    func(ctx context.Context, area string) (time.Time, error)
	Features func(ctx context.Context, area string, wanted osm.Set, use func(io.Reader) error) error
	Places   func(ctx context.Context, use func(io.Reader) error) error
}

// The addresses the files come from.
const (
	DefaultPlanetURL   = "https://planet.openstreetmap.org/pbf/planet-latest.osm.pbf"
	DefaultExtractsURL = "https://download.geofabrik.de"
)

// Public is the folder to serve.
func (b *Builder) Public() string {
	return filepath.Join(b.Data, "public")
}

func (b *Builder) work() string {
	return filepath.Join(b.Data, "work")
}

// state is what a run leaves for the next one.
type state struct {
	Finished time.Time `json:"finished"`
	// Data is how recent the OpenStreetMap data was. It is zero when that is not
	// known, as Bytes is in what older versions left.
	Data time.Time `json:"data"`
	// Made says what the files were made of: with other areas or tags they are
	// due at once, and may differ as much as they like.
	Made    string `json:"made"`
	Squares int    `json:"squares"`
	Pois    int    `json:"pois"`
	Bytes   int64  `json:"bytes"`
	// Retired are the files that were replaced, and when.
	Retired map[string]time.Time `json:"retired"`
}

func (b *Builder) statePath() string {
	return filepath.Join(b.Data, "state.json")
}

func (b *Builder) readState() state {
	var s state
	if content, err := os.ReadFile(b.statePath()); err == nil {
		_ = json.Unmarshal(content, &s)
	}
	if s.Retired == nil {
		s.Retired = map[string]time.Time{}
	}
	return s
}

func (b *Builder) made() string {
	return strings.Join(b.Areas, ",") + " " + strings.Join(osm.NewSet(b.ExtraTags...).List(), ",") + " " + strconv.Itoa(osm.Edition)
}

// Due tells how long it is until the next run is due.
func (b *Builder) Due(every time.Duration) time.Duration {
	s := b.readState()
	if s.Finished.IsZero() || s.Made != b.made() {
		return 0
	}
	return max(0, s.Finished.Add(every).Sub(b.Now()))
}

// Run brings the OpenStreetMap files up to date and publishes what changed.
func (b *Builder) Run(ctx context.Context) error {
	if err := CheckAreas(b.Areas); err != nil {
		return err
	}
	started := b.Now()
	wanted := osm.NewSet(b.ExtraTags...)

	pieces, err := newSplitter(filepath.Join(b.work(), "piles"), wanted)
	if err != nil {
		return err
	}
	defer pieces.close()

	features := b.Features
	if features == nil {
		features = b.osmiumFeatures
	}
	for _, area := range b.Areas {
		skipped := 0
		err := features(ctx, area, wanted, func(source io.Reader) (err error) {
			skipped, err = pieces.add(ctx, source)
			return err
		})
		if err != nil {
			return fmt.Errorf("%s: %w", area, err)
		}
		b.Log.Info("read the area", "area", area, "skipped", skipped)
	}

	covered, partial, err := b.coverage(ctx, b.Areas)
	if err != nil {
		return err
	}
	result, err := b.publish(pieces, wanted, covered, partial, b.dataFrom(ctx))
	if err != nil {
		return err
	}
	b.Log.Info("published", "squares", result.squares, "pois", result.pois, "changed", result.changed,
		"kilobytes", result.bytes>>10, "deleted", result.deleted, "took", b.Now().Sub(started).Round(time.Second))
	return b.makePlaces(ctx)
}

// makePlaces publishes the list of places Surmai comes with. It takes the whole
// world, so a Gazetteer of some areas has none.
func (b *Builder) makePlaces(ctx context.Context) error {
	if !slices.Contains(b.Areas, Planet) {
		return nil
	}
	pick := b.Places
	if pick == nil {
		pick = func(ctx context.Context, use func(io.Reader) error) error {
			return b.pick(ctx, Planet, places.Filter, nil, use)
		}
	}
	started := b.Now()
	b.Log.Info("making the list of places")
	err := pick(ctx, func(source io.Reader) error {
		content, count, err := places.Make(source)
		if err != nil {
			return err
		}
		b.Log.Info("published the list of places", "places", count, "kilobytes", len(content)>>10, "took", b.Now().Sub(started).Round(time.Second))
		return writeFile(filepath.Join(b.Public(), filepath.FromSlash(places.Path)), content)
	})
	if err != nil {
		return fmt.Errorf("the list of places: %w", err)
	}
	return nil
}

// osmiumFeatures has osmium pick the points of interest out of the area's file
// and write them as GeoJSON.
func (b *Builder) osmiumFeatures(ctx context.Context, area string, wanted osm.Set, use func(io.Reader) error) error {
	if err := b.fetchSource(ctx, area); err != nil {
		return err
	}
	filter := []string{}
	keys := wanted.ByKey()
	names := make([]string, 0, len(keys))
	for key := range keys {
		names = append(names, key)
	}
	slices.Sort(names)
	for _, key := range names {
		filter = append(filter, "nwr/"+key+"="+strings.Join(keys[key], ","))
	}
	b.Log.Info("picking the points of interest and dividing them into squares", "area", area)
	return b.pick(ctx, area, filter, append(osm.UsedKeys(), names...), use)
}

// pick has osmium take what the filter says out of the area's file, and hands
// over the GeoJSON it makes of it, with these tags or else with all.
func (b *Builder) pick(ctx context.Context, area string, filter, tags []string, use func(io.Reader) error) error {
	if err := os.MkdirAll(b.work(), 0o755); err != nil {
		return err
	}
	picked := filepath.Join(b.work(), "picked.osm.pbf")
	defer os.Remove(picked)
	arguments := append([]string{"tags-filter", b.sourcePath(area), "-o", picked, "--overwrite"}, filter...)
	if output, err := exec.CommandContext(ctx, "osmium", arguments...).CombinedOutput(); err != nil {
		return fmt.Errorf("osmium tags-filter: %w: %s", err, lastLine(output))
	}

	// A closed way is a shape and not also a line, so nothing comes twice
	settings := map[string]any{"area_tags": true, "linear_tags": false}
	if tags != nil {
		settings["include_tags"] = tags
	}
	config, err := json.Marshal(settings)
	if err != nil {
		return err
	}
	configPath := filepath.Join(b.work(), "export.json")
	if err := os.WriteFile(configPath, config, 0o644); err != nil {
		return err
	}
	defer os.Remove(configPath)

	export := exec.CommandContext(ctx, "osmium", "export", picked, "--config", configPath,
		"--output-format", "geojsonseq", "--add-unique-id", "type_id", "--output", "-")
	var complaints bytes.Buffer
	export.Stderr = &complaints
	output, err := export.StdoutPipe()
	if err != nil {
		return err
	}
	if err := export.Start(); err != nil {
		return err
	}
	useErr := use(output)
	if useErr != nil {
		_ = export.Process.Kill()
	}
	waitErr := export.Wait()
	if useErr != nil {
		return useErr
	}
	if waitErr != nil {
		return fmt.Errorf("osmium export: %w: %s", waitErr, lastLine(complaints.Bytes()))
	}
	return nil
}

// ErrTooFew is returned when far less was found than the last time.
var ErrTooFew = errors.New("far fewer points of interest than the last time, so nothing is published; if that is right, delete state.json")
