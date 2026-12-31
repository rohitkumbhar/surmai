<div align="center">

<img src="public/icons/logo.svg" alt="" width="96">

# Surmai

**A private, self-hosted travel organizer for you, your family and friends.**

[Website](https://surmai.app/) · [Try the demo](#demo) · [Install](#installation) · [Documentation](https://surmai.app/documentation/)

<img src="screenshots/desktop_home.png" alt="The Surmai home page: the next trip with what is booked and what is still missing, a twelve month overview, and lists of upcoming and past trips" width="900">

</div>

Surmai keeps everything about a trip in one place: flights, places to stay, plans, documents, expenses and notes. It is
built around three goals:

1. **Plan together.** Share a trip and let everyone add their part.
2. **Have it all at hand.** Find the right booking at the right time, even without a connection.
3. **Keep it private.** Your travel data stays on a server you control.

> [!NOTE]
> Surmai is still in alpha and under active development. Keep backups, and please
> [report any issues](https://github.com/rohitkumbhar/surmai/issues) you run into.

## Features

- **Trip planning:** transportation, lodging and activities, with a day-by-day itinerary, a map, to-do and packing lists, and notes
- **Collaboration:** plan a trip with other people, and keep a profile for each traveler
- **Offline access:** trips are saved on your device. Changes you make without a connection sync when you are back online
- **Documents:** keep tickets and confirmations with the trip they belong to
- **Expenses:** set a budget, split costs and track spending in several currencies
- **Calendar and PDF:** export a trip to your calendar, or as a printable itinerary
- **Travel Board:** look back at where you have been
- **Languages:** use Surmai in several languages, translated by the community

Six more features are optional, and off until an administrator sets them up:

- **[Destination explorer](docs/explorer.md):** find sights, parks and restaurants around a destination on a map, and add
  them to the trip
- **[Booking import](https://surmai.app/documentation/configuration/importing-booking-from-email):** forward a
  confirmation email, and an AI model picked by the administrator turns it into a booking
- **[Notifications](docs/notifications.md) on phones and computers:** hear about gate changes and delays,
  invitations, imported bookings and announcements while Surmai is closed
- **[Trip photos](docs/photos.md):** see the photos of a trip on the days they were taken, from an album on your
  [Immich](https://immich.app) server
- **[AirTrail](docs/airtrail.md):** fill in a flight from your log on your [AirTrail](https://github.com/johanohly/AirTrail)
  server, and add it there once you have flown it
- **[AI assistants](docs/MCP.md):** let an assistant such as Claude read your trips through a built-in MCP server

## Screenshots

<img src="screenshots/desktop_itinerary.png" alt="The itinerary of a trip, day by day, with flights, check-ins and activities" width="900">

<p>
  <img src="screenshots/mobile_home.png" alt="The home page on a phone" width="300">
  <img src="screenshots/mobile_itinerary.png" alt="The itinerary on a phone" width="300">
</p>

There are more [on the website](https://surmai.app/documentation/screenshots).

## Demo

Try Surmai at **https://demo.surmai.app/** with this account, or create your own:

|          |                    |
|----------|--------------------|
| Email    | `demo@surmai.app`  |
| Password | `vi#c8Euuf16idhbG` |

The demo is reset every hour, so don't keep anything there that you need.

## Installation

You need a machine with [Docker](https://docs.docker.com/get-started/get-docker/) and Docker Compose.

1. Save this as `docker-compose.yaml`, with your own email address and password:

   ```yaml
   volumes:
     surmai_data:

   services:
     surmai_server:
       container_name: surmai_server
       image: ghcr.io/rohitkumbhar/surmai:latest
       volumes:
         - surmai_data:/pb_data
       ports:
         - "9090:8080"
       restart: always
       environment:
         SURMAI_ADMIN_EMAIL: admin@example.com
         # At least 9 characters, with upper and lower case, numbers and symbols
         SURMAI_ADMIN_PASSWORD: ChangeMe123#@!
         PB_DATA_DIRECTORY: /pb_data
   ```

2. Start it:

   ```bash
   docker compose up -d
   ```

3. Open http://localhost:9090 and sign in with that email address and password.

4. On the Settings page, load the [datasets](https://surmai.app/documentation/configuration/loading-datasets) of
   airports, airlines and places. Surmai works without them, but uses them for search and time zones.

> [!IMPORTANT]
> Put Surmai behind a reverse proxy that serves **HTTPS** before you rely on it. Browsers only allow installing the app,
> saving documents for offline use and opening Surmai without a connection over HTTPS, or at `localhost`.

The [installation guide](https://surmai.app/documentation/installation) covers HTTPS and backups, and the
[configuration guide](https://surmai.app/documentation/configuration/) covers email, users and integrations.

### Other ways to run it

- **[Surmai Go](https://surmai.app/documentation/surmai-go):** the managed version, run by Surmai's author
- **RepoCloud:** a one-click deploy

  [![Deploy on RepoCloud](https://d16t0pc4846x52.cloudfront.net/deploylobe.svg)](https://repocloud.io/details/Surmai/)

- **Simafri:** a step-by-step guide to running Surmai on a managed VPS, with HTTPS, closed sign-ups and backups

  [![Self-host on Simafri](https://www.simafri.com/assets/img/self-host-on-simafri.svg)](https://www.simafri.com/en/guides/self-host-surmai/)

- **[PlayNHost](https://playnhost.com/apps/surmai/):** managed hosting, with HTTPS, closed sign-ups and nightly backups

## Mobile apps

There is nothing to download from an app store. Surmai is a
[Progressive Web App](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/What_is_a_progressive_web_app),
so you can install it on your phone straight from the browser. Your server needs HTTPS for this.

- [Install it with Chrome](https://support.google.com/chrome/answer/9658361?hl=en&co=GENIE.Platform%3DAndroid&oco=1)
- [Surmai's guide to mobile apps](https://surmai.app/documentation/usage/mobile-apps)

## Contributing

**Found a bug or have an idea?** [Open an issue](https://github.com/rohitkumbhar/surmai/issues).

**Speak another language?** [Help translate Surmai on Weblate](https://hosted.weblate.org/projects/surmai/frontend/).
No coding needed.

**Want to work on the code?** Surmai is a React and TypeScript app with a Go backend built on PocketBase.
[mise](https://mise.jdx.dev/) installs the right versions of Node, Go and pnpm.

```bash
mise install
pnpm install
```

Copy `backend/dot-env` to `backend/.env`, then start the backend and leave it running:

```bash
cd backend && go run . serve --http 127.0.0.1:9090
```

In another terminal, start the web app, which finds the backend on port 9090:

```bash
pnpm dev
```

Run the tests with `pnpm test`, `pnpm test:go` and `pnpm test:e2e`. There is more in the
[backend](backend/README.md) and [end-to-end test](tests/e2e/README.md) notes, and [code_review.md](code_review.md) lists
what a change is reviewed for.

## Why Surmai?

As avid travelers, my SO and I split up the planning: one of us books the plane tickets, the other makes the dinner
reservations. The receipts and confirmation emails ended up in our separate inboxes, tagged but in no useful order.
Finding the right email at the right time was a huge pain, especially on a slow connection.

I have also been a backend software engineer for about 20 years. My last professional brush with JavaScript was before
jQuery, when Internet Explorer 5 demanded we test the `navigator` every time something was to be written. Surmai was my
chance to learn how it is done now.

### Possibly FAQ

**Why so ugly tho?**
After ~20 years as a backend dev, I have a tendency to lean towards function over form.

**Why not use ${other_thing}?**
I wanted to learn React and TypeScript, that's about it. So many side projects have languished because I gave up when it
came to building the UI. I wanted this one to be different.

## Credits

Surmai is built with:

- [PocketBase](https://pocketbase.io/), the backend platform. The API is great and the documentation is first-class
- [Mantine](https://mantine.dev/), an absolutely phenomenal React component library
- [react-i18next](https://react.i18next.com/) and [Weblate](https://weblate.org/) for translations

It uses data from:

- [OurAirports](https://ourairports.com/data/) for airports
- [countries-states-cities-database](https://github.com/dr5hn/countries-states-cities-database) and
  [OpenStreetMap](https://www.openstreetmap.org/copyright), © its contributors, for cities and other destinations
- [OpenTravelData](https://github.com/opentraveldata/opentraveldata) for airlines and when they had their codes, changed
  and under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), together with
  [dotmarn/Airlines](https://github.com/dotmarn/Airlines)
- [ExchangeRate-API](https://www.exchangerate-api.com/docs/free) for exchange rates

The icon is this [fish from SVG Repo](https://www.svgrepo.com/svg/280960/fish).

## License

[MIT](LICENSE)
