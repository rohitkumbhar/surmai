package mcpserver

import (
	"sort"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// Lists are the to-do, packing and idea lists on the trip's Notes tab.
type Lists struct {
	Todos   []ListItem `json:"todos,omitempty"`
	Packing []ListItem `json:"packing,omitempty"`
	Ideas   []ListItem `json:"ideas,omitempty" jsonschema:"places and things to do that were suggested; done when one is planned as an activity"`
}

type ListItem struct {
	Id        string `json:"id"`
	Name      string `json:"name"`
	Done      bool   `json:"done"`
	Quantity  int    `json:"quantity,omitempty"`
	Traveller string `json:"traveller,omitempty" jsonschema:"who does it or packs it; left out when it is for everyone, or for someone whose name the user may not see"`
	Due       string `json:"due,omitempty" jsonschema:"the day it is due, YYYY-MM-DD"`
	Link      string `json:"link,omitempty"`
	Notes     string `json:"notes,omitempty"`
}

func (c *caller) lists(trip *core.Record) (*Lists, error) {
	records, err := c.tripContents("trip_list_items", trip, "created")
	if err != nil || len(records) == 0 {
		return nil, err
	}
	sort.SliceStable(records, func(i, j int) bool {
		return records[i].GetFloat("position") < records[j].GetFloat("position")
	})

	names, err := c.travellersOn(trip)
	if err != nil {
		return nil, err
	}

	lists := &Lists{}
	for _, r := range records {
		item := toListItem(r, names)
		switch r.GetString("kind") {
		case "todo":
			lists.Todos = append(lists.Todos, item)
		case "packing":
			lists.Packing = append(lists.Packing, item)
		case "idea":
			lists.Ideas = append(lists.Ideas, item)
		}
	}
	return lists, nil
}

// travellersOn returns the names, by profile id, of the trip's travellers the
// user may see.
func (c *caller) travellersOn(trip *core.Record) (map[string]string, error) {
	names := map[string]string{}
	ids := trip.GetStringSlice("travellers")
	if len(ids) == 0 {
		return names, nil
	}
	profiles, err := c.find("traveller_profiles", dbx.In("traveller_profiles.id", toAny(ids)...), "")
	if err != nil {
		return nil, err
	}
	for _, profile := range profiles {
		names[profile.Id] = profile.GetString("legalName")
	}
	return names, nil
}

// toListItem gives a list entry in the tools' shape, with names from travellersOn.
func toListItem(r *core.Record, names map[string]string) ListItem {
	item := ListItem{
		Id:        r.Id,
		Name:      r.GetString("name"),
		Done:      r.GetBool("done"),
		Quantity:  r.GetInt("quantity"),
		Traveller: names[r.GetString("traveller")],
		Due:       localDate(r.GetDateTime("due")),
		Link:      r.GetString("link"),
		Notes:     r.GetString("notes"),
	}
	if r.GetString("kind") == "idea" {
		item.Done = r.GetString("activity") != ""
	}
	return item
}
