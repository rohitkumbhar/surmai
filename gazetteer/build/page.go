package build

import (
	"bytes"
	"context"
	"fmt"
	"gazetteer/squares"
	"html/template"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

// WritePage writes the page at / anew from what the last run left, so a new
// version of the page does not have to wait for the next run.
func (b *Builder) WritePage() error {
	s := b.readState()
	if s.Finished.IsZero() {
		return nil
	}
	return b.writePage(s)
}

// writePage says what is published. All of it is known when a run ends, so
// nothing has to be counted when somebody looks, and any web server can serve it.
func (b *Builder) writePage(s state) error {
	// The areas of the files that are there. Those that are set may be newer.
	areas, _, _ := strings.Cut(s.Made, " ")
	var content bytes.Buffer
	err := page.Execute(&content, map[string]any{
		"State": s, "Areas": strings.ReplaceAll(areas, ",", ", "), "Index": squares.IndexPath,
	})
	if err != nil {
		return err
	}
	return writeFile(filepath.Join(b.Public(), "index.html"), content.Bytes())
}

// dataFrom is how recent the OpenStreetMap data is, for the area where it is
// the oldest, or zero when a file does not say. That is not when the run was: it
// uses the file as it is when the changes cannot be applied.
func (b *Builder) dataFrom(ctx context.Context) time.Time {
	dated := b.Dated
	if dated == nil {
		dated = b.osmiumDate
	}
	var oldest time.Time
	for _, area := range b.Areas {
		date, err := dated(ctx, area)
		if err != nil {
			b.Log.Warn("the file does not say how recent its data is", "area", area, "error", err)
			return time.Time{}
		}
		if oldest.IsZero() || date.Before(oldest) {
			oldest = date
		}
	}
	return oldest.UTC()
}

// osmiumDate reads the date in the header of the area's file, and not the rest.
func (b *Builder) osmiumDate(ctx context.Context, area string) (time.Time, error) {
	output, err := exec.CommandContext(ctx, "osmium", "fileinfo", "--no-progress",
		"--get", "header.option.osmosis_replication_timestamp", b.sourcePath(area)).Output()
	if err != nil {
		return time.Time{}, err
	}
	return time.Parse(time.RFC3339, strings.TrimSpace(string(output)))
}

var page = template.Must(template.New("page").Funcs(template.FuncMap{
	"count": func(n int) string {
		text := strconv.Itoa(n)
		for i := len(text) - 3; i > 0; i -= 3 {
			text = text[:i] + "," + text[i:]
		}
		return text
	},
	"size": func(bytes int64) string {
		return fmt.Sprintf("%.1f MB", max(0.1, float64(bytes)/1e6))
	},
	"date":    func(t time.Time) string { return t.UTC().Format("2 January 2006, 15:04 UTC") },
	"machine": func(t time.Time) string { return t.UTC().Format(time.RFC3339) },
}).Parse(`<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>Gazetteer</title>
<style>
body { font-family: sans-serif; max-width: 40em; margin: 3em auto; padding: 0 1em; line-height: 1.6 }
dl { display: grid; grid-template-columns: max-content 1fr; gap: 0.25em 1.5em }
dt { font-weight: bold }
dd { margin: 0; overflow-wrap: anywhere }
</style>
<body>
<h1>Gazetteer</h1>
<p>Points of interest for the destination explorer of
<a href="https://github.com/rohitkumbhar/surmai">Surmai</a>, one file for each square of the map.
To use it, enter this address in Surmai under Site Settings → Destination explorer.</p>
<dl>
{{- with .State}}
{{- if not .Data.IsZero}}
<dt>Map data from</dt><dd><time datetime="{{machine .Data}}">{{date .Data}}</time></dd>
{{- end}}
<dt>Files made</dt><dd><time datetime="{{machine .Finished}}">{{date .Finished}}</time></dd>
<dt>Points of interest</dt><dd>{{count .Pois}}</dd>
<dt>Files</dt><dd>{{count .Squares}}{{if .Bytes}}, {{size .Bytes}}{{end}}</dd>
{{- end}}
<dt>Areas</dt><dd>{{.Areas}}</dd>
<dt>Index</dt><dd><a href="{{.Index}}">{{.Index}}</a></dd>
</dl>
<p>The data is © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>, available under the
<a href="https://opendatacommons.org/licenses/odbl/">Open Database License</a>.</p>
`))
