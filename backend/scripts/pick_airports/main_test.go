package main

import (
	"backend/datasets"
	"strings"
	"testing"
)

const source = `"id","type","name","latitude_deg","longitude_deg","iso_country","scheduled_service","iata_code","municipality"
1,"small_airport","Island Strip",1,2,"GB","yes","ISL",
2,"small_airport","Private Strip",1,2,"GB","no","PRV",
3,"medium_airport","Town",1,2,"GB","no","TWN",
4,"large_airport","City, International",1.5,-2,"GB","yes","CTY",
5,"large_airport","No Code",1,2,"GB","yes",,
7,"large_airport","North Pole Santa Airport",90,0,"XX","yes","XXX","North Pole"
6,"seaplane_base","Harbour",1,2,"GB","no","HBR",
`

func codes(airports []datasets.AirportDatasetEntry) string {
	var all []string
	for _, airport := range airports {
		all = append(all, airport.IataCode)
	}
	return strings.Join(all, " ")
}

func TestPickAndMerge(t *testing.T) {
	picked, err := pick(strings.NewReader(source))
	if err != nil {
		t.Fatal(err)
	}
	before := []datasets.AirportDatasetEntry{
		{Name: "Town before", IataCode: "TWN"}, {Name: "Closed", IataCode: "OLD"}, {Name: "Without a code"},
	}
	airports, kept := merge(picked, before)
	if got, want := codes(airports), "CTY TWN HBR ISL OLD"; got != want {
		t.Errorf("airports = %s, want %s", got, want)
	}
	if got := codes(kept); got != "OLD" {
		t.Errorf("kept = %s, want OLD", got)
	}
	if city := airports[0]; city.Name != "City, International" || city.Latitude != "1.5" || city.IsoCountry != "GB" {
		t.Errorf("city = %+v", city)
	}
	if airports[1].Name != "Town" {
		t.Errorf("a listed airport has its old name %q", airports[1].Name)
	}
}

func TestPickRefusesAnotherFile(t *testing.T) {
	if _, err := pick(strings.NewReader("a,b\n1,2\n")); err == nil {
		t.Error("a file without the columns was taken")
	}
}

func TestNamesHaveTheirCity(t *testing.T) {
	for _, c := range [][3]string{
		{"Charles de Gaulle International Airport", "Paris (Roissy-en-France, Val-d'Oise)", "Charles de Gaulle International Airport (Paris)"},
		{"Malaga-Costa del Sol Airport", "Málaga", "Malaga-Costa del Sol Airport"},
		{"London Luton Airport", "Luton, Luton", "London Luton Airport"},
		{"Somewhere", "", "Somewhere"},
	} {
		if got := withCity(c[0], c[1]); got != c[2] {
			t.Errorf("%s in %s = %q, want %q", c[0], c[1], got, c[2])
		}
	}
}
