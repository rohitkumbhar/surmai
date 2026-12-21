# Fixing time zones in Surmai

A plan for making every date and time in Surmai mean one thing, carry the time zone it happened in, and convert
correctly, including the bookings saved before Surmai knew any time zones.

## Where things stand

Surmai stores the time of a booking as the **local wall-clock time at the place, written as if it were UTC**: a flight
that leaves New York at 08:15 is stored as `08:15Z`, and the web app shows `08:15` wherever it is opened (see the
comment in `src/lib/time.ts`). That is the right meaning for travel plans, since a boarding pass, a check-in time or a
museum slot is a local time. What is missing is the time zone that goes with each of those local times.

| Field                                          | Stores                                                | Time zone                                                                       |
| ---------------------------------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------- |
| `transportations.departureTime`, `arrivalTime` | local time at the origin and the destination          | `metadata.origin.timezone` and `metadata.destination.timezone`, when they exist |
| `lodgings.startDate`, `endDate`                | local check-in and check-out                          | `metadata.place.timezone`, when it exists                                       |
| `activities.startDate`, `endDate`              | local start and end                                   | `metadata.place.timezone`, when it exists                                       |
| `trip_expenses.occurredOn`                     | a day, at midnight                                    | not needed                                                                      |
| `trips.startDay`, `endDay`                     | the first and last days, at midnight                  | not needed                                                                      |
| `trips.startDate`, `endDate` (legacy)          | the browser's local midnight and end of day, instants | the browser's, which is not saved                                               |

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
  sends only days gets legacy dates filled in, in the saver's or the owner's profile zone, for older apps to read.
- **`zone`:** read in the profile zone of whoever saved the trip, or of its owner, where the legacy dates are exactly
  midnight and the end of a day. Exact anywhere.
- **`offset`:** read from the legacy dates alone. Local midnight falls on a quarter hour in UTC, and adding 13 hours
  finds the day for every offset from UTC-10 to UTC+13. An end is rounded up to the next whole second first, which
  covers both the create form's `23:59:59.000` and the edit form's `23:59:59.999`.
- **`fallback`:** legacy dates that are midnight nowhere, such as from a script, read in the owner's zone or UTC.

A hook works the days out again whenever an older app, an offline device, an import, a script or the dashboard changes
the legacy dates, and the server fills in the days of existing trips when it starts, writing only the new fields and
leaving `updated` alone. The web app shows a trip's days as its own local midnight and end of day, so the rest of the
app is unchanged, and the year filters, the upcoming and past lists, the Travel Board, the calendar export, the MCP
tools and the email importer's trip matcher all go by the days. Rolling back to an older release only leaves the new
fields unread; the down migration removes them.

PocketBase stores every date field as UTC text (`2006-01-02 15:04:05.000Z`) and compares dates in filters as strings.
It reads an input with an offset as that instant and one without a zone as UTC (`types.DateTime`, through
`spf13/cast`); none of this changed from 0.39 to 0.43.3, the latest release, and the JS SDK 0.29 sends dates as given.

Times are read, written or converted in these places today:

- `src/lib/time.ts`: `fakeAsUtcString` (seven booking forms and the expense form), `convertSavedToBrowserDate` (every
  API reader), `travelMinutes` (Travel Board)
- `backend/routes/generate_ics_data.go`: `applyActualTimezone` turns local times into instants for the calendar export
- `backend/mcpserver`: gives local times as stored, with the place's zone when known
- `backend/assistant/plan.go`: the email importer drops the UTC offset a model gives and keeps the local time
- `backend/tripdates`: trip days, and the conversion of legacy trip dates

## What is still wrong

1. **Most bookings have no time zone.** Only flights picked from the airport list (since February 2025) and stays,
   activities and car rentals picked from the place list (since July 2025) carry one, and only in a free-form
   `metadata` JSON. Without it Surmai cannot work out a flight's duration, put an event at the right time in a calendar
   app, say "your train leaves in 2 hours", or send reminders.
2. **The calendar export is an hour off near daylight-saving changes.** `applyActualTimezone` reads the offset at the
   instant the stored value would be in UTC, not at the local time it stands for. For a few hours around each change
   it picks the wrong offset.
3. **The convention is re-implemented in five places**, in two languages, with different names. A new feature has to
   rediscover it, as the MCP server did on this branch.
4. **The stored `Z` is misleading.** Anyone reading the database, the PocketBase dashboard, the REST API or an export
   takes `08:15Z` for 08:15 UTC.
5. **`fakeAsUtcString` works by accident:** `dayjs(date, 'UTC')` passes `'UTC'` as a parse format.
6. **Old bookings may not follow the convention at all.** See "Bookings saved before time zones" below.

## Target model

**Keep local wall-clock times as the source of truth, and store the IANA time zone next to each of them**, as an
iCalendar event does with `DTSTART;TZID=Europe/Paris:20270410T081500`.

- A time with a zone is a real instant: durations, calendar export, reminders and "now" all work.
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
  - `Local`, a wall-clock date and time, read from and written to the stored form
  - `Instant(local, zone)`, which converts with explicit daylight-saving rules: a time in the spring-forward gap moves
    forward by the gap, and a time in the autumn overlap takes the first occurrence, as calendar apps do
  - `Duration(departure, departureZone, arrival, arrivalZone)`, and helpers for days
- **TypeScript: `src/lib/localTime.ts`**, replacing `fakeAsUtcString` and `convertSavedToBrowserDate` with
  `toStored(local)`, `fromStored(value)` and `instant(value, zone)`. Forms and readers stop calling `dayjs` on stored
  values directly.

Every consumer then goes through these: the calendar export (fixing the daylight-saving bug), the Travel Board, the MCP
tools (adding `departureAt` and similar instants when the zone is known), and the email importer.

## Capturing zones for new bookings

- **Flights:** from the airport list, as today, written to the new fields.
- **Other journeys, stays, activities:** from the place picker when a known place is chosen. Otherwise default to the
  trip destination's zone when the trip has one zone, else the owner's profile zone, and show it under the time fields
  ("Times are in Europe/Paris"). A zone picker lets the user change it, which records `picked`.
- **Email importer:** keep the local time as now. When the model gives an offset, pick the zone from the airport code
  or address, and confirm that the offset matches it on that date; if neither gives a zone, leave it empty.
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
4. **A place name that matches one of the trip's destinations** (ignoring case and accents), using that destination's
   zone. The migration first fills in destination zones from their coordinates with `tzf`, which the save hook never
   did for trips nobody has edited since: `destination`.
5. **Stays, activities, car rentals and parking on a trip whose destinations are all in one zone:** that zone:
   `destination`. Not other journeys, which may start or end at home.
6. **Anything else stays unknown**, a floating time, as described in "Target model". In particular the owner's profile
   zone is never assumed for a trip's first departure or last arrival: those stay unknown until someone picks a zone.

Records saved before 2024-12-20 hold real instants, not local times. They are left as they are: they cannot be told
apart from later records with certainty, because their collections had no dependable creation time then (to be checked
per collection), and the project was a few weeks old. An instance owner who has such data can fix it by hand.

The same rules run whenever a booking is saved, by a hook on the three collections, so zones stay right whichever
client saves it: the current app, an older app still open in someone's browser, an offline device syncing, the email
importer, an MCP client, a trip import or the REST API. A zone is worked out again only when the booking's place,
type, name or trip changes, and the bookings of a trip follow when its destinations change. A zone a client sets
directly is recorded as `picked`.

Around the backfill:

- **Back up first.** Litestream already replicates the database; the release notes should still say to take a copy.
- **Report:** the server logs what the backfill found on start: how many bookings it checked, the zones found from
  each source and how many bookings were left with floating times. `Backfill` also has a dry run that only reports.
- **Ask users to confirm guesses:** a banner on a trip with guessed or unknown zones, opening a list with a zone
  picker for each. Confirming records `picked`. This comes with the zone picker in phase 4.
- **Down migration:** removes the fields, which nothing but the zone helpers reads yet.

## Phases

1. **Trip dates as local days. Done on `feature/time-zones`**, as described in "Trip dates", which replaces
   `feature/trip-local-dates`.
2. **One implementation. Done on `feature/time-zones`.** `backend/localtime` and `src/lib/localTime.ts` exist, with
   tests over the gaps and overlaps of New York, London and Lord Howe (a 30-minute change), and Kathmandu (+5:45) and
   Kiritimati (+14). The calendar export, the MCP tools and the Travel Board go through them, which fixed the calendar's
   daylight-saving bug, and saving a time in the browser's own spring-forward gap no longer moves it an hour.
   `fakeAsUtcString` and `convertSavedToBrowserDate` are now thin aliases of `toStored` and `fromStored`; the forms move
   off them with the form work in phase 4, so the redesign can land first. The email importer is unchanged.
3. **Schema and backfill. Done on `feature/time-zones`, except the banner**, which moves to phase 4.
4. **Capture zones going forward:** the forms, the zone picker, the importer, and showing zones next to times.
5. **Use the instants:** flight durations on the Travel Board, `TZID` in the calendar export, `departureAt` in the MCP
   tools, then reminders and a "today" view.

Each phase ships on its own and leaves the data readable by the one before it.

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

- **Go:** table tests for `localtime` over zones and daylight-saving changes; migration tests seeded with records from
  each period in the table above, checking each source in the backfill order.
- **Vitest:** stub `TZ`, as `tests/unit/lib/time.test.ts` does, for the shared helpers and forms.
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
