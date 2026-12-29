package places

import (
	"bytes"
	"compress/gzip"
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"testing"
)

func at(lon, lat float64, tags string) string {
	return fmt.Sprintf(`{"geometry":{"type":"Point","coordinates":[%g,%g]},"properties":{%s}}`, lon, lat, tags)
}

func area(tags string) string {
	return `{"geometry":{"type":"MultiPolygon","coordinates":[[[[105,20],[108,20],[108,22],[105,22],[105,20]]]]},"properties":{` + tags + `}}`
}

func TestMake(t *testing.T) {
	lines := []string{
		area(`"boundary":"administrative","ISO3166-1":"VN","name":"Việt Nam","name:en":"Vietnam"`),
		area(`"boundary":"administrative","ISO3166-2":"VN-HP","name":"Hải Phòng"`),
		at(107.05, 20.72, `"place":"town","name":"Cát Mới Lạ","old_name":"Port of Apowan"`),
		at(107.06, 20.73, `"place":"village","name":"Cát Mới Lạ"`),
		at(106.0, 21.5, `"place":"village","name":"Nowhere to stay"`),
		at(106.63, 10.77, `"place":"city","name":"Thành phố Hồ Chí Minh","name:en":"Ho Chi Minh City","old_name":"Saigon","population":"9,000,000"`),
	}
	for range 5 {
		lines = append(lines, at(107.05, 20.72, `"tourism":"hotel"`), at(106.0, 21.5, `"tourism":"information"`))
	}
	// A village whose hotels are all nearer to a hamlet, a port without hotels,
	// and the same two without a terminal
	for lat, terminal := range map[float64]string{21.2: "Port", 21.7: "Inland"} {
		lines = append(lines,
			at(106.5, lat, `"place":"village","name":"`+terminal+` village"`), at(106.51, lat, `"place":"hamlet","name":"Farms nearby"`),
			at(107.5, lat, `"place":"town","name":"`+terminal+` town"`))
		for range 3 {
			lines = append(lines, at(106.511, lat, `"tourism":"hotel"`))
		}
	}
	lines = append(lines, at(106.5, 21.201, `"amenity":"ferry_terminal"`), at(107.5, 21.201, `"amenity":"ferry_terminal"`))
	content, count, err := Make(strings.NewReader("\x1e" + strings.Join(lines, "\n\x1e") + "\n"))
	if err != nil {
		t.Fatal(err)
	}
	unzipped, err := gzip.NewReader(bytes.NewReader(content))
	if err != nil {
		t.Fatal(err)
	}
	var list []Place
	if err := json.NewDecoder(unzipped).Decode(&list); err != nil || len(list) != count {
		t.Fatalf("%d places, error %v, want %d", len(list), err, count)
	}

	named := func(name string) (all []Place) {
		for _, p := range list {
			if p.Name == name {
				all = append(all, p)
			}
		}
		return all
	}
	// The best known comes first, and has its older names
	if list[0].Name != "Ho Chi Minh City" || !slices.Contains(list[0].OtherNames, "Saigon") || list[0].TimeZone == "" {
		t.Errorf("the first is %+v", list[0])
	}
	// One that is mapped twice is added once
	if added := named("Cát Mới Lạ"); len(added) != 1 || added[0].StateName != "Hải Phòng" || added[0].CountryName != "Vietnam" || added[0].Latitude != "20.72000" || added[0].TimeZone != "Asia/Bangkok" {
		t.Errorf("Cát Mới Lạ = %+v", added)
	}
	if len(named("Nowhere to stay")) > 0 {
		t.Error("a village without hotels was added")
	}
	if len(named("Port village")) != 1 || len(named("Port town")) != 1 {
		t.Error("a port is missing")
	}
	if len(named("Inland village"))+len(named("Inland town"))+len(named("Farms nearby")) > 0 {
		t.Error("a place without hotels of its own or a terminal was added")
	}
	// The places that were not in the data stay
	if len(named("Hallstatt"))+len(named("Kyoto")) != 1 {
		t.Error("the list lost places")
	}

	if _, _, err := Make(strings.NewReader(lines[2])); err == nil {
		t.Error("a list was made without borders")
	}
}

func TestStateOfAPlace(t *testing.T) {
	states := regions{}
	for _, line := range []string{
		area(`"name":"Java","ISO3166-2":"ID-JW"`),
		area(`"name":"Jawa Timur","ISO3166-2":"ID-JI","boundary":"administrative"`),
	} {
		var f feature
		if err := json.Unmarshal([]byte(line), &f); err != nil {
			t.Fatal(err)
		}
		if state := read(f).state; state != nil {
			states.add(state)
		}
	}
	if state := states.at(106, 21, 0); state == nil || state.code != "ID-JI" {
		t.Errorf("the state is %+v, want the province and not the island", state)
	}
	if state := states.at(106, 21, 1e9); state != nil {
		t.Errorf("%s is too small", state.code)
	}
	if state := states.at(100, 21, 0); state != nil {
		t.Errorf("there is no state at 100, 21, but %s", state.code)
	}
}

func TestNames(t *testing.T) {
	for name, want := range map[string]string{
		"Sài Gòn": "sai gon", "Tromsø": "tromso", "Łódź": "lodz", "Đà Nẵng": "da nang", "İzmir": "izmir", "Weißenhaus": "weissenhaus", "東京": "東京",
	} {
		if got := plain(name); got != want {
			t.Errorf("plain(%q) = %q, want %q", name, got, want)
		}
	}
	for _, c := range []struct {
		a, b string
		want bool
	}{{"narashi", "nara", true}, {"marrakesh", "marrakech", true}, {"praha1", "praha", false}, {"praha1", "praha2", false}, {"bern", "berg", false}} {
		if got := alike(c.a, []string{c.b}); got != c.want {
			t.Errorf("alike(%s, %s) = %v", c.a, c.b, got)
		}
	}
}
