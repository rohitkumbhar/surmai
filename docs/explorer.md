# Destination explorer

The explorer shows things to do around the destinations of a trip on its map, and adds them to the trip. With it on, Surmai
also suggests [places by name](#finding-an-address) where people type an address. It is **off** by default.

Surmai keeps the places itself. It fetches those around the destinations of current and upcoming trips ahead of time, so
exploring does not wait for another service, and one that is down is not noticed.

## Turning it on

1. Sign in as the administrator and open **Site Settings → Maps & explorer**.
2. Turn the explorer on, which shows its settings.
3. Choose where the places come from. **Gazetteer** at `https://gazetteer.surmai.app` is filled in: it has the whole world
   and is run by Surmai's author, who can then see [where your trips go](#what-leaves-your-server). To keep that to
   yourself, start [a Gazetteer of your own](../gazetteer/README.md) and enter its address, such as
   `http://gazetteer:8080`.
4. Save. The page shows how many places have arrived.

People see it the next time they open Surmai: a destination opened on a trip's **Map** tab then lists things to do around
it. The rest of the map is there with or without the explorer.

| Setting                  | Default   |                                                                                                                                       |
| ------------------------ | --------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Where places come from   | Gazetteer | `https://gazetteer.surmai.app`, a Gazetteer of your own, or an [Overpass](https://wiki.openstreetmap.org/wiki/Overpass_API) server    |
| Around a destination     | 50 km     | How far to fetch ahead of time: 10, 25 or 50 km. People can look further, and then wait a moment the first time                       |
| What people can look for | all       | Sights and culture, parks and nature, food and drink, places to stay. Libraries and cinemas only show when chosen or searched by name |

### What it says about a place

Besides the name, address, opening hours and website, a place can have its cuisine, vegetarian and vegan food, what it costs
to get in, and whether people in a wheelchair can. OpenStreetMap has these where somebody noted them, so often they are
missing. Names are shown in the language of the app as well, and found by it: `Eiffelturm` finds the Tour Eiffel.

There are no reviews, photos or prices of meals. That is what maps apps are for.

### Places to stay

**Places to stay** is off on the map until somebody turns it on. Adding one opens the form for a lodging with its name,
address and destination filled in, and the nights too when the trip has only one destination. Surmai does not know prices,
ratings or free rooms.

### Finding an address

The address of a lodging or an activity can be found by name: type a few letters of a hotel, a station, a sight or a
restaurant near one of the trip's destinations, and pick it. Surmai fills in the address, and puts the pin where the place
is rather than in the middle of the city. This is also for where a tour picks people up. Anything else can be typed as before.

- For a lodging, only places to stay are suggested: hotels, hostels, guest houses, motels and holiday apartments. It can also
  be found by typing its name in the Name field, and picking it there replaces the address too.
- For an activity, everything Surmai keeps is suggested. Cities are not: they are the destinations of the trip.
- The names are looked up in what Surmai keeps, so what people type stays on your server.
- Accents do not matter: `hotel` finds `Hôtel`.
- OpenStreetMap has no street for many places, and then only the city is filled in. The pin is right all the same, and the
  form says which place it goes to. Links to a maps app look for the place by its name.
- The place belongs to the address. When the address is changed, the pin goes back to the destination.
- Streets and house numbers cannot be looked up.
- A Gazetteer from before hotels and stations were added has none, until it has been updated and has made its files again.

### With Overpass

Overpass was the only source before Gazetteer, and servers that use it go on doing so. Surmai now asks it in the
background, one square of the map after another, and again after a month. The public servers are often busy, so it can take
hours until places arrive, and [overpass-api.de](https://wiki.openstreetmap.org/wiki/Overpass_API) asks apps like Surmai
not to use it. A Gazetteer is the better choice.

## How places are kept

- They are in `data.db` with everything else, so a restored backup has them. A place takes about 200 bytes: 50 km around
  Paris has 45,000 of them and takes 10 MB, and all of Iceland takes a little over 1 MB.
- Surmai asks the Gazetteer whether there is anything new once a day, when it starts, and when the settings are saved. It
  fetches only the squares that changed. The old places stay in use until the new ones have arrived.
- **Refresh places** on the settings page asks right away, and fetches everything again even if it did not change. This
  helps when Gazetteer was updated before Surmai: files with hotels that an older Surmai fetched count as up to date, but it
  left the hotels out. Only a Gazetteer can be asked, not an Overpass server.
- Places that no trip needs and nobody looks at are deleted after 30 days. Activities that were added to a trip stay.
- When the source does not answer, Surmai tries again after a while, at least every hour.

### Looking at the data

**Site Settings → Maps & explorer** says how many places there are, how many squares are on their way, when Surmai last
asked for new places and last received some, and what went wrong if the source does not answer. The places themselves are not in the PocketBase dashboard: they are in plain SQLite tables, not collections, because there can be
hundreds of thousands and they are searched by position.

| Table                | What it holds                                                            |
| -------------------- | ------------------------------------------------------------------------ |
| `explorer_pois`      | the places: name, position, tags, address, website, opening hours        |
| `explorer_pois_area` | the index of their positions                                             |
| `explorer_squares`   | the squares of the map: `ready`, `waiting`, or `uncovered` by the source |
| `explorer_meta`      | the index of the Gazetteer, and when it was last looked at               |

To look at them, copy the database out of the container, here `surmai_server`, and open the copy with `sqlite3`. The
newest changes are in the `-wal` file, so take both. It is only there while Surmai runs:

```sh
mkdir surmai-db
docker cp surmai_server:/pb_data/data.db surmai-db/
docker cp surmai_server:/pb_data/data.db-wal surmai-db/

sqlite3 surmai-db/data.db "SELECT state, count(*) FROM explorer_squares GROUP BY state"
sqlite3 surmai-db/data.db "SELECT name, tags FROM explorer_pois ORDER BY fame DESC LIMIT 20"
```

The copy has everything else in it too, such as accounts and trips, so delete it when you are done.

## What leaves your server

Your server asks the Gazetteer for the squares around the destinations, each about 55 km high. It does not say for whom or
for which trip, nor when. Nothing is asked while the explorer is off.

- **gazetteer.surmai.app** sees those squares and the address of your server, and with them which parts of the world your
  people travel to.
- **An Overpass server** sees the same.
- **With a Gazetteer of your own** nothing leaves your network, except that Gazetteer downloads OpenStreetMap's files.

Browsers never talk to any of them, only to Surmai. The images of the map itself are another matter: browsers load those
from the tile server that is set on the same page.

The map can also show people where they are, if they press its location button and allow it. Their browser keeps that to
itself, but the tile server sees which part of the map is shown, and **Search this area** sends the area to Surmai.
Browsers only share the location with sites opened over HTTPS.

The places are from OpenStreetMap contributors, and the explorer says so.
