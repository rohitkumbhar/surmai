// Package squares is what Gazetteer and Surmai have to agree on: how the world
// is divided into squares, and what the file of a square looks like.
package squares

import (
	"fmt"
	"math"
	"sort"
	"strconv"
	"strings"
)

// Size is the side of a square in degrees. It is part of the file format:
// changing it needs a new version of the files.
const Size = 0.5

const (
	rows          = 360
	columns       = 720
	earthRadiusKm = 6371.0088
	kmPerDegree   = earthRadiusKm * math.Pi / 180
)

// A Square is one cell of a fixed grid over the world, counted in steps of
// Size from the equator and the prime meridian.
type Square struct {
	Row, Column int
}

// At returns the square a point is in.
func At(lat, lon float64) Square {
	row := int(math.Floor(lat / Size))
	return Square{Row: min(max(row, -rows/2), rows/2-1), Column: wrap(int(math.Floor(lon / Size)))}
}

// Columns go around the world, so the one after the last is the first.
func wrap(column int) int {
	return ((column+columns/2)%columns+columns)%columns - columns/2
}

// Name is the south-west corner, as in "48.5_2.0".
func (s Square) Name() string {
	return fmt.Sprintf("%.1f_%.1f", float64(s.Row)*Size, float64(s.Column)*Size)
}

// Parse reads the name of a square.
func Parse(name string) (Square, error) {
	south, west, ok := strings.Cut(name, "_")
	lat, latErr := strconv.ParseFloat(south, 64)
	lon, lonErr := strconv.ParseFloat(west, 64)
	if !ok || latErr != nil || lonErr != nil || lat < -90 || lat >= 90 || lon < -180 || lon >= 180 {
		return Square{}, fmt.Errorf("%q is not the name of a square", name)
	}
	square := At(lat, lon)
	if square.Name() != name {
		return Square{}, fmt.Errorf("%q is not the name of a square", name)
	}
	return square, nil
}

// Bounds returns the edges of the square.
func (s Square) Bounds() (south, west, north, east float64) {
	south, west = float64(s.Row)*Size, float64(s.Column)*Size
	return south, west, south + Size, west + Size
}

// Contains tells whether a point is in the square.
func (s Square) Contains(lat, lon float64) bool {
	return At(lat, lon) == s
}

// Within returns the squares that have a point within km of the given one, the
// nearest first.
func Within(lat, lon, km float64) []Square {
	type found struct {
		square   Square
		distance float64
	}
	height := km / kmPerDegree
	// A degree gets narrower towards the poles, so measure where it is
	// narrowest. A circle with a pole in it goes all the way around.
	width := 180.0
	if edge := math.Abs(lat) + height; edge < 90 {
		width = math.Min(width, height/math.Cos(edge*math.Pi/180))
	}

	seen := map[Square]bool{}
	var all []found
	for row := int(math.Floor((lat - height) / Size)); row <= int(math.Floor((lat+height)/Size)); row++ {
		if row < -rows/2 || row >= rows/2 {
			continue
		}
		for column := int(math.Floor((lon - width) / Size)); column <= int(math.Floor((lon+width)/Size)); column++ {
			square := Square{Row: row, Column: wrap(column)}
			south, west := float64(row)*Size, float64(column)*Size
			distance := DistanceKm(lat, lon, clamp(lat, south, south+Size), clamp(lon, west, west+Size))
			if distance <= km && !seen[square] {
				seen[square] = true
				all = append(all, found{square, distance})
			}
		}
	}
	sort.SliceStable(all, func(i, j int) bool { return all[i].distance < all[j].distance })

	result := make([]Square, len(all))
	for i, f := range all {
		result[i] = f.square
	}
	return result
}

func clamp(value, low, high float64) float64 {
	return math.Min(math.Max(value, low), high)
}

// DistanceKm is the distance between two points along the earth's surface.
func DistanceKm(lat1, lon1, lat2, lon2 float64) float64 {
	const radians = math.Pi / 180
	dLat, dLon := (lat2-lat1)*radians, (lon2-lon1)*radians
	a := math.Pow(math.Sin(dLat/2), 2) + math.Cos(lat1*radians)*math.Cos(lat2*radians)*math.Pow(math.Sin(dLon/2), 2)
	return 2 * earthRadiusKm * math.Asin(math.Min(1, math.Sqrt(a)))
}
