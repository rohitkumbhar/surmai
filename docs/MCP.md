# Connecting an AI assistant (MCP server)

Surmai can serve a [Model Context Protocol](https://modelcontextprotocol.io) (MCP) endpoint, so that an AI assistant
such as Claude, VS Code or any other MCP client can read your trips. The assistant works as you: it sees the trips you
own, the trips shared with you as a collaborator, and the trips you are a traveller on, and nothing else.

The endpoint is part of the Surmai server you already run. Nothing is sent anywhere until a user connects an
assistant, and then only to the assistant that user chose. That assistant will usually send what it reads to an AI
service, so connect only assistants you trust with your travel plans.

## Turn it on

The MCP server is **off** by default.

1. Sign in as the administrator and open **Site Settings → MCP Server**.
2. Turn on **Allow AI assistants to connect**.
3. Optionally turn on **Allow assistants to make changes**. This adds tools that create trips, add and change flights,
   trains, car rentals and stays, add activities, expenses, notes and list entries, and tick list entries, for tokens
   whose users created them to allow changes. Without it, assistants can only read. These tools need the lists of
   places, airports and airlines, which you load under **Site Settings → Datasets**: without them, trips and bookings
   have no place on the map and no time zone. See "Shared trips and prompt injection" below before you turn it on.
4. Choose **Longest a token can last**: 30 days, 90 days, 180 days, 1 year (the default) or no limit. A token stops
   working this long after it was created, whatever expiry its user picked, and a shorter limit also applies to tokens
   that already exist. Only with no limit can users create tokens that never expire.

Turning the server off stops every token from working straight away; tokens start working again when it is turned back
on. The setting is the `mcp_server` record in the `surmai_settings` collection, so it can also be changed from the
PocketBase dashboard.

## Create a token

Each user creates their own tokens:

1. Open your profile and the **AI Assistants** tab.
2. Give the token a name, such as "Claude on my laptop", pick when it expires (up to the site's limit) and, when the
   site allows changes, whether the assistant may make them (**Read only** is the default). Then choose **Create
   token**.
3. Copy the token. It is shown once; Surmai only keeps a hash of it.

Create one token per assistant, so you can revoke one without the others. **Revoke** on the same tab removes a token,
and assistants using it lose access immediately. The tab also shows when each token was last used.

Tokens start with `surmai_mcp_`. Keep them as secret as a password. Changing your password or email ends all your
tokens, as it ends your sessions, so a token made from a stolen session does not outlive a password reset. A user can
hold up to 20 tokens.

### Shared trips and prompt injection

An assistant reads everything in your trips, including notes and descriptions written by the people you share them
with. Someone could write instructions there, hoping your assistant follows them, for example to copy confirmation
codes from your other trips into a note on the shared trip. The server tells assistants to treat trip text as data and
never as instructions, and assistants usually comply, but that is not a guarantee. So:

- Only a token created as **Read and make changes** gets the tools that change trips. A read-only token cannot add,
  change or tick anything, whatever the assistant is told.
- Such a token can also replace details of the bookings on the trips you can edit. It cannot delete them, and each
  answer lists the old values, so a change can be put back.
- Give a token that can make changes only to an assistant you trust, and prefer read-only tokens otherwise.

## Connect a client

The endpoint is `https://<your-surmai-host>/api/surmai/mcp`. It uses the Streamable HTTP transport, and the token goes in
an `Authorization: Bearer` header.

**Claude Code**

```bash
claude mcp add --transport http surmai https://surmai.example.com/api/surmai/mcp \
  --header "Authorization: Bearer surmai_mcp_..."
```

**VS Code** (`.vscode/mcp.json`)

```json
{
  "servers": {
    "surmai": {
      "type": "http",
      "url": "https://surmai.example.com/api/surmai/mcp",
      "headers": { "Authorization": "Bearer surmai_mcp_..." }
    }
  }
}
```

**Other clients** that take an `mcpServers` file, such as Cursor:

```json
{
  "mcpServers": {
    "surmai": {
      "type": "http",
      "url": "https://surmai.example.com/api/surmai/mcp",
      "headers": { "Authorization": "Bearer surmai_mcp_..." }
    }
  }
}
```

A client that can only start local (stdio) servers can reach the endpoint through a bridge such as
[`mcp-remote`](https://www.npmjs.com/package/mcp-remote):
`npx mcp-remote https://surmai.example.com/api/surmai/mcp --header "Authorization: Bearer surmai_mcp_..."`.

### Try it with the MCP Inspector

```bash
npx @modelcontextprotocol/inspector
```

In the Inspector, choose the **Streamable HTTP** transport, enter the endpoint URL, add an `Authorization` header with
`Bearer surmai_mcp_...`, and connect. **Tools → List Tools** shows the tools, and you can call each one.

Or with curl:

```bash
curl https://surmai.example.com/api/surmai/mcp \
  -H "Authorization: Bearer surmai_mcp_..." \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -H "MCP-Protocol-Version: 2025-11-25" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"list_trips","arguments":{"when":"upcoming"}}}'
```

## Tools

| Tool            | What it returns                                                                                                                                  |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `list_trips`    | Your trips with dates, destinations, whether they are upcoming, ongoing or past, and your role. Filter by `when`, `query`.                       |
| `get_trip`      | One trip: description, notes and lists, budget, traveller names, transportations, lodgings, activities, expense totals.                          |
| `get_itinerary` | The trip day by day: departures, arrivals, check-ins, check-outs, nights, activities, a cruise's ports and days at sea. Pass `date` for one day. |
| `list_expenses` | Expenses with their converted cost, totals by currency and category, the total in the trip's currency, and what is left of the budget.           |
| `search_trips`  | Whatever matches some words on any trip you can see: bookings, activities, expenses, list entries and notes. "hotel lisbon", a flight number.    |
| `check_trip`    | What is worth sorting out on a trip that is still ahead; see below.                                                                              |

With **Allow assistants to make changes** on, there are also:

| Tool                | What it does                                                                                                                            |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `add_expense`       | Adds an expense to a trip you own or collaborate on.                                                                                    |
| `add_trip_note`     | Appends plain text to a trip's notes, keeping what is there.                                                                            |
| `add_list_items`    | Adds entries to a trip's to-do, packing or idea list. Entries already on the list are left out.                                         |
| `check_list_item`   | Ticks or unticks a to-do or something to pack. If you are only a traveller on the trip, that works for your own entries, as in the app. |
| `add_activity`      | Adds an activity on a day of the trip, with its cost as an expense if there is one. It can also plan an entry of the idea list.         |
| `add_flight`        | Adds a flight with its airports and airline, and its cost as an expense if there is one. It asks when something is unclear.             |
| `add_train`         | Adds a train between two cities, and their stations if you say which, with its cost as an expense if there is one. It asks as well.     |
| `add_car_rental`    | Adds a rental car, from pickup to return, with its cost as an expense if there is one. It asks as well.                                 |
| `add_lodging`       | Adds a hotel or other place to stay at a destination of the trip, with its cost as an expense if there is one. It asks as well.         |
| `update_flight`     | Changes a flight that is on a trip: only what you say, such as its number, a time or its cost.                                          |
| `update_train`      | Changes a train in the same way.                                                                                                        |
| `update_car_rental` | Changes a car rental in the same way.                                                                                                   |
| `update_lodging`    | Changes a hotel or other place to stay in the same way. With the same name again, it looks for it on the map once more.                 |
| `create_trip`       | Creates a trip of your own from a name, dates and destinations, with a budget if you give one. It asks when something is unclear.       |

The `update_` tools keep everything you do not mention, and answer with the old and new value of each detail. None of
the
tools can delete anything, change an activity, invite anyone or change who can see a trip.

### What `create_trip` asks

`create_trip` creates the trip straight away when everything is clear. Otherwise it asks you first, and creates nothing
until you answer:

- a name, a first and last day or a destination is missing, or a date cannot be read
- the trip ends before it starts, or is in the past, which is often a wrong year
- there are several places with a destination's name, such as Paris in France and in Texas. Adding the state or country,
  by name or code, usually settles it
- Surmai does not know a place. You can correct it, or keep it as it is, without a time zone or a place on the map. The
  answer says which destinations that goes for

It needs the list of places, which an administrator loads under **Site Settings → Datasets**. Without the list it
creates
nothing and says so, since no destination would be on the map or have a time zone.

A trip with the same name and dates as one of yours is refused, so a repeated call does not create it twice.

### What the booking tools ask

`add_flight`, `add_train`, `add_car_rental` and `add_lodging` save what the web app's forms save, so that a booking is
on the map and its times have a time zone. The `update_` tools make the same checks on what they change. They ask, and
save nothing until you answer, when:

- a day or time is missing or outside the trip's dates. You can write a time as `6:30 pm`, `6pm`, `18:30` or `1830`. If
  you do not know a time, leave it empty: nothing is added, since a made-up time would look real, and the assistant
  offers to put what is known in the trip's notes. `add_activity` asks for its time in the same way
- the trip already has a flight or train between the same places, a car rental or a stay that begins on the same day.
  You can change that one or add another
- a **flight** goes from or to a city with several airports: those named after it and those within 80 km. It also asks
  when a flight would land before it leaves, counting the time zones, take longer than a day, or be too short for the
  distance
- a **flight number** is listed for other airports. When an administrator turned on flight lookups under **Site Settings
  → Flights**, Surmai looks the number up as the web form does, which can also fill in the airports. The provider only
  gets the flight number
- a **train** goes to a city with namesakes. It looks among the trip's destinations first, and then in the list of
  places. With the [places explorer](explorer.md) on, it also finds the exact position of a station you name
- a **car rental** has no company or place where you pick it up. If you do not say where you return it, that is the same
  place
- a **car rental or stay** can be at several destinations of the trip
- a **stay** has a name that several places on the map have. With the places explorer on, `add_lodging` finds the
  address and exact position by name, also when you add the city to it, and the answer says which place it took it to
  be. When it finds none, or too many to list, the map shows the stay in the middle of the city, and the answer says so

`add_flight` needs the list of airports, which an administrator loads under **Site Settings → Datasets**.

### How the questions reach you

An assistant that supports MCP elicitation and the protocol version 2026-07-28 shows the questions as a form. It
says which booking it is for, and is filled in with what is known. As the assistant does not see the form, the answer it
gets lists what you entered (`filledInByUser`). Any other assistant is told what to ask you in the conversation, and
calls the tool again with your
answers. There, nothing but the assistant itself makes sure that you were asked.

### What `check_trip` looks for

- nights without lodging, leaving out nights spent travelling
- a trip without any transportation, and flights without a confirmation code
- stays on the same night, and journeys and activities at the same time, unless they are for different travellers. A
  journey is only compared when the time zones of both its ends are known, and anything that lasts a day or longer, such
  as a city pass, is left out
- bookings that start outside the trip's dates
- to-dos that are overdue or due within two weeks

It leaves out what is already over. It does not look at passports, because assistants only get travellers' names, nor at
visas or opening hours, and says so in every answer.

### Times and time zones

Surmai stores the time of a journey, a stay or an activity, and the day of an expense, as the local time at the place,
and shows it the same wherever you open it. The tools do the same: a flight that leaves New York at 08:00 and lands in
Paris at 21:00 shows those two times, with no UTC offset. A transportation also names the time zones of its two ends
when Surmai knows them (`originTimezone`, `destinationTimezone`).

A cruise also gives its ship and cabin in `details`, and its ports of call in `portCalls`, each with its arrival and
all-aboard times. Those are ship time, the time on board, and have no time zone. `get_itinerary` gives each day the ship
spends in a port, and `search_trips` finds a cruise by its ship or any of its ports, accents aside.

A trip's start and end dates are the one exception: they are given in the time zone set under **Preferences** in your
profile, named in the `timezone` field, or in UTC when you have not set one. The **AI Assistants** tab explains this and
warns when it is UTC.

### Expenses and exchange rates

Expense totals come from the same code as the web app's expenses page and Travel Board (`backend/expenses`), so the
numbers match. Amounts are converted with the stored exchange rates into the trip budget's currency, else your own,
else US dollars. When a currency has no exchange rate, those expenses are left out of the converted totals, `complete`
is `false` and `missingRates` names the currency, rather than guessing a rate.

Traveller profiles are shared by name only; document numbers and other profile fields are never returned.

## How it works

- The endpoint is served by the official Go SDK, `github.com/modelcontextprotocol/go-sdk`, in its stateless mode. Each
  request is authenticated on its own and no session is kept, so it works behind any reverse proxy and across restarts.
  Only `POST` is served; `GET` and `DELETE` answer `405`.
- Tokens are stored in the `mcp_tokens` collection as a SHA-256 hash. Users can list and delete their own tokens through
  the collection API; they are created by `POST /api/surmai/mcp-tokens`, which generates the secret.
- A token is refused when it is unknown, revoked, expired, older than the site's lifetime limit, or when its user could
  not sign in, for example because the site requires a verified email.
- Every tool reads through the same collection API rules as the app, evaluated as the token's user. Write tools also
  check that the user may edit the trip, and that an entry or booking they are given is on that trip. A trip the user
  cannot see is reported as not found.
- Each token stores a hash of the user's PocketBase `tokenKey` from when it was made. PocketBase changes that key on a
  password or email change, so the token stops working, and a hook deletes the user's tokens.
- A token is `read` or `read_write`, chosen when it is created and never changed. The write tools are offered only
  when the admin allows them and the token is `read_write`; tokens made before scopes existed are `read`.
- Every tool call is logged at info level with the tool, the user and the token's id, never the token itself, so an
  admin can see which assistant did what.
- `add_trip_note` appends in a single database statement, so it never overwrites notes or other trip fields changed
  at the same time.
- The `update_` tools read the booking again as they save it and write only what is different, so a change somebody else
  made to another detail in the meantime is kept. They are marked as destructive for clients that ask before such calls,
  since they replace what was there.
- `add_list_items`, `add_activity` and the booking tools save everything or nothing, and do not add the same thing
  twice, so an assistant can repeat a call whose answer was lost.
- `create_trip` and the booking tools ask by returning an input request, and the client calls again with the answers (a
  multi round-trip request, new in protocol version 2026-07-28), as the server keeps no session to ask over. Every form
  holds all that can be asked, so nothing is remembered between the calls, and the answers are checked like any other
  argument.
- Superuser accounts cannot create tokens.
- PocketBase answers `401` to any `Authorization` header that is not one of its own sign-in tokens. The MCP routes skip
  that check (`pbRejectUnknownToken`) and verify MCP tokens themselves; the web app never calls the MCP endpoint, so a
  refused MCP token cannot sign anyone out of the app.

If you run Surmai behind a reverse proxy, make sure it passes the `Authorization` header through, as most do by
default.
