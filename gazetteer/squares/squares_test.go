package squares

import (
	"bytes"
	"errors"
	"slices"
	"strings"
	"testing"
)

func names(all []Square) []string {
	var list []string
	for _, square := range all {
		list = append(list, square.Name())
	}
	return list
}

func TestNames(t *testing.T) {
	cases := []struct {
		lat, lon float64
		want     string
	}{
		{48.8566, 2.3522, "48.5_2.0"},
		{-33.8688, 151.2093, "-34.0_151.0"},
		{0, 0, "0.0_0.0"},
		{-0.1, -0.1, "-0.5_-0.5"},
		{90, 180, "89.5_-180.0"},
		{-90, -180, "-90.0_-180.0"},
		{10, 190, "10.0_-170.0"},
	}
	for _, c := range cases {
		square := At(c.lat, c.lon)
		if square.Name() != c.want {
			t.Errorf("%v, %v is in %s, want %s", c.lat, c.lon, square.Name(), c.want)
		}
		if back, err := Parse(square.Name()); err != nil || back != square {
			t.Errorf("%s reads back as %v, %v", square.Name(), back, err)
		}
	}
	for _, wrong := range []string{"", "48.5", "48.7_2.0", "90.0_0.0", "0.0_180.0", "../x_1.0", "NaN_0.0"} {
		if square, err := Parse(wrong); err == nil {
			t.Errorf("%q was read as %v", wrong, square)
		}
	}
}

func TestWithin(t *testing.T) {
	paris := names(Within(48.8566, 2.3522, 50))
	if len(paris) != 11 || paris[0] != "48.5_2.0" || slices.Contains(paris, "48.0_3.0") {
		t.Errorf("Paris = %v, want 11 squares, its own first and no far corner", paris)
	}
	if got := names(Within(48.8566, 2.3522, 1)); len(got) != 1 {
		t.Errorf("1 km around Paris = %v, want its own square", got)
	}
	// On both sides of the 180th meridian
	fiji := names(Within(-16.8, 179.99, 20))
	if !slices.Contains(fiji, "-17.0_179.5") || !slices.Contains(fiji, "-17.0_-180.0") {
		t.Errorf("Fiji = %v", fiji)
	}
	// A degree is narrow in the north, and at the pole all of them meet
	if got := len(Within(78.2232, 15.6267, 50)); got != 27 {
		t.Errorf("Longyearbyen has %d squares, want 27", got)
	}
	pole := Within(90, 0, 50)
	if len(pole) != 720 {
		t.Errorf("the pole has %d squares, want 720", len(pole))
	}
}

var tower = Poi{Id: "way/5013364", Name: "Tour Eiffel", NameEn: "Eiffel Tower", Lat: 48.858299999, Lon: 2.2945,
	Tags: []string{"tourism=attraction"}, Website: "https://www.toureiffel.paris/?a=1&b=<2>"}

func TestFingerprint(t *testing.T) {
	paris := At(48.8566, 2.3522)
	cafe := Poi{Id: "node/1", Name: "Café", Lat: 48.85, Lon: 2.3, Tags: []string{"amenity=cafe"}}
	one, first, err := Encode(paris, "2026-12-20T00:00:00Z", []Poi{tower, cafe})
	if err != nil {
		t.Fatal(err)
	}
	// Another day and another order are still the same places
	_, second, _ := Encode(paris, "2026-12-27T00:00:00Z", []Poi{cafe, tower})
	if first != second || len(first) != 12 {
		t.Errorf("fingerprints = %q and %q, want the same 12 characters", first, second)
	}
	closed := tower
	closed.Hours = "closed"
	if _, changed, _ := Encode(paris, "2026-12-20T00:00:00Z", []Poi{closed, cafe}); changed == first {
		t.Error("a change kept the fingerprint")
	}

	pois, err := Decode(bytes.NewReader(one), paris, first, 1<<20)
	if err != nil || len(pois) != 2 || pois[1].Website != tower.Website || pois[1].Lat != 48.8583 {
		t.Errorf("read back %+v, %v", pois, err)
	}
	if _, err := Decode(bytes.NewReader(one), paris, "000000000000", 1<<20); !errors.Is(err, ErrDamaged) {
		t.Errorf("err = %v, want another fingerprint refused", err)
	}
	if _, err := Decode(bytes.NewReader(one), At(0, 0), first, 1<<20); !errors.Is(err, ErrDamaged) {
		t.Errorf("err = %v, want another square refused", err)
	}
	if _, err := Decode(bytes.NewReader(one), paris, first, 100); !errors.Is(err, ErrTooLarge) {
		t.Errorf("err = %v, want a file that is too large refused", err)
	}
}

// A newer Gazetteer may write fields this version does not know. The file is
// still what its fingerprint says.
func TestFieldsThatAreNotKnown(t *testing.T) {
	text := `[{"id":"node/1","lat":48.85,"lon":2.3,"name":"Café","tags":["amenity=cafe"],"wheelchair":"yes"}]`
	content, err := Compress([]byte(`{"version":1,"square":"48.5_2.0","updated":"x","new":1,"pois":` + text + `}`))
	if err != nil {
		t.Fatal(err)
	}
	pois, err := Decode(bytes.NewReader(content), At(48.85, 2.3), fingerprintOf([]byte(text)), 1<<20)
	if err != nil || len(pois) != 1 {
		t.Errorf("read %+v, %v", pois, err)
	}
	other, _ := Compress([]byte(`{"version":2,"square":"48.5_2.0","pois":[]}`))
	if _, err := Decode(bytes.NewReader(other), At(48.85, 2.3), fingerprintOf([]byte("[]")), 1<<20); err == nil || !strings.Contains(err.Error(), "version 2") {
		t.Errorf("err = %v, want another version refused", err)
	}
}
