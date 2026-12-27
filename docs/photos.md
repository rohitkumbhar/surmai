# Trip photos from Immich

Surmai can show the photos of a trip on the days they were taken, from an album on an [Immich](https://immich.app) server.
The photos stay in Immich: Surmai keeps the link of the album, and passes the pictures on when someone looks at them.

This is **off** by default, and until it is turned on nothing about photos shows.

## Turning it on

You need Immich **3.2 or newer**.

1. Sign in as the administrator, open **Site Settings → Photos** and choose **Only these servers**.
2. Under **Address in the links**, enter the address people see when they share an album, such as
   `https://photos.example.com`.
3. If Surmai reaches Immich somewhere else, enter that under **Address for Surmai**, such as `http://immich-server:2283`
   when both run in the same Docker network.
4. **Check the connection** shows which version answers. Then **Save**.

People see the change the next time they open Surmai. Links to any other server are refused, and Surmai never calls them.

## Adding an album

Anyone who can edit a trip can add up to 10 albums to it.

1. In Immich, open the album, choose **Share**, and create a link **without a password**. If the link gets an end date, the
   photos leave the trip on that day.
2. In Surmai, open the trip and choose **Add an album** under **Basic Information**, or **Photo album** in the menu with
   the three dots.
3. Paste the link, check that it is the right album, and add it.

The names of the albums a trip has show under **Basic Information**. For two weeks after a trip, the home page also offers
to add its photos.

Photos show on the **Itinerary**. The ones from days it does not show are at its end, under **Other photos**. Videos show
as a picture, and play in Immich only. Up to 5,000 photos of an album are shown. Photos added to the album later appear
within about 5 minutes.

## Who sees the photos

**Everyone who can open the trip**: its owner, its collaborators, and travelers on it who have an account with the same
email address. They see the photos, not the link.

- Removing an album from a trip, or the link in Immich, takes the photos off the trip. A browser may keep pictures it has
  already shown for up to an hour.
- When a collaborator is removed from a trip, or their account is deleted, the albums they added go as well.
- Surmai asks Immich for the time, size and kind of each photo. It ignores file names, places, people and camera details.
  A picture itself is passed on as Immich made it.
- The links are in Surmai's database, and so in its backups. Whoever can read those can open the albums. Exports of a trip,
  calendars, the printed itinerary and AI assistants get neither the photos nor the links.

## When photos do not show

| Message                                     | What to do                                                                                  |
| ------------------------------------------- | ------------------------------------------------------------------------------------------- |
| The link no longer works                    | It ended or was removed. Create a new one, and add it the same way: it replaces the old one |
| The link now asks for a password            | Remove the password in Immich, or add a link without one                                    |
| Immich does not answer                      | Try **Check the connection** in the settings. The server's log has the reason               |
| The photo server is not allowed any more    | The administrator removed it from the list, or turned photos off                            |
| The photos need a connection to your server | Photos are not saved for offline use                                                        |
| Photos are on the wrong day                 | Surmai uses the time Immich shows for a photo. Correct it there                             |
