package build

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"gazetteer/osm"
	"gazetteer/squares"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"sync"
)

// The points of interest of the world do not have to fit in memory: they are
// first dealt out over this many files, by square, and then read one at a time.
const piles = 128

type line struct {
	Square string      `json:"s"`
	Poi    squares.Poi `json:"p"`
}

type pile struct {
	sync.Mutex
	file   *os.File
	writer *bufio.Writer
}

type splitter struct {
	folder string
	wanted osm.Set
	piles  [piles]*pile
}

func newSplitter(folder string, wanted osm.Set) (*splitter, error) {
	if err := os.RemoveAll(folder); err != nil {
		return nil, err
	}
	if err := os.MkdirAll(folder, 0o755); err != nil {
		return nil, err
	}
	s := &splitter{folder: folder, wanted: wanted}
	for i := range s.piles {
		file, err := os.Create(filepath.Join(folder, fmt.Sprintf("%03d.jsonl", i)))
		if err != nil {
			return nil, err
		}
		s.piles[i] = &pile{file: file, writer: bufio.NewWriterSize(file, 1<<18)}
	}
	return s, nil
}

func pileOf(square squares.Square) int {
	return ((square.Row*7+square.Column)%piles + piles) % piles
}

// add reads GeoJSON features, one on each line, and deals them out. It returns
// how many lines it could not read.
func (s *splitter) add(ctx context.Context, features io.Reader) (skipped int, err error) {
	work, cancel := context.WithCancelCause(ctx)
	defer cancel(nil)

	lines := make(chan []byte, 1024)
	var group sync.WaitGroup
	var mutex sync.Mutex
	for range runtime.GOMAXPROCS(0) {
		group.Go(func() {
			for text := range lines {
				found, err := read(text, s.wanted)
				if err != nil {
					// One odd shape is no reason to have no files at all
					mutex.Lock()
					skipped++
					mutex.Unlock()
					continue
				}
				for _, p := range found {
					if err := s.put(p); err != nil {
						cancel(err)
						return
					}
				}
			}
		})
	}

	reader := bufio.NewReaderSize(features, 1<<20)
	for work.Err() == nil {
		var text []byte
		text, err = reader.ReadBytes('\n')
		if text = bytes.Trim(text, "\x1e \r\n"); len(text) > 0 {
			select {
			case lines <- text:
			case <-work.Done():
			}
		}
		if err != nil {
			break
		}
	}
	close(lines)
	group.Wait()
	if cause := context.Cause(work); cause != nil {
		return skipped, cause
	}
	if err == io.EOF {
		err = nil
	}
	return skipped, err
}

func (s *splitter) put(p placed) error {
	text, err := json.Marshal(line{p.square.Name(), p.poi})
	if err != nil {
		return err
	}
	target := s.piles[pileOf(p.square)]
	target.Lock()
	defer target.Unlock()
	_, err = target.writer.Write(append(text, '\n'))
	return err
}

// each calls use with the points of interest of every square, once each square.
func (s *splitter) each(use func(squares.Square, []squares.Poi) error) error {
	for _, p := range s.piles {
		if err := p.writer.Flush(); err != nil {
			return err
		}
		if _, err := p.file.Seek(0, io.SeekStart); err != nil {
			return err
		}
		bySquare := map[string]map[string]squares.Poi{}
		decoder := json.NewDecoder(bufio.NewReaderSize(p.file, 1<<20))
		for {
			var l line
			if err := decoder.Decode(&l); err == io.EOF {
				break
			} else if err != nil {
				return err
			}
			if bySquare[l.Square] == nil {
				bySquare[l.Square] = map[string]squares.Poi{}
			}
			// Neighbouring countries both have what lies on their border, and one
			// file can be a little newer. Which one wins must not depend on chance,
			// or the square would look changed each time.
			if other, twice := bySquare[l.Square][l.Poi.Id]; !twice || fmt.Sprint(l.Poi) > fmt.Sprint(other) {
				bySquare[l.Square][l.Poi.Id] = l.Poi
			}
		}
		for name, byId := range bySquare {
			square, err := squares.Parse(name)
			if err != nil {
				return err
			}
			pois := make([]squares.Poi, 0, len(byId))
			for _, poi := range byId {
				pois = append(pois, poi)
			}
			if err := use(square, pois); err != nil {
				return err
			}
		}
	}
	return nil
}

func (s *splitter) close() {
	for _, p := range s.piles {
		if p != nil {
			_ = p.file.Close()
		}
	}
	_ = os.RemoveAll(s.folder)
}
