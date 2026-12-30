# Fixing time zones in Surmai

A plan for making every date and time in Surmai mean one thing, carry the time zone it happened in, and convert
correctly, including the bookings saved before Surmai knew any time zones.

## Where things stand

Surmai stores the time of a booking as the **local wall-clock time at the place, written as if it were UTC**: a flight
that leaves New York at 08:15 is stored as `08:15Z`, and the web app shows `08:15` wherever it is opened (see
`backend/localtime` and `src/lib/localTime.ts`). That is the right meaning for travel plans, since a boarding pass, a
check-in time or a museum slot is a local time. Next to each of those local times Surmai now keeps the time zone it is
in, when it can tell.

| Field                                          | Stores                                                 | Time zone                                                     |
| ---------------------------------------------- | ------------------------------------------------------ | ------------------------------------------------------------- |
| `transportations.departureTime`, `arrivalTime` | local time at the origin and the destination           | `departureTimezone` and `arrivalTimezone`, empty when unknown |
| `lodgings.startDate`, `endDate`                | local check-in and check-out                           | `timezone`, empty when unknown                                |
| `activities.startDate`, `endDate`              | local start and end                                    | `timezone`, empty when unknown                                |
| `transportations.metadata.portCalls` (cruise)  | ship time at each port of call, as the cruise gives it | none: ship time has no zone, and is shown as written          |
| `trip_expenses.occurredOn`                     | a day, at midnight                                     | not needed                                                    |
| `trips.startDay`, `endDay`                     | the first and last days, at midnight                   | not needed                                                    |
| `trips.startDate`, `endDate` (legacy)          | the browser's local midnight and end of day, instants  | the browser's, which is not saved                             |

### Trip dates

Trip dates are calendar days. The web app always saved them as the browser's local midnight and end of day, as real
instants, in `startDate` and `endDate`, so a trip created in Paris started a day early for a collaborator in New York.

A first fix rewrote those fields as days in place. It was taken back out of the MCP server PR because the review found
three problems: it added a day to trips created west of UTC by owners without a profile zone (the create form saved
the end to the second, not the millisecond), the old values were lost with no way back, and older apps kept writing
the old form afterwards.

Trip dates now follow the same approach as booking zones: **nothing is rewritten**. `startDate` and `endDate` keep
exactly what was saved, for every app and client that reads or writes them. Next to them, `startDay` and `endDay` hold
the days, stored like every other date, and `daysSource` says how they were found (`backend/tripdates`):

- **`picked`:** sent by a client that knows about days. The web app sends them with the legacy dates; a client that
  sends only days gets legacy dates filled in, in the saver's or the owner's profile zone or else UTC, for older apps
  to read.
- **`zone`:** read in the profile zone of whoever saved the trip, or of its owner, where the legacy dates are exactly
  midnight and the end of a day. Exact anywhere.
- **`offset`:** read from the legacy dates alone. Local midnight falls on a quarter hour in UTC, and adding 13 hours
  finds the day for every offset from UTC-10 to UTC+13. An end is rounded up to the next whole second first, which
  covers both the create form's `23:59:59.000` and the edit form's `23:59:59.999`.
- **`fallback`:** legacy dates that are midnight nowhere, such as from a script, read in the owner's zone or UTC.

Days a client sends are kept as sent, even when they are not a change, and never replaced by days worked out from the
dates sent with them: far enough apart, two zones have midnight at the same instant on different days. How the days were
found is the server's to say, so a client cannot set `daysSource`. A day that is not a date, or a last day sent before
the first, is refused; when a client moves only one end of a trip past the other, the other end goes with it.

A hook works the days out again whenever an older app, an offline device, an import, a script or the dashboard changes
the legacy dates, and the server fills in the days of existing trips when it starts, writing only the new fields and
leaving `updated` alone. The web app shows a trip's days as its own local midnight and end of day, so the rest of the
app is unchanged, and the year filters, the upcoming and past lists, the Travel Board, the calendar export, the MCP
tools and the email importer's trip matcher all go by the days. Rolling back to an older release only leaves the new
fields unread; the down migration removes them.

PocketBase stores every date field as UTC text (`2006-01-02 15:04:05.000Z`) and compares dates in filters as strings.
It reads an input with an offset as that instant and one without a zone as UTC (`types.DateTime`, through
`spf13/cast`); none of this changed from 0.39 to 0.43.3, the latest release that could be found, and the JS SDK 0.29
sends dates as given.

Times are read, written or converted in these places:

- `src/lib/localTime.ts`: `toStored`, `fromStored`, `instant` and `minutesBetween` for booking times, and the trip day
  helpers. `src/lib/time.ts` keeps `fakeAsUtcString` (seven booking forms and the expense form) and
  `convertSavedToBrowserDate` (every API reader) as aliases of `toStored` and `fromStored`, and `travelMinutes` (Travel
  Board) uses `minutesBetween`.
- `src/lib/api/pocketbase/trips.ts`: reads a trip's days as the browser's local midnight and end of day, and sends the
  days with the legacy dates.
- `backend/localtime`: `Wall`, `Stored`, `Format` and `Day` read the stored form; `Instant` and `Duration` convert with
  a zone.
- `backend/timezones`: works out booking zones, on save and in the backfill.
- `backend/tripdates`: trip days, and their inference from legacy trip dates.
- `backend/routes/generate_ics_data.go`: the calendar export, with the booking zone fields and the trip days.
- `backend/mcpserver`: gives local times as stored, with the booking zone fields, and trip dates as days.
- `backend/assistant/plan.go`: the email importer keeps the clock time the email gives, whatever UTC offset the model
  adds, checks that offset against the booking's zone, and matches bookings to trips by their days.

## What was wrong, and what is left

Fixed on `feature/time-zones`:

1. **Most bookings had no time zone.** Only flights picked from the airport list (since February 2025) and stays,
   activities and car rentals picked from the place list (since July 2025) carried one, and only in a free-form
   `metadata` JSON. Bookings now have zone fields, filled from every source described in "The backfill".
2. **The calendar export was an hour off near daylight-saving changes.** It read the offset at the instant the stored
   value would be in UTC, not at the local time it stands for. It now converts with `localtime.Instant`.
3. **The convention was re-implemented in five places**, in two languages, with different names. There is now one
   implementation per side, though the booking forms still call the old helper names (phase 4).
4. **The email importer shifted times by the model's UTC offset** ([#347](https://github.com/rohitkumbhar/surmai/issues/347)).
   The response schema asks for RFC 3339 times, which need an offset, so a model gave one, and the importer stored the
   instant: 14:30 at -06:00 was shown as 20:30. It now keeps the clock time as written, flags an offset that the
   booking's zone is not at on that date, and the prompt and schema ask for the local time as written, never converted
   to UTC. A model that converts to UTC anyway cannot be told apart from a stated `Z`, and bookings imported shifted
   before this cannot be told apart from others, so they stay as they are.
5. **`fakeAsUtcString` worked by accident:** `dayjs(date, 'UTC')` passed `'UTC'` as a parse format, and a time in the
   browser's own spring-forward gap was saved an hour later. `toStored` reads the picked fields directly.
6. **Trip dates depended on the browser's zone.** See "Trip dates".

Still to do:

1. **Many old bookings stay floating.** Where nothing says where a booking happens, its zone stays unknown until
   someone picks one, which needs the zone picker (phase 4).
2. **The stored `Z` reads as UTC** to anyone looking at the database, the PocketBase dashboard, the REST API or an
   export. It stays, for the reasons in "Keeping the Z".
3. **Old bookings may not follow the convention at all.** See "Bookings saved before time zones" below.

## Target model

**Keep local wall-clock times as the source of truth, and store the IANA time zone next to each of them**, as an
iCalendar event does with `DTSTART;TZID=Europe/Paris:20270410T081500`.

- A time with a zone is a real instant: durations, calendar export, reminders and "now" all work.
- A journey with a zone at only one end is exported with both times floating, so that it keeps its length.
- A time without a zone stays a **floating** local time. It is shown as entered, exported to calendars without a
  `TZID` (which RFC 5545 allows), and left out of durations instead of guessed.
- No stored time value changes, so display, sorting by day, offline copies and exports keep working through every
  phase.

The alternative, storing UTC instants plus a zone, was rejected. Every booking without a known zone would have to be
given one at migration time or be stored wrong, and every reader would change at once.

### Schema

Add plain text fields holding an IANA zone name, empty when unknown:

| Collection        | New fields                                                  |
| ----------------- | ----------------------------------------------------------- |
| `transportations` | `departureTimezone`, `arrivalTimezone`                      |
| `lodgings`        | `timezone`                                                  |
| `activities`      | `timezone`                                                  |
| all three         | `timezoneSource` (JSON): how each zone was found, see below |

`timezoneSource` holds one entry per zone: `picked` (someone chose it, or set it directly through the API), `place`,
`airport`, `coordinates`, `destination`, or `unknown` (Surmai looked and found nothing, so the time is floating). It
lets the UI ask the user to confirm guesses, and Surmai never replaces a `picked` zone.

A car rental, like any journey, has a zone at each end, since it can be returned somewhere else.

The time fields keep their type and their `Z`, documented as "local time, encoded as UTC". Every date and time in
Surmai is stored this way, so the encoding is consistent; the zone that turns a time into an instant lives beside it.
See "Keeping the Z" below.

### One implementation per side

- **Go: `backend/localtime`** (absorbing the helpers in `mcpserver`; trip days are in `backend/tripdates`):
  - `Wall` and `Stored`, between a stored value and the wall-clock time it stands for, and `Format` and `Day`
  - `Instant(stored, zone)`, which converts with explicit daylight-saving rules: a time in the spring-forward gap moves
    forward by the gap, and a time in the autumn overlap takes the first occurrence, as calendar apps do
  - `Duration(departure, departureZone, arrival, arrivalZone)`, and `Location` and `Valid` for zone names
- **TypeScript: `src/lib/localTime.ts`**, with `toStored(local)`, `fromStored(value)`, `instant(value, zone)` and
  `minutesBetween`, which `fakeAsUtcString` and `convertSavedToBrowserDate` now call. The forms move onto them directly
  in phase 4.

The calendar export, the Travel Board, the MCP tools and the email importer go through these. Still to come:
`departureAt` and similar instants in the MCP tools (phase 5).

## Capturing zones for new bookings

- **Flights:** from the airport list, as today, written to the new fields.
- **Other journeys, stays, activities:** from the place picker when a known place is chosen. Otherwise default to the
  trip destination's zone when the trip has one zone, else the owner's profile zone, and show it under the time fields
  ("Times are in Europe/Paris"). A zone picker lets the user change it, which records `picked`. Whether the owner's
  profile zone is offered as that default is still to be decided: unlike the backfill, which never assumes it, the
  form would show it for the person to confirm.
- **Email importer:** done on `feature/time-zones`. It keeps the local time as written and checks a model's offset
  against the zone the save hook finds from the airport, place or trip; if nothing gives a zone, it stays empty.
- **Display:** show the zone's abbreviation next to a time when it differs from the trip's main zone, for example
  "08:15 EDT" on a trip to Paris.

## Bookings saved before time zones

What old records hold depends on when they were saved:

| Saved                    | Time values                    | Time zone information                                                                                                                                            |
| ------------------------ | ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| before 2024-12-20        | real instants from the browser | none                                                                                                                                                             |
| 2024-12-20 to 2025-02-02 | local times written as UTC     | flights store the airport's IATA code in `origin` and `destination`; the airport list had no zones yet, and stays and activities have only a name and an address |
| 2025-02-02 to 2025-07-14 | local times written as UTC     | flights picked from the airport list carry `metadata.origin.timezone`; other bookings have none                                                                  |
| since 2025-07-14         | local times written as UTC     | stays, activities and car rentals picked from the place list carry `metadata.place.timezone`                                                                     |
| imported from email      | local times written as UTC     | whatever the importer filled in                                                                                                                                  |

Trips also gained zones on their destinations in February 2025, but only when a trip is saved
(`hooks/add_timezone_to_destinations.go`), so older trips may still lack them.

### The backfill

The migration `1797800000_add_timezones_to_bookings` only adds the fields. The backfill (`timezones.Backfill`) runs when
the server starts, before it takes any request, and only looks at bookings whose zones were never worked out. It can
run any number of times, never overwrites a zone that is already set, and **never changes a time value**. It writes
the zone fields directly, without touching a booking's `updated` time, since working out a zone is not a change anyone
made. For each zone to fill it tries, in order, and records where the answer came from:

1. **A zone already in `metadata`** (`origin`, `destination` or `place`): `place`.
2. **Coordinates in `metadata` without a zone:** the zone from `tzf`, already a dependency: `coordinates`.
3. **Flights:** the IATA code in `origin` or `destination`, looked up in the airports collection. Its zones were
   backfilled in 2025-02. This covers flights from before any zone was saved, as long as the instance has the airport
   dataset loaded: `airport`.
4. **A name that matches one of the trip's destinations** (ignoring case and accents): the place's name, or else a
   journey's origin or destination text, or a stay's or an activity's own name. A destination without a saved zone,
   which the save hook never added for trips nobody has edited since, gets one from its coordinates with `tzf`, without
   saving it to the trip: `destination`.
5. **Stays, activities, car rentals and parking on a trip whose destinations are all in one zone:** that zone:
   `destination`. Not other journeys, which may start or end at home.
6. **Anything else stays unknown**, a floating time, as described in "Target model". In particular the owner's profile
   zone is never assumed for a trip's first departure or last arrival: those stay unknown until someone picks a zone.

Records saved before 2024-12-20 hold real instants, not local times. They are left as they are: they cannot be told
apart from later records with certainty, because their collections had no dependable creation time then (to be checked
per collection), and the project was a few weeks old. An instance owner who has such data can fix it by hand.

The same rules run whenever a booking is saved, by a hook on the three collections, so zones stay right whichever
client saves it: the current app, an older app still open in someone's browser, an offline device syncing, the email
importer, an MCP client, a trip import or the REST API. A zone is worked out again only when the end of the booking it
is for changes: its place or airport, the booking's type or trip, or a stay's or an activity's name. When a trip's
destinations change, only the zones that came from them, or that nothing gave, are worked out again. A valid zone a
client sets directly is recorded as `picked`, also when it is the one Surmai had worked out, unless the client sends
`timezoneSource` too; one that is cleared, or is not a zone, is worked out again.

Zones Surmai worked out are not edits. An offline device deleting a booking gets no conflict because its zone changed
meanwhile, unless someone picked that zone.

Around the backfill:

- **Back up first.** Litestream already replicates the database; the release notes should still say to take a copy.
- **Report:** the server logs what the backfill found on start: how many bookings it checked, the zones found from
  each source and how many bookings were left with floating times. A booking that cannot be saved is logged and tried
  again on the next start, without holding up the rest. `Backfill` also has a dry run that only reports.
- **Ask users to confirm guesses:** a banner on a trip with guessed or unknown zones, opening a list with a zone
  picker for each. Confirming records `picked`. This comes with the zone picker in phase 4.
- **Down migration:** removes the fields. The calendar export and the MCP tools then treat every booking time as
  floating again, as before.

## Phases

1. **Trip dates as local days. Done on `feature/time-zones`**, as described in "Trip dates", which replaces
   `feature/trip-local-dates`.
2. **One implementation. Done on `feature/time-zones`.** `backend/localtime` and `src/lib/localTime.ts` exist, with
   tests over the gaps and overlaps of New York, London and Lord Howe (a 30-minute change), and Kathmandu (+5:45) and
   Kiritimati (+14). The calendar export, the MCP tools and the Travel Board go through them, which fixed the calendar's
   daylight-saving bug, and saving a time in the browser's own spring-forward gap no longer moves it an hour.
   `fakeAsUtcString` and `convertSavedToBrowserDate` are now thin aliases of `toStored` and `fromStored`; the forms move
   off them with the form work in phase 4, so the redesign can land first. The email importer keeps the times the
   email gives (issue #347).
3. **Schema and backfill. Done on `feature/time-zones`, except the banner**, which moves to phase 4.
4. **Capture zones going forward:** the forms, the zone picker, and showing zones next to times.
5. **Use the instants:** flight durations on the Travel Board, `TZID` in the calendar export, `departureAt` in the MCP
   tools, then reminders and a "today" view.

Each phase ships on its own and leaves the data readable by the one before it.

### Retiring the legacy trip dates

`trips.startDate` and `endDate` are the only fields this work deprecates. Booking times keep their fields, and the zones
in booking `metadata` stay, since that is what the place and airport pickers save.

The web app is Surmai's only client, and the server serves it, so a page loaded fresh always matches the server. The one
case to handle is a page left open, or an installed app left running, while the server is upgraded: it keeps running the
old code. The app uses vite-plugin-pwa's own update helper for that (`src/lib/offline/appUpdates.ts`): it checks for a
new version when the page is looked at again, when the connection comes back and once an hour, and the service worker,
in `autoUpdate` mode, takes over and reloads the page once, with nothing to click. The reload waits while a dialog is
open, while a form or field that was used is still on the page and not saved, and until the page has been left alone for
a few seconds, so nothing half typed is lost. The new version takes the old one's files away, so a screen opened for the
first time meanwhile cannot load its code; the page then reloads as soon as nothing half typed is on it, without waiting
to be left alone. Changes made offline wait on the device and are sent after the reload. There is no version protocol
between the app and the server.

That makes two releases enough:

1. **The release with this work:** keep both, in step, as described in "Trip dates", and ship the update helper.
2. **The next release: drop the columns.**
   - The migration first fills in the days of any trip that still has none, as the backfill does. That always gives a
     day, since both dates are required, so it never has to stop the server from starting.
   - It copies the original values into a small hidden table before dropping the columns, so the down migration
     restores them exactly.
   - Drop `startDate`, `endDate` and the `endDate` index, and add indexes on `startDay` and `endDay`.
   - Remove every fallback for trips without days: in the trip API, the list and year filters, `tripdates.Days`, the
     yearly expense summary, the email importer's trip matcher and the calendar export. Invitations carry the days
     next to the dates since this work; stop sending the dates, and show the days.
   - Exports write only days. Importing an old archive keeps reading its `startDate` and `endDate` into days, for good.

What this leaves uncovered, and why it is acceptable:

- **A page from the first release, before it reloads**, which is minutes unless a form is left open on it. Its writes still save the days, since PocketBase
  ignores the fields it no longer has. Its trip lists fail, because their filters fall back to `endDate`, until the
  reload a moment later. Leaving that fallback out of the first release's filters would avoid even this.
- **An instance served over plain HTTP.** Browsers only run service workers over HTTPS or on localhost, so a page left
  open there does not reload by itself. Every fresh load is current, and a page left open has the same brief list
  failure until it is reloaded.
- **A page from before the first release**, which has no update helper, would have to stay open across two upgrades.

The old helper names `fakeAsUtcString` and `convertSavedToBrowserDate` are code, not data, and go in phase 4 when the
forms move onto the shared helpers.

### Keeping the Z

Dropping the `Z` was once an optional sixth phase. It is not planned: keeping it is the consistent choice, and the
cheaper one.

- **The cost of keeping it** is only that `08:15Z` reads as 08:15 UTC to someone looking at the raw database, the
  PocketBase dashboard, the REST API or an export. Everything in Surmai reads times through `backend/localtime` and
  `src/lib/localTime.ts`, which document the encoding, and the zone fields say where each time is.
- **The cost of dropping it** is a breaking change everywhere at once. PocketBase date fields always hold UTC, so the
  fields would become text, and every stored time would be rewritten. Older apps still open in browsers, offline
  devices with changes waiting, earlier exports, MCP and REST clients and the app's own date filters all send or
  expect the `Z`, and each would need a compatibility path. Date validation, sorting and range filters would have to
  be rebuilt on text.

## Testing

- **Go:** table tests for `localtime` over zones and daylight-saving changes; `timezones` tests for each source in the
  backfill order, the save hooks, picked zones, car rentals and the backfill itself; `tripdates` tests over thirteen
  browser zones with both form shapes, the edges of the world and midnight clock changes, the hooks and the backfill;
  and old and new archives through export and import.
- **Vitest:** stub `TZ`, as `tests/unit/lib/time.test.ts` does, for the shared helpers and the trip API. The forms get
  tests when they move onto the helpers in phase 4.
- **Playwright:** `tests/e2e/pages/TimeZones` saves trips and bookings in a browser in one zone and opens them in
  browsers in others (New York, Tokyo, Honolulu, Kiritimati, Los Angeles, Paris), through the forms and as an older
  app would have saved them, and checks the stored values and that every browser shows the same days and times.

## Decisions

- The owner's profile zone is not assumed for a trip's first departure or last arrival; those stay unknown until
  someone picks a zone.
- A booking whose two ends can be in different zones, such as a car rental returned elsewhere, has two zones like
  journeys do.
- The `Z` stays, as described in "Keeping the Z".
- Backward compatibility comes first: no stored time changes, the new fields are optional for every client, and older
  clients keep working without knowing about them.
