package build

import (
	"bufio"
	"bytes"
	"context"
	"errors"
	"fmt"
	"gazetteer/squares"
	"math"
	"strconv"
	"strings"
)

// A point is a longitude and a latitude, in the order GeoJSON and Geofabrik have them.
type point [2]float64

type ring []point

// contains tells whether a point is inside the ring.
func (r ring) contains(p point) bool {
	inside := false
	for i, j := 0, len(r)-1; i < len(r); j, i = i, i+1 {
		a, b := r[i], r[j]
		if (a[1] > p[1]) != (b[1] > p[1]) && p[0] < (b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0] {
			inside = !inside
		}
	}
	return inside
}

// An outline is the border of an area. Holes are rings too: a point inside an
// even number of rings is outside.
type outline []ring

func (o outline) contains(p point) bool {
	inside := false
	for _, r := range o {
		if r.contains(p) {
			inside = !inside
		}
	}
	return inside
}

func (o outline) bounds() (low, high point) {
	low, high = point{math.Inf(1), math.Inf(1)}, point{math.Inf(-1), math.Inf(-1)}
	for _, r := range o {
		for _, p := range r {
			low = point{min(low[0], p[0]), min(low[1], p[1])}
			high = point{max(high[0], p[0]), max(high[1], p[1])}
		}
	}
	return low, high
}

// parsePoly reads the .poly file Geofabrik publishes for each area: a name,
// then rings of coordinates that each end with END.
func parsePoly(content []byte) (outline, error) {
	var result outline
	var current ring
	inRing := false
	scanner := bufio.NewScanner(bytes.NewReader(content))
	for first := true; scanner.Scan(); first = false {
		line := strings.TrimSpace(scanner.Text())
		switch {
		case first || line == "":
		case line == "END":
			if inRing && len(current) > 0 {
				result = append(result, current)
			}
			current, inRing = nil, false
		case !inRing:
			// The name of a ring
			inRing = true
		default:
			fields := strings.Fields(line)
			if len(fields) != 2 {
				return nil, fmt.Errorf("%q is not a coordinate", line)
			}
			lon, lonErr := strconv.ParseFloat(fields[0], 64)
			lat, latErr := strconv.ParseFloat(fields[1], 64)
			if lonErr != nil || latErr != nil {
				return nil, fmt.Errorf("%q is not a coordinate", line)
			}
			current = append(current, point{lon, lat})
		}
	}
	if len(result) == 0 {
		return nil, errors.New("the area has no outline")
	}
	return result, scanner.Err()
}

// coverage lists the squares that lie inside the areas and those that cross
// their border. A square on the border of two of the areas is whole when
// between them they have all of it.
func (b *Builder) coverage(ctx context.Context, areas []string) (covered, partial map[squares.Square]bool, err error) {
	if len(areas) == 1 && areas[0] == Planet {
		return nil, nil, nil
	}
	var outlines []outline
	for _, area := range areas {
		content, err := b.get(ctx, b.ExtractsURL+"/"+area+".poly")
		if err != nil {
			return nil, nil, fmt.Errorf("read the outline of %s: %w", area, err)
		}
		border, err := parsePoly(content)
		if err != nil {
			return nil, nil, fmt.Errorf("read the outline of %s: %w", area, err)
		}
		outlines = append(outlines, border)
	}
	covered, partial = coveredBy(outlines)
	return covered, partial, nil
}

func coveredBy(outlines []outline) (covered, partial map[squares.Square]bool) {
	covered, partial = map[squares.Square]bool{}, map[squares.Square]bool{}
	const steps = 8
	for _, border := range outlines {
		low, high := border.bounds()
		for lat := math.Floor(low[1]/squares.Size) * squares.Size; lat <= high[1] && lat < 90; lat += squares.Size {
			for lon := math.Floor(low[0]/squares.Size) * squares.Size; lon <= high[0]; lon += squares.Size {
				square := squares.At(lat+squares.Size/2, lon+squares.Size/2)
				if covered[square] || partial[square] {
					continue
				}
				inside, all := 0, 0
				for y := 0; y < steps; y++ {
					for x := 0; x < steps; x++ {
						all++
						p := point{lon + squares.Size*(float64(x)+0.5)/steps, lat + squares.Size*(float64(y)+0.5)/steps}
						for _, o := range outlines {
							if o.contains(p) {
								inside++
								break
							}
						}
					}
				}
				if inside == all {
					covered[square] = true
				} else if inside > 0 {
					partial[square] = true
				}
			}
		}
	}
	return covered, partial
}
