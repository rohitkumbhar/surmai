# Gazetteer

Gazetteer makes small files of points of interest out of [OpenStreetMap](https://www.openstreetmap.org/) and serves
them. Surmai's destination explorer has its places from there: the museums, parks and restaurants it shows around the
destinations of a trip, and the hotels and stations people find by name. (A gazetteer is an index of places.)

It is a program of its own, with its own image. It needs no database, no account and no access to Surmai. How to connect
the two, and what administrators can set in Surmai, is in [docs/explorer.md](../docs/explorer.md).

## Why it exists

Surmai used to ask a public [Overpass](https://wiki.openstreetmap.org/wiki/Overpass_API) server each time somebody
explored. Those servers are often busy, and the explorer then showed an error. The operators of the best known one also
ask apps like Surmai not to use it.

Gazetteer does the slow part once a week, for everyone: it reads all of OpenStreetMap, keeps what travelers look for, and
divides it into one small file per square of the map. Surmai fetches the few squares around its trips ahead of time and
searches its own copy. So exploring is quick, and goes on working while Gazetteer is off.

```
OpenStreetMap  ── once, then weekly changes ──▶  Gazetteer  ── a few squares per trip ──▶  Surmai  ──▶  explorer
   96 GB                                          217 MB                                 explorer.db
```

**You may not need one.** The explorer is off by default, and there is a public Gazetteer of the whole world at
[gazetteer.surmai.app](https://gazetteer.surmai.app), which Surmai suggests. Run your own if nobody else should see
[where your trips go](../docs/explorer.md#what-leaves-your-server). One Gazetteer can serve any number of Surmai servers.

## Running it

```yaml
services:
  gazetteer:
    image: ghcr.io/rohitkumbhar/surmai-gazetteer:main
    volumes:
      - gazetteer_data:/data
    ports:
      - '9091:8080'
    restart: always
    environment:
      GAZETTEER_AREAS: europe/france, europe/switzerland

volumes:
  gazetteer_data:
```

It makes the files when it starts and then on schedule, and serves them on port 8080 the whole time. The page at `/` says
how recent the map data is, when the files were made, and how many there are.
[Development](#development) says how to start one from this repository.

| Variable               | Default       |                                                                                                                       |
| ---------------------- | ------------- | --------------------------------------------------------------------------------------------------------------------- |
| `GAZETTEER_AREAS`      | has to be set | `planet` for the whole world, or areas as [Geofabrik](https://download.geofabrik.de/) names them, separated by commas |
| `GAZETTEER_SCHEDULE`   | `weekly`      | or `daily`, `monthly`                                                                                                 |
| `GAZETTEER_EXTRA_TAGS` |               | more [OpenStreetMap tags](https://wiki.openstreetmap.org/wiki/Map_features) to keep, such as `craft=brewery`          |
| `GAZETTEER_DATA`       | `/data`       | the folder for everything it keeps                                                                                    |
| `GAZETTEER_LISTEN`     | `:8080`       | the address to serve on                                                                                               |

`gazetteer build` makes the files once and ends, and `gazetteer serve` only serves what is there.

Changing the areas or the tags makes new files at the next start. So does a version of Gazetteer that keeps more of each
place.

## What it costs to run

The software and the data are free. What it takes is disk, a large download the first time, and some traffic each week.
Measured in December 2026:

| Area            | First download | Changes a week | Disk to allow |
| --------------- | -------------- | -------------- | ------------- |
| Iceland         | 65 MB          | 0.2 MB         | 0.2 GB        |
| France          | 5.1 GB         | 40 MB          | 12 GB         |
| Europe          | 33 GB          | not measured   | 80 GB         |
| The whole world | 96 GB          | 0.8 GB         | 220 GB        |

- **Disk:** the file of an area stays, so that only the changes have to be downloaded. An update writes a second one
  beside it and then removes the first, so the disk needs room for two. Between updates the world takes about 101 GB. Use
  an SSD for it.
- **Deleting the volume** means the first download again.
- **More than one area:** add them up. Countries are far cheaper than the world, but a trip to anywhere else has no
  places.

What Surmai servers fetch from it is small:

| What                                                          | Size                                                                    |
| ------------------------------------------------------------- | ----------------------------------------------------------------------- |
| The index of the whole world, again only after it has changed | 0.5 MB                                                                  |
| The squares within 50 km of a destination                     | Tokyo 3.1 MB, Paris 1.8 MB, Lisbon 0.6 MB, Nairobi and Reykjavík 0.1 MB |

After that, a server only fetches the squares that changed. For a server with ten trips that is a few MB a week. The browsers
of the people who explore never talk to Gazetteer.

### The whole world

On a machine with 20 cores and an NVMe disk:

- **Changes:** ten days of them took 68 minutes, with 4.5 GB of memory and five cores. The whole file is written anew
  several times.
- **Files:** making them took 12 minutes.
- **The list of places:** another 12 minutes, with 6 GB of memory. Only for the whole world.
- **Result:** 6.4 million places in 53,000 squares. That is 217 MB, or 370 MB on a disk that gives each file whole blocks.
  Half of the squares have six places or fewer, and the fullest, Tokyo, has 58,000 in 1.7 MB. The index is 0.5 MB.

### Behind a CDN

What it makes is a plain folder, `/data/public`. Any web server or object storage can serve it instead, and a CDN can
be put in front of either. Files under `v1/squares` never change once they are there, and the index may be kept for an
hour. Upload the squares before the index.

## How it works

1. **Update.** The area's file is downloaded the first time, and checked. After that
   [pyosmium](https://osmcode.org/pyosmium/) applies the changes OpenStreetMap publishes.
   If that fails, for instance because the server is away, the run goes on with the file as it is and the next one
   catches up. The file is only downloaded again when it is damaged, or more than 60 days old and still cannot be updated.
2. **Pick.** [Osmium](https://osmcode.org/osmium-tool/) takes out what has one of the tags in [osm/tags.go](osm/tags.go),
   and writes it as GeoJSON.
3. **Split.** Each point of interest goes to the square of the map it is in. An area larger than 5 km, such as a national
   park, goes to every square it touches, each time at a point inside both.
4. **Publish.** Only squares that changed are written. The index comes last, so it never names a file that is not there.

A run that finds less than 90% of what the last one did publishes nothing, because that is more likely a fault than a
change in the world. If it is right all the same, delete `state.json` in the data folder.

## The files

The world is divided into squares of half a degree. A square is named after its south-west corner: `48.5_2.0` goes from
48.5 to 49.0 north and from 2.0 to 2.5 east.

`v1/index.json.gz` names the current file of each square by a fingerprint of its content:

```json
{
  "version": 1,
  "updated": "2026-12-20T00:00:00Z",
  "areas": ["planet"],
  "tags": ["amenity=arts_centre", "amenity=bar"],
  "squares": { "48.5_2.0": "28b11d987c6c" }
}
```

A square that is not listed is empty. When the files are of some areas only, `covered` lists the squares that lie wholly
inside them, also the empty ones, and `partial` those that cross their border. What is in none of the three is unknown.

`v1/squares/48.5_2.0.28b11d987c6c.json.gz` is the square itself:

```json
{
  "version": 1,
  "square": "48.5_2.0",
  "updated": "2026-12-20T00:00:00Z",
  "pois": [
    {
      "address": "5 Avenue Anatole France, Paris",
      "fame": 8,
      "hours": "09:30-23:45",
      "id": "way/5013364",
      "lat": 48.8583,
      "lon": 2.2945,
      "name": "Tour Eiffel",
      "nameEn": "Eiffel Tower",
      "tags": ["historic=monument", "tourism=attraction"],
      "website": "https://www.toureiffel.paris/"
    }
  ]
}
```

- `fame` goes by how many languages the name is written in, from 0 to about 8. It says what to show first.
  Somewhere to eat, drink or sleep only has one with an entry of its own in Wikipedia or Wikidata, because the branches of
  a chain have names in many languages too.
- `names` has the names in Czech, German, Spanish, French, Japanese and Portuguese, the languages of Surmai. One that is
  left out is the same as `nameEn`, or as `name` if there is none.
- `cuisine`, `vegetarian`, `vegan`, `wheelchair`, `fee` and `charge` are there where somebody noted them. No field means
  that nobody did.
- Fields that are empty are left out. Readers have to ignore fields and tags they do not know.
- The fingerprint is the first 12 characters of the SHA-256 of `pois`, exactly as it is written in the file. The date is
  not part of it, so a square that did not change keeps its file.

A replaced file stays for 30 days, for readers that still go by an older index, and is then deleted.

Anything that would mislead an older reader gets a new folder, `v2`, beside this one: people update Surmai and Gazetteer
at different times. Surmai's backend uses the packages [squares](squares) and [osm](osm) from here, so both always mean
the same by a square and a tag.

## The list of places

A Gazetteer of the whole world also publishes `v1/places.json.gz`: some 200,000 cities, towns, villages and islands to
choose as the destination of a trip. Surmai does not fetch it. It comes with a copy, so that it works without Gazetteer.

To renew that copy, download the file to `backend/datasets` in this repository under a name with its date, set
`PlacesFile` in `load_places_dataset.go` to it, and delete the old one. Servers load it when they are updated.

- It starts from [a list of cities](places/base.json.gz) of the
  [countries-states-cities-database](https://github.com/dr5hn/countries-states-cities-database), which Surmai had before.
  Those keep their names, so nobody misses one.
- It adds what OpenStreetMap has beyond that and people travel to, which it tells by the hotels: a village needs two of its
  own, a hamlet fifteen, and an island five. A town with a ferry terminal needs none, and a village with one only needs
  three nearby. The rules are in [places/place.go](places/place.go).
- Each has its names in the languages of Surmai, and the ones it had before, such as Saigon.
- Each has its time zone, from [tzf](https://github.com/ringsaturn/tzf), so that Surmai does not have to work it out.
- The best known come first. Surmai shows search results in that order.

If the list cannot be made, the last one stays, and so do the new squares.

## Credit

The data is © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), under the
[Open Database License](https://opendatacommons.org/licenses/odbl/). The page at `/` says so. If you serve the files
another way, say it there too.

## Development

You only need Gazetteer to work on the destination explorer or on Gazetteer itself. The tests of both have their own small
data, and need neither Gazetteer, osmium nor the internet:

```sh
cd gazetteer && go test ./...
```

### With Docker

In `docker-compose.dev.yaml` in the root folder, uncomment the `gazetteer` service and the `gazetteer_data` volume. Then,
in that folder:

```sh
docker compose -f docker-compose.dev.yaml up --build -d gazetteer
docker logs -f surmai_gazetteer
```

It downloads Iceland, 65 MB, and is ready in about a minute, when the log says `published`. The image takes 210 MB. Other
areas work too, but look at [what they cost](#what-it-costs-to-run) first: `planet` starts with 96 GB.

Then, in Surmai:

1. Sign in as the administrator and open **Site Settings → Maps & explorer**.
2. Turn the explorer on, choose **Gazetteer** and enter its address: `http://gazetteer:8080` for the `surmai_dev_server`
   of the same file, or `http://localhost:9091` for one started with `pnpm dev`.
3. Save.
4. Make a trip to Reykjavík and explore it. Elsewhere, the explorer says that the area is not covered.

To start over, remove the container and its volume. If port 9091 is taken, by another Gazetteer for example, change the
first number of `9091:8080`. Never have two Gazetteers write to one volume.

### Without Docker

This needs `osmium` and `pyosmium-up-to-date`. On Debian and Ubuntu they are in the packages `osmium-tool` and `pyosmium`.

```sh
cd gazetteer
GAZETTEER_AREAS=europe/iceland GAZETTEER_DATA=/tmp/gazetteer GAZETTEER_LISTEN=:9091 go run .
```

### Finding your way around

| Folder    |                                                                                      |
| --------- | ------------------------------------------------------------------------------------ |
| `build`   | downloads and updates the OpenStreetMap files, divides them into squares, publishes  |
| `osm`     | which tags are kept, and what is made of them. Surmai's backend uses it for Overpass |
| `squares` | the squares and the format of the files. Surmai's backend reads them with it         |
| `places`  | the list of places that Surmai comes with                                            |
| `main.go` | the settings and the schedule; `files.go` is the web server                          |
