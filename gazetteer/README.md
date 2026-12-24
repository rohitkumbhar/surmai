# Gazetteer

Gazetteer makes small files of points of interest out of [OpenStreetMap](https://www.openstreetmap.org/) and serves
them. Surmai's destination explorer has its places from there. How to connect the two, and what administrators can set in
Surmai, is in [docs/explorer.md](../docs/explorer.md).

It is a program of its own, with its own image. It needs no database, no account and no access to Surmai.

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

It makes the files when it starts and then on schedule, and serves them on port 8080 the whole time. For development,
`docker-compose.dev.yaml` in the root folder starts one with Iceland.

| Variable               | Default       |                                                                                                                       |
| ---------------------- | ------------- | --------------------------------------------------------------------------------------------------------------------- |
| `GAZETTEER_AREAS`      | has to be set | `planet` for the whole world, or areas as [Geofabrik](https://download.geofabrik.de/) names them, separated by commas |
| `GAZETTEER_SCHEDULE`   | `weekly`      | or `daily`, `monthly`                                                                                                 |
| `GAZETTEER_EXTRA_TAGS` |               | more [OpenStreetMap tags](https://wiki.openstreetmap.org/wiki/Map_features) to keep, such as `craft=brewery`          |
| `GAZETTEER_DATA`       | `/data`       | the folder for everything it keeps                                                                                    |
| `GAZETTEER_LISTEN`     | `:8080`       | the address to serve on                                                                                               |

`gazetteer build` makes the files once and ends, and `gazetteer serve` only serves what is there.

Changing the areas or the tags makes new files at the next start.

### Disk

The file of an area stays on the disk and is only brought up to date, so the large download happens once. While that is
done there are two of it for a while.

| Area            | Download | Allow about |
| --------------- | -------- | ----------- |
| Iceland         | 65 MB    | 0.2 GB      |
| France          | 4.8 GB   | 12 GB       |
| Europe          | 33 GB    | 80 GB       |
| The whole world | 96 GB    | 220 GB      |

### The whole world

Measured in December 2026 on a machine with 20 cores and an NVMe disk:

- **Changes:** ten days of them took 68 minutes, with 4.5 GB of memory and five cores. The whole file is written anew
  several times.
- **Files:** making them took 12 minutes.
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
  Somewhere to eat or drink only has one with an entry of its own in Wikipedia or Wikidata, because the branches of a
  chain have names in many languages too.
- Fields that are empty are left out. Readers have to ignore fields and tags they do not know.
- The fingerprint is the first 12 characters of the SHA-256 of `pois`, exactly as it is written in the file. The date is
  not part of it, so a square that did not change keeps its file.

A replaced file stays for 30 days, for readers that still go by an older index, and is then deleted.

Anything that would mislead an older reader gets a new folder, `v2`, beside this one: people update Surmai and Gazetteer
at different times. Surmai's backend uses the packages [squares](squares) and [osm](osm) from here, so both always mean
the same by a square and a tag.

## Credit

The data is © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), under the
[Open Database License](https://opendatacommons.org/licenses/odbl/). The page at `/` says so. If you serve the files
another way, say it there too.

## Development

```sh
go test ./...                     # needs neither osmium nor the internet
docker compose -f ../docker-compose.dev.yaml up --build gazetteer
```
