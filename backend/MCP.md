# Connecting an AI assistant (MCP server)

Surmai can serve a [Model Context Protocol](https://modelcontextprotocol.io) (MCP) endpoint, so that an AI assistant
such as Claude, VS Code or any other MCP client can read your trips. The assistant works as you: it sees the trips you
own, the trips shared with you as a collaborator, and the trips you are a traveller on, and nothing else.

The endpoint is part of the Surmai server you already run. Nothing is sent anywhere until a user connects an
assistant, and then only to the assistant that user chose. That assistant will usually send what it reads to an AI
service, so connect only assistants you trust with your travel plans.

## Turn it on

The MCP server is **off** by default.

1. Sign in as the administrator and open **Site Settings → Assistant**.
2. Under **MCP Server**, turn on **Allow AI assistants to connect**.
3. Optionally turn on **Allow assistants to make changes**. This adds tools that add expenses and notes to trips. Without
   it, assistants can only read.

Turning the server off stops every token from working straight away; tokens start working again when it is turned back
on. The setting is the `mcp_server` record in the `surmai_settings` collection, so it can also be changed from the
PocketBase dashboard.

## Create a token

Each user creates their own tokens:

1. Open your profile and the **AI Assistants** tab.
2. Give the token a name, such as "Claude on my laptop", pick when it expires, and choose **Create token**.
3. Copy the token. It is shown once; Surmai only keeps a hash of it.

Create one token per assistant, so you can revoke one without the others. **Revoke** on the same tab removes a token,
and assistants using it lose access immediately. The tab also shows when each token was last used.

Tokens start with `surmai_mcp_`. Keep them as secret as a password.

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

| Tool            | What it returns                                                                                                         |
| --------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `list_trips`    | Your trips with dates, destinations, whether they are upcoming, ongoing or past, and your role. Filter by `when`, `query`. |
| `get_trip`      | One trip: description, notes as plain text, budget, traveller names, transportations, lodgings, activities, expense totals. |
| `get_itinerary` | The trip day by day: departures, arrivals, check-ins, check-outs, nights, activities. Pass `date` for one day, `timezone` to change zones. |
| `list_expenses` | Expenses, totals by currency and category, the total in the budget currency when exchange rates are known, and what is left. |

With **Allow assistants to make changes** on, there are also:

| Tool            | What it does                                                                |
| --------------- | --------------------------------------------------------------------------- |
| `add_expense`   | Adds an expense to a trip you own or collaborate on.                        |
| `add_trip_note` | Appends plain text to a trip's notes, keeping what is there.                |

Times are shown in the time zone set in your profile, or UTC when none is set. Traveller profiles are shared by name
only; document numbers and other profile fields are never returned.

## How it works

- The endpoint is served by the official Go SDK, `github.com/modelcontextprotocol/go-sdk`, in its stateless mode. Each
  request is authenticated on its own and no session is kept, so it works behind any reverse proxy and across restarts.
  Only `POST` is served; `GET` and `DELETE` answer `405`.
- Tokens are stored in the `mcp_tokens` collection as a SHA-256 hash. Users can list and delete their own tokens through
  the collection API; they are created by `POST /api/surmai/mcp-tokens`, which generates the secret.
- A token is refused when it is unknown, revoked, expired, or when its user could not sign in, for example because
  the site requires a verified email.
- Every tool reads through the same collection API rules as the app, evaluated as the token's user. Write tools also
  check that the user may edit the trip. A trip the user cannot see is reported as not found.
- Superuser accounts cannot create tokens.

If you run Surmai behind a reverse proxy, make sure it passes the `Authorization` header through, as most do by
default.
