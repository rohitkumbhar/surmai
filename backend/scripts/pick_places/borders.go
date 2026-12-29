package main

import (
	"cmp"
	"encoding/json"
	"math"
	"strings"
)

type geometry struct {
	Type        string          `json:"type"`
	Coordinates json.RawMessage `json:"coordinates"`
}

type ring [][2]float64

// polygons returns the polygons of an area, or none for a point.
func (g geometry) polygons() (polygons [][]ring) {
	if g.Type == "MultiPolygon" {
		_ = json.Unmarshal(g.Coordinates, &polygons)
	} else if g.Type == "Polygon" {
		polygons = make([][]ring, 1)
		_ = json.Unmarshal(g.Coordinates, &polygons[0])
	}
	return polygons
}

const degree = 111.2 // kilometres

// squareKm says how large an area of so many square degrees is.
func squareKm(area, lat float64) float64 {
	return math.Abs(area) * degree * degree * math.Cos(lat*math.Pi/180)
}

// middle returns where a point is, or the middle of the largest polygon and the
// size of all of them.
func (g geometry) middle() (lon, lat, km2 float64) {
	var point [2]float64
	if g.Type == "Point" && json.Unmarshal(g.Coordinates, &point) == nil {
		return point[0], point[1], 0
	}
	largest := 0.0
	for _, polygon := range g.polygons() {
		if len(polygon) == 0 || len(polygon[0]) == 0 {
			continue
		}
		outer := polygon[0]
		start := outer[0]
		area, x, y := 0.0, 0.0, 0.0
		for i := range len(outer) - 1 {
			ax, ay := outer[i][0]-start[0], outer[i][1]-start[1]
			bx, by := outer[i+1][0]-start[0], outer[i+1][1]-start[1]
			cross := ax*by - bx*ay
			area, x, y = area+cross/2, x+(ax+bx)*cross/6, y+(ay+by)*cross/6
		}
		size := squareKm(area, start[1])
		km2 += size
		if size > largest {
			largest, lon, lat = size, start[0]+x/area, start[1]+y/area
		}
	}
	return lon, lat, km2
}

// region is an area to look points up in, with its lines by latitude.
type region struct {
	code, name             string
	km2                    float64
	minX, minY, maxX, maxY float64
	lines                  map[int][][4]float64
}

const strip = 0.02

func newRegion(code, name string, g geometry) *region {
	r := &region{code: code, name: name, minX: 999, minY: 999, maxX: -999, maxY: -999, lines: map[int][][4]float64{}}
	_, _, r.km2 = g.middle()
	for _, polygon := range g.polygons() {
		for _, line := range polygon {
			for i := range len(line) - 1 {
				a, b := line[i], line[i+1]
				r.minX, r.maxX = min(r.minX, a[0]), max(r.maxX, a[0])
				r.minY, r.maxY = min(r.minY, a[1]), max(r.maxY, a[1])
				for k := floor(min(a[1], b[1]) / strip); k <= floor(max(a[1], b[1])/strip); k++ {
					r.lines[k] = append(r.lines[k], [4]float64{a[0], a[1], b[0], b[1]})
				}
			}
		}
	}
	return r
}

func (r *region) has(x, y float64) bool {
	if x < r.minX || x > r.maxX || y < r.minY || y > r.maxY {
		return false
	}
	in := false
	for _, l := range r.lines[floor(y/strip)] {
		if (l[1] > y) != (l[3] > y) && x < (l[2]-l[0])*(y-l[1])/(l[3]-l[1])+l[0] {
			in = !in
		}
	}
	return in
}

// regions has them by the square degrees they are in.
type regions map[[2]int][]*region

func (rs regions) add(r *region) {
	for x := floor(r.minX); x <= floor(r.maxX); x++ {
		for y := floor(r.minY); y <= floor(r.maxY); y++ {
			rs[[2]int{x, y}] = append(rs[[2]int{x, y}], r)
		}
	}
}

// at returns the smallest region there of at least so many square kilometres.
func (rs regions) at(x, y, atLeast float64) *region {
	var best *region
	for _, r := range rs[[2]int{floor(x), floor(y)}] {
		if r.km2 >= atLeast && (best == nil || r.km2 < best.km2) && r.has(x, y) {
			best = r
		}
	}
	return best
}

func readBorders(path string) (countries, states regions) {
	countries, states = regions{}, regions{}
	eachLine(path, func(f feature) (found [2]*region) {
		p := f.Properties
		if p["boundary"] == "" && p["admin_level"] == "" {
			return found // an island such as Java, which has provinces
		}
		name := cmp.Or(p["name:en"], p["name"])
		if code := cmp.Or(p["ISO3166-1:alpha2"], p["ISO3166-1"]); len(code) == 2 {
			found[0] = newRegion(code, name, f.Geometry)
		}
		if code := p["ISO3166-2"]; strings.Contains(code, "-") {
			found[1] = newRegion(code, name, f.Geometry)
		}
		return found
	}, func(found [2]*region) {
		if found[0] != nil {
			countries.add(found[0])
		}
		if found[1] != nil {
			states.add(found[1])
		}
	})
	return countries, states
}

func floor(v float64) int { return int(math.Floor(v)) }
