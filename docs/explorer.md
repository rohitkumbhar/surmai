# Destination explorer

The explorer shows things to do around the destinations of a trip on its map, and adds them to the trip. It is **off** by
default.

Surmai keeps the places itself. It fetches those around the destinations of current and upcoming trips ahead of time, so
exploring does not wait for another service, and one that is down is not noticed.

## Turning it on

1. Start a [Gazetteer](../gazetteer/README.md) for the countries your people travel to, or for the whole world.
2. Sign in as the administrator and open **Site Settings → Destination explorer**.
3. Choose **Gazetteer** and enter its address, such as `http://gazetteer:8080`.
4. Turn the explorer on and save. The page shows how many places have arrived.

People see it the next time they open Surmai: a destination opened on a trip's **Map** tab then lists things to do around
it. The rest of the map is there with or without the explorer.

| Setting                  | Default  |                                                                                                                 |
| ------------------------ | -------- | --------------------------------------------------------------------------------------------------------------- |
| Where places come from   | Overpass | A Gazetteer, or an [Overpass](https://wiki.openstreetmap.org/wiki/Overpass_API) server                          |
| Around a destination     | 50 km    | How far to fetch ahead of time: 10, 25 or 50 km. People can look further, and then wait a moment the first time |
| What people can look for | all      | Attractions, culture, parks and nature, food and drink                                                          |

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
- Places that no trip needs and nobody looks at are deleted after 30 days. Activities that were added to a trip stay.
- When the source does not answer, Surmai tries again after a while, at least every hour.

## What leaves your server

Your server asks the Gazetteer for the squares around the destinations, each about 55 km high. It does not say for whom or
for which trip. With a Gazetteer of your own nothing leaves your network, except that Gazetteer downloads OpenStreetMap's
files. An Overpass server sees the same squares.

Browsers only talk to Surmai.

The places are from OpenStreetMap contributors, and the explorer says so.
