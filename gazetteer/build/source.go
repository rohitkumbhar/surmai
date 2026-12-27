package build

import (
	"context"
	"crypto/md5"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"time"
)

// Planet is the name of the area that is the whole world.
const Planet = "planet"

const userAgent = "surmai-gazetteer (+https://github.com/rohitkumbhar/surmai)"

// Areas are named as Geofabrik names them, such as europe/france.
var areaName = regexp.MustCompile(`^[a-z0-9-]+(/[a-z0-9-]+)*$`)

// CheckAreas tells whether the names can be areas.
func CheckAreas(areas []string) error {
	if len(areas) == 0 {
		return errors.New("no area to build: give planet, or areas such as europe/france")
	}
	for _, area := range areas {
		if !areaName.MatchString(area) {
			return fmt.Errorf("%q is not the name of an area", area)
		}
		if area == Planet && len(areas) > 1 {
			return errors.New("planet has every other area in it, so it has to be the only one")
		}
	}
	return nil
}

func (b *Builder) sourcePath(area string) string {
	return filepath.Join(b.Data, "source", strings.ReplaceAll(area, "/", "_")+".osm.pbf")
}

func (b *Builder) sourceURL(area string) string {
	if area == Planet {
		return b.PlanetURL
	}
	return b.ExtractsURL + "/" + area + "-latest.osm.pbf"
}

// tooOld is when a file that cannot be brought up to date is downloaded again.
// OpenStreetMap keeps its changes for longer, but pyosmium refuses to apply more
// than 90 days of them.
const tooOld = 60 * 24 * time.Hour

// errUnreadable is returned when pyosmium can make nothing of the file.
var errUnreadable = errors.New("the file cannot be read")

// fetchSource makes sure there is a recent file of the area: it brings the one
// there is up to date with OpenStreetMap's changes, or downloads it. The file of
// the world is close to 100 GB, so a fault that may be gone at the next run is no
// reason to download it again.
func (b *Builder) fetchSource(ctx context.Context, area string) error {
	path := b.sourcePath(area)
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	// A run that was stopped leaves the file it was writing
	left, _ := filepath.Glob(filepath.Join(filepath.Dir(path), "tmp*-"+filepath.Base(path)))
	for _, name := range left {
		_ = os.Remove(name)
	}

	if _, err := os.Stat(path); err == nil {
		b.Log.Info("applying the changes since the last time", "area", area)
		err := b.applyChanges(ctx, path)
		if err == nil || ctx.Err() != nil {
			return ctx.Err()
		}
		// It is newer than before if some of the changes were applied
		info, statErr := os.Stat(path)
		if statErr == nil && !errors.Is(err, errUnreadable) && b.Now().Sub(info.ModTime()) < tooOld {
			b.Log.Warn("could not apply the changes, so the file is used as it is", "area", area, "error", err)
			return nil
		}
		b.Log.Warn("could not apply the changes, so the file is downloaded again", "area", area, "error", err)
	}

	b.Log.Info("downloading", "area", area, "url", b.sourceURL(area))
	if err := b.download(ctx, b.sourceURL(area), path); err != nil {
		return fmt.Errorf("download %s: %w", area, err)
	}
	// The world file is up to a week old when it is published
	if err := b.applyChanges(ctx, path); err != nil {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		b.Log.Warn("could not apply the latest changes, so the file is used as it is", "area", area, "error", err)
	}
	return nil
}

// applyChanges runs pyosmium-up-to-date until nothing is left to apply. It
// writes a new file beside the old one, and replaces it at the end. The time of
// the file says when it was last up to date.
func (b *Builder) applyChanges(ctx context.Context, path string) error {
	const runs = 20
	for run := 1; run <= runs; run++ {
		command := exec.CommandContext(ctx, "pyosmium-up-to-date", "--size", "2000", "--tmpdir", filepath.Dir(path), path)
		output, err := command.CombinedOutput()
		if err == nil {
			return os.Chtimes(path, b.Now(), b.Now())
		}
		var exit *exec.ExitError
		if !errors.As(err, &exit) {
			return err
		}
		switch exit.ExitCode() {
		case 1:
			b.Log.Info("applied some of the changes, and there are more", "run", run)
		case 2:
			return fmt.Errorf("%w: %s", errUnreadable, lastLine(output))
		default:
			return fmt.Errorf("%w: %s", err, lastLine(output))
		}
	}
	return errors.New("there are too many changes since the file was made")
}

func lastLine(output []byte) string {
	lines := strings.Split(strings.TrimSpace(string(output)), "\n")
	return lines[len(lines)-1]
}

// download fetches a file, going on where an earlier try stopped, and checks it.
func (b *Builder) download(ctx context.Context, url, path string) error {
	part, from := path+".part", path+".part.url"

	// "latest" leads to a file with a date in its name. Going on with a part of
	// one file from another would give neither.
	final, err := b.resolve(ctx, url)
	if err != nil {
		return err
	}
	if started, _ := os.ReadFile(from); string(started) != final {
		_ = os.Remove(part)
		if err := os.WriteFile(from, []byte(final), 0o644); err != nil {
			return err
		}
	}

	const tries = 50
	for try := 1; ; try++ {
		done, err := b.downloadRest(ctx, final, part)
		if done {
			break
		}
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if try == tries {
			return fmt.Errorf("gave up after %d tries: %w", tries, err)
		}
		b.Log.Warn("the download stopped and goes on in a moment", "error", err)
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(b.retryWait()):
		}
	}

	if err := b.checkSum(ctx, url, part); err != nil {
		_ = os.Remove(part)
		return err
	}
	_ = os.Remove(from)
	return os.Rename(part, path)
}

func (b *Builder) retryWait() time.Duration {
	if b.RetryWait > 0 {
		return b.RetryWait
	}
	return 15 * time.Second
}

func (b *Builder) request(ctx context.Context, method, url string) (*http.Request, error) {
	request, err := http.NewRequestWithContext(ctx, method, url, nil)
	if err != nil {
		return nil, err
	}
	request.Header.Set("User-Agent", userAgent)
	return request, nil
}

func (b *Builder) resolve(ctx context.Context, url string) (string, error) {
	request, err := b.request(ctx, http.MethodHead, url)
	if err != nil {
		return "", err
	}
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		return "", err
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return "", fmt.Errorf("%s answered %s", url, response.Status)
	}
	return response.Request.URL.String(), nil
}

func (b *Builder) downloadRest(ctx context.Context, url, part string) (done bool, err error) {
	target, err := os.OpenFile(part, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o644)
	if err != nil {
		return false, err
	}
	defer target.Close()
	info, err := target.Stat()
	if err != nil {
		return false, err
	}

	request, err := b.request(ctx, http.MethodGet, url)
	if err != nil {
		return false, err
	}
	if info.Size() > 0 {
		request.Header.Set("Range", fmt.Sprintf("bytes=%d-", info.Size()))
	}
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		return false, err
	}
	defer response.Body.Close()

	switch response.StatusCode {
	case http.StatusPartialContent:
	case http.StatusRequestedRangeNotSatisfiable:
		// It was already complete
		return true, nil
	case http.StatusOK:
		if err := target.Truncate(0); err != nil {
			return false, err
		}
	default:
		return false, fmt.Errorf("%s answered %s", url, response.Status)
	}
	if _, err := io.Copy(target, response.Body); err != nil {
		return false, err
	}
	return true, target.Close()
}

// checkSum compares the file with the MD5 sum published beside it. It finds
// damage, not a file somebody put there on purpose.
func (b *Builder) checkSum(ctx context.Context, url, path string) error {
	published, err := b.get(ctx, url+".md5")
	if err != nil {
		return fmt.Errorf("read the checksum: %w", err)
	}
	want, _, _ := strings.Cut(strings.TrimSpace(string(published)), " ")

	source, err := os.Open(path)
	if err != nil {
		return err
	}
	defer source.Close()
	sum := md5.New()
	if _, err := io.Copy(sum, source); err != nil {
		return err
	}
	if got := hex.EncodeToString(sum.Sum(nil)); got != want {
		return fmt.Errorf("the checksum is %s and should be %s", got, want)
	}
	return nil
}

// get reads a small file.
func (b *Builder) get(ctx context.Context, url string) ([]byte, error) {
	request, err := b.request(ctx, http.MethodGet, url)
	if err != nil {
		return nil, err
	}
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		return nil, err
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("%s answered %s", url, response.Status)
	}
	return io.ReadAll(io.LimitReader(response.Body, 16<<20))
}
