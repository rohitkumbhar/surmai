package build

import (
	"encoding/json"
	"errors"
	"fmt"
	"gazetteer/osm"
	"gazetteer/squares"
	"math"
	"strconv"
)

// feature is one line that osmium export writes.
type feature struct {
	Id       string            `json:"id"`
	Tags     map[string]string `json:"properties"`
	Geometry struct {
		Type        string          `json:"type"`
		Coordinates json.RawMessage `json:"coordinates"`
	} `json:"geometry"`
}

// An area larger than this is listed in every square it touches, because its
// middle can be far from where people are: a national park, say.
const largeKm = 5

// placed is a point of interest in one of the squares it belongs to.
type placed struct {
	square squares.Square
	poi    squares.Poi
}

// read makes the points of interest of a line. It returns none for things that
// are not points of interest.
func read(line []byte, wanted osm.Set) ([]placed, error) {
	var f feature
	if err := json.Unmarshal(line, &f); err != nil {
		return nil, err
	}
	// Before the shape, which takes far longer to read
	poi, ok := wanted.Poi("", 0, 0, f.Tags)
	if !ok {
		return nil, nil
	}
	id, err := elementId(f.Id)
	if err != nil {
		return nil, err
	}
	poi.Id = id

	shape, area, err := f.shape()
	if err != nil {
		return nil, fmt.Errorf("%s: %w", id, err)
	}
	low, high := shape.bounds()
	if math.IsInf(low[0], 0) {
		return nil, nil
	}
	if area && squares.DistanceKm(low[1], low[0], high[1], high[0]) > largeKm {
		if all := everySquare(shape, low, high, poi); len(all) > 0 {
			return all, nil
		}
	}
	poi.Lon, poi.Lat = (low[0]+high[0])/2, (low[1]+high[1])/2
	return []placed{{squares.At(poi.Lat, poi.Lon), poi}}, nil
}

// osmium numbers a shape made of a way as twice its id, and one made of a
// relation as twice its id plus one.
func elementId(id string) (string, error) {
	if len(id) < 2 {
		return "", fmt.Errorf("%q is not an id", id)
	}
	number, err := strconv.ParseInt(id[1:], 10, 64)
	if err != nil {
		return "", fmt.Errorf("%q is not an id", id)
	}
	switch {
	case id[0] == 'n':
		return fmt.Sprintf("node/%d", number), nil
	case id[0] == 'w':
		return fmt.Sprintf("way/%d", number), nil
	case id[0] == 'a' && number%2 == 0:
		return fmt.Sprintf("way/%d", number/2), nil
	case id[0] == 'a':
		return fmt.Sprintf("relation/%d", number/2), nil
	}
	return "", fmt.Errorf("%q is not an id", id)
}

func (f feature) shape() (shape outline, area bool, err error) {
	raw := f.Geometry.Coordinates
	switch f.Geometry.Type {
	case "Point":
		var p point
		err = json.Unmarshal(raw, &p)
		return outline{{p}}, false, err
	case "LineString":
		var line ring
		err = json.Unmarshal(raw, &line)
		return outline{line}, false, err
	case "Polygon":
		var polygon outline
		err = json.Unmarshal(raw, &polygon)
		return polygon, true, err
	case "MultiPolygon":
		var polygons []outline
		err = json.Unmarshal(raw, &polygons)
		for _, polygon := range polygons {
			shape = append(shape, polygon...)
		}
		return shape, true, err
	}
	return nil, false, errors.New("a shape of type " + f.Geometry.Type + " is not known")
}

// everySquare lists a large area in each square it touches, each time at a
// point of the area that is as near to the middle of the square as possible.
func everySquare(shape outline, low, high point, poi squares.Poi) []placed {
	const steps = 8
	// One that spans this much crosses the 180th meridian and goes around the
	// other way, or is not a place to visit
	if high[0]-low[0] > 30 || high[1]-low[1] > 30 {
		return nil
	}
	// A corner in a square proves that the area touches it, however little
	corners := map[squares.Square]point{}
	for _, r := range shape {
		for _, p := range r {
			corners[squares.At(p[1], p[0])] = p
		}
	}

	var all []placed
	for south := math.Floor(low[1]/squares.Size) * squares.Size; south <= high[1]; south += squares.Size {
		for west := math.Floor(low[0]/squares.Size) * squares.Size; west <= high[0]; west += squares.Size {
			square := squares.At(south+squares.Size/2, west+squares.Size/2)
			best, found := point{}, false
			nearest := math.Inf(1)
			for y := 0; y < steps; y++ {
				for x := 0; x < steps; x++ {
					dy, dx := (float64(y)+0.5)/steps-0.5, (float64(x)+0.5)/steps-0.5
					if d := dy*dy + dx*dx; d < nearest {
						p := point{west + squares.Size*(0.5+dx), south + squares.Size*(0.5+dy)}
						if shape.contains(p) {
							best, found, nearest = p, true, d
						}
					}
				}
			}
			if !found {
				best, found = corners[square]
			}
			if found {
				here := poi
				here.Lon, here.Lat = best[0], best[1]
				all = append(all, placed{square, here})
			}
		}
	}
	return all
}
