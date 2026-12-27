package squares

import (
	"bytes"
	"compress/gzip"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"sort"
)

// Version is the version of the file format. New fields do not change it, since
// readers ignore what they do not know. A change that would mislead an older
// reader does, and gets a folder of its own beside Folder.
const (
	Version = 1
	Folder  = "v1"
	// IndexPath and the paths Index.Path gives are relative to the address of a Gazetteer.
	IndexPath = Folder + "/index.json.gz"
)

// A Poi is a point of interest. Its fields are in alphabetical order, as they
// are written, because the same content always has to give the same text.
type Poi struct {
	Address string `json:"address,omitempty"`
	// Charge is what it costs to get in, as somebody wrote it, such as 12 EUR.
	Charge string `json:"charge,omitempty"`
	// Cuisine are the kinds of food, such as italian.
	Cuisine []string `json:"cuisine,omitempty"`
	// Fame grows with how well-known it is, from 0 to about 8.
	Fame int `json:"fame,omitempty"`
	// Fee is whether it costs something to get in: yes, no or donation.
	Fee   string `json:"fee,omitempty"`
	Hours string `json:"hours,omitempty"`
	// Id is the OpenStreetMap element, such as way/5013364.
	Id   string  `json:"id"`
	Lat  float64 `json:"lat"`
	Lon  float64 `json:"lon"`
	Name string  `json:"name"`
	// NameEn is the English name, when there is one and it is not the same.
	NameEn string `json:"nameEn,omitempty"`
	// Names has the names in other languages, by their two letters. One that is
	// left out is the same as NameEn, or as Name without that.
	Names map[string]string `json:"names,omitempty"`
	Phone string            `json:"phone,omitempty"`
	// Tags are the OpenStreetMap tags that say what it is, such as tourism=museum.
	Tags []string `json:"tags"`
	// Vegan and Vegetarian are yes for some of the food, and only for all of it.
	Vegan      string `json:"vegan,omitempty"`
	Vegetarian string `json:"vegetarian,omitempty"`
	Website    string `json:"website,omitempty"`
	// Wheelchair is whether people in one can get in: yes, limited or no.
	Wheelchair string `json:"wheelchair,omitempty"`
}

type file struct {
	Version int    `json:"version"`
	Square  string `json:"square"`
	Updated string `json:"updated"`
	// Kept as it was written: the fingerprint is of this text, and a reader that
	// is older than the file would lose the fields it does not know.
	Pois json.RawMessage `json:"pois"`
}

// Encode writes the file of a square, and returns it with its fingerprint. The
// date is not part of the fingerprint, so an unchanged square keeps its own.
func Encode(square Square, updated string, pois []Poi) (content []byte, fingerprint string, err error) {
	sorted := append([]Poi{}, pois...)
	for i := range sorted {
		sorted[i].Lat, sorted[i].Lon = round(sorted[i].Lat), round(sorted[i].Lon)
	}
	sort.Slice(sorted, func(i, j int) bool { return sorted[i].Id < sorted[j].Id })

	text, err := plainJSON(sorted)
	if err != nil {
		return nil, "", err
	}
	whole, err := plainJSON(file{Version: Version, Square: square.Name(), Updated: updated, Pois: text})
	if err != nil {
		return nil, "", err
	}
	content, err = Compress(whole)
	return content, fingerprintOf(text), err
}

// ErrDamaged is returned for a file that is not what its name says.
var ErrDamaged = errors.New("the file does not match its fingerprint")

// Decode reads the file of a square and checks it against its fingerprint. It
// reads at most limit bytes of content.
func Decode(content io.Reader, square Square, fingerprint string, limit int64) ([]Poi, error) {
	whole, err := Decompress(content, limit)
	if err != nil {
		return nil, err
	}
	var f file
	if err := json.Unmarshal(whole, &f); err != nil {
		return nil, err
	}
	if f.Version != Version {
		return nil, fmt.Errorf("version %d of the files is not known here", f.Version)
	}
	if f.Square != square.Name() || fingerprintOf(f.Pois) != fingerprint {
		return nil, ErrDamaged
	}
	var pois []Poi
	if err := json.Unmarshal(f.Pois, &pois); err != nil {
		return nil, err
	}
	return pois, nil
}

func fingerprintOf(text []byte) string {
	sum := sha256.Sum256(text)
	return hex.EncodeToString(sum[:])[:12]
}

// About a meter
func round(degrees float64) float64 {
	return math.Round(degrees*1e5) / 1e5
}

// plainJSON is JSON without the escapes Go adds for use in HTML.
func plainJSON(value any) ([]byte, error) {
	var buffer bytes.Buffer
	encoder := json.NewEncoder(&buffer)
	encoder.SetEscapeHTML(false)
	if err := encoder.Encode(value); err != nil {
		return nil, err
	}
	return bytes.TrimRight(buffer.Bytes(), "\n"), nil
}

// Compress compresses content, always to the same bytes.
func Compress(content []byte) ([]byte, error) {
	var buffer bytes.Buffer
	writer, err := gzip.NewWriterLevel(&buffer, gzip.BestCompression)
	if err != nil {
		return nil, err
	}
	if _, err := writer.Write(content); err != nil {
		return nil, err
	}
	if err := writer.Close(); err != nil {
		return nil, err
	}
	return buffer.Bytes(), nil
}

// ErrTooLarge is returned for a file that is larger than any real one.
var ErrTooLarge = errors.New("the file is too large")

// Decompress reads compressed content of at most limit bytes.
func Decompress(content io.Reader, limit int64) ([]byte, error) {
	reader, err := gzip.NewReader(content)
	if err != nil {
		return nil, err
	}
	defer reader.Close()
	whole, err := io.ReadAll(io.LimitReader(reader, limit+1))
	if err != nil {
		return nil, err
	}
	if int64(len(whole)) > limit {
		return nil, ErrTooLarge
	}
	return whole, nil
}

// An Index says which file is the current one of each square.
type Index struct {
	Version int    `json:"version"`
	Updated string `json:"updated"`
	// Areas are the parts of the world the files are made from: "planet", or
	// countries and regions.
	Areas []string `json:"areas"`
	// Tags are the kinds of points of interest the files can have.
	Tags []string `json:"tags"`
	// Squares has the fingerprint of each square that has points of interest.
	Squares map[string]string `json:"squares"`
	// Covered are the squares that lie wholly inside the areas, also the empty
	// ones, and Partial those that cross their border. Both are left out when
	// the files are of the whole world.
	Covered []string `json:"covered,omitempty"`
	Partial []string `json:"partial,omitempty"`
}

// ReadIndex reads a compressed index of at most limit bytes.
func ReadIndex(content io.Reader, limit int64) (*Index, error) {
	whole, err := Decompress(content, limit)
	if err != nil {
		return nil, err
	}
	var index Index
	if err := json.Unmarshal(whole, &index); err != nil {
		return nil, err
	}
	if index.Version != Version {
		return nil, fmt.Errorf("version %d of the files is not known here", index.Version)
	}
	return &index, nil
}

// Encode writes the index as it is published.
func (index *Index) Encode() ([]byte, error) {
	text, err := plainJSON(index)
	if err != nil {
		return nil, err
	}
	return Compress(text)
}

// Path is where the file of a square with this fingerprint is.
func Path(square, fingerprint string) string {
	return Folder + "/squares/" + square + "." + fingerprint + ".json.gz"
}

// WholeWorld tells whether a square that is not in the index is empty, rather
// than possibly not covered.
func (index *Index) WholeWorld() bool {
	return len(index.Covered) == 0 && len(index.Partial) == 0
}
