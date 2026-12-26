// Gazetteer makes small files of points of interest out of OpenStreetMap, for
// the destination explorer of Surmai, and serves them.
package main

import (
	"context"
	"errors"
	"fmt"
	"gazetteer/build"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"
)

const usage = `Gazetteer makes and serves the files of Surmai's destination explorer.

  gazetteer         serve the files, and make them now and on schedule
  gazetteer build   make them once
  gazetteer serve   only serve what is there

It is set up with environment variables:

  GAZETTEER_AREAS       planet, or areas of download.geofabrik.de such as
                        "europe/france, europe/switzerland"
  GAZETTEER_SCHEDULE    daily, weekly (the default) or monthly
  GAZETTEER_EXTRA_TAGS  more OpenStreetMap tags to keep, such as "craft=brewery"
  GAZETTEER_DATA        the folder for everything it keeps (default /data)
  GAZETTEER_LISTEN      the address to serve on (default :8080)
`

var schedules = map[string]time.Duration{
	"daily": 24 * time.Hour, "weekly": 7 * 24 * time.Hour, "monthly": 30 * 24 * time.Hour,
}

func main() {
	log := slog.New(slog.NewTextHandler(os.Stdout, nil))
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	command := ""
	if len(os.Args) > 1 {
		command = os.Args[1]
	}
	if err := run(ctx, command, log); err != nil && ctx.Err() == nil {
		log.Error(err.Error())
		os.Exit(1)
	}
}

func run(ctx context.Context, command string, log *slog.Logger) error {
	builder := &build.Builder{
		Data:        setting("GAZETTEER_DATA", "/data"),
		Areas:       list(os.Getenv("GAZETTEER_AREAS")),
		ExtraTags:   list(os.Getenv("GAZETTEER_EXTRA_TAGS")),
		PlanetURL:   setting("GAZETTEER_PLANET_URL", build.DefaultPlanetURL),
		ExtractsURL: strings.TrimRight(setting("GAZETTEER_EXTRACTS_URL", build.DefaultExtractsURL), "/"),
		Log:         log,
		Now:         time.Now,
	}
	for _, tag := range builder.ExtraTags {
		if key, value, ok := strings.Cut(tag, "="); !ok || key == "" || value == "" {
			return fmt.Errorf("GAZETTEER_EXTRA_TAGS: %q is not a tag such as craft=brewery", tag)
		}
	}
	every, ok := schedules[setting("GAZETTEER_SCHEDULE", "weekly")]
	if !ok {
		return errors.New("GAZETTEER_SCHEDULE has to be daily, weekly or monthly")
	}
	listen := setting("GAZETTEER_LISTEN", ":8080")

	switch command {
	case "build":
		return builder.Run(ctx)
	case "serve":
		return serve(ctx, listen, builder.Public(), log)
	case "":
		if err := build.CheckAreas(builder.Areas); err != nil {
			return fmt.Errorf("GAZETTEER_AREAS: %w", err)
		}
		if err := builder.WritePage(); err != nil {
			log.Warn("could not write the page", "error", err)
		}
		go keepUp(ctx, builder, every, log)
		return serve(ctx, listen, builder.Public(), log)
	default:
		fmt.Print(usage)
		return nil
	}
}

// keepUp makes the files whenever they are due. What is published stays as it
// is while a run is going or after one failed.
func keepUp(ctx context.Context, builder *build.Builder, every time.Duration, log *slog.Logger) {
	const afterFailure = time.Hour
	wait := builder.Due(every)
	for {
		if wait > 0 {
			log.Info("waiting for the next run", "in", wait.Round(time.Minute))
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(wait):
		}
		err := builder.Run(ctx)
		if ctx.Err() != nil {
			return
		}
		wait = builder.Due(every)
		if err != nil {
			log.Error("the run failed", "error", err)
			wait = max(wait, afterFailure)
		}
	}
}

func serve(ctx context.Context, listen, folder string, log *slog.Logger) error {
	server := &http.Server{Addr: listen, Handler: files(folder), ReadHeaderTimeout: 10 * time.Second}
	go func() {
		<-ctx.Done()
		closing, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = server.Shutdown(closing)
	}()
	log.Info("serving", "address", listen, "folder", folder)
	if err := server.ListenAndServe(); !errors.Is(err, http.ErrServerClosed) {
		return err
	}
	return nil
}

func setting(name, otherwise string) string {
	if value := strings.TrimSpace(os.Getenv(name)); value != "" {
		return value
	}
	return otherwise
}

func list(value string) []string {
	var parts []string
	for _, part := range strings.Split(value, ",") {
		if part = strings.TrimSpace(part); part != "" {
			parts = append(parts, part)
		}
	}
	return parts
}
