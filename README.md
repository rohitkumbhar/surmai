<!-- TOC -->
* [Surmai](#surmai)
* [Features](#features)
* [Rationale](#rationale)
* [Mobile Apps](#mobile-apps)
* [Screenshots / Screencasts](#screenshots--screencasts)
* [Demo](#demo)
* [Installation](#installation)
* [One-Click Deploy](#one-click-deploy)
* [Credits](#credits)
  * [PocketBase](#pocketbase)
  * [Mantine](#mantine)
  * [Translations](#translations)
  * [Icon](#icon)
  * [Data](#data)
* [Possibly FAQ](#possibly-faq)
<!-- TOC -->

# Surmai

Surmai is a personal/family travel organizer.
The app is built to solve 3 particular challenges while planning a trip:

1. Allow collaborative planning between multiple people.
2. Allow easy access to all the necessary artifacts during the course of the trip.
3. Keep the data private.

NOTE: This is a very very alpha stage project and under active development. Please report any issues using Github
Issues.

# Features

- Organize a trip in one place
- Allow collaboration between multiple users
- Offline access
- Privacy
- Mobile friendly

# Rationale

As avid travellers, we (me & SO) split up the planning tasks e.g. booking plane tickets and
making dinner reservations etc, with the receipts / confirmation emails being in our own
respective inboxes. These emails were tagged but were not necessarily organized chronologically.
It was also a huge pain to find the right email at the right time, especially
given some low bandwidth connections.

I've been a Backend software engineer for the last ~20 years. My last professional interaction with Javascript was
pre jQuery days when Internet Explorer 5 demanded we test the `navigator` every time something was to be written. I have
been exposed to the "new" Javascript at my current job as a necessity and decided to use this project as a learning
opportunity.

# Mobile Apps

Surmai is built as
a [Progressive Web App](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/What_is_a_progressive_web_app).
It's possible
to install it as a regular app on mobile
phones. [Installation Instructions](https://support.google.com/chrome/answer/9658361?hl=en&co=GENIE.Platform%3DAndroid&oco=1)

Installing the app, saving trip documents for offline use and opening Surmai without a connection all need Surmai to be
served over HTTPS (or opened at `localhost`). Browsers allow none of them for a site on plain HTTP, such as
`http://192.168.1.10:9090`, which can only keep trip details for a tab that is already open.

# Screenshots / Screencasts

Can be seen at http://surmai.app/documentation/screenshots

# Demo

A demo is available at https://demo.surmai.app/

Demo Account:

Email: `demo@surmai.app`

Password: `vi#c8Euuf16idhbG`

Feel free to create an account and explore.

NOTE: The demo site is cleaned up every hour.

# Installation

Installation guide with Docker and a potential backup solution can be found in the documentation
http://surmai.app/documentation/installation

# One-Click Deploy

[![Deploy on RepoCloud](https://d16t0pc4846x52.cloudfront.net/deploylobe.svg)](https://repocloud.io/details/Surmai/)

[![Self-host on Simafri](https://www.simafri.com/assets/img/self-host-on-simafri.svg)](https://www.simafri.com/en/guides/self-host-surmai/)

A step-by-step guide rather than a one-click deploy: the Docker image on a managed VPS behind Caddy, with the administrator set in `.env` before the first start, public sign-up closed in the settings and at the proxy while invitations keep working, and backups of `pb_data`.

# Credits

## PocketBase

Surmai uses [PocketBase](https://pocketbase.io/) as it's backend platform. The API is great and the documentation is
first-class. The PocketBase Admin UI also allows for configuration that is not available from within Surmai (yet).

## Mantine

Surmai is a React based SPA built using the absolutely phenomenal library [Mantine](https://mantine.dev/). Vite for
building and prettier for formatting.

## Translations

Surmai uses [react-i18next](https://react.i18next.com/) for localization and [Weblate](https://weblate.org/) for
translation. Translations are available in multiple languages and can be easily contributed to through Hosted Weblate.

Contribute translations here: https://hosted.weblate.org/projects/surmai/frontend/


## Icon

[Fish SVG Vector](https://www.svgrepo.com/svg/280960/fish)

## Data

### Airports

From [OurAirports](https://ourairports.com/data/)

### Cities

From [countries-states-cities-database](https://github.com/dr5hn/countries-states-cities-database)

### Airlines

From [dotmarn/Airlines](https://github.com/dotmarn/Airlines)

### Currency Conversion

From ExchangeRate-APIs [open acces endpoint](https://www.exchangerate-api.com/docs/free)


# Possibly FAQ

### Why so ugly tho?

~20 years as a backend dev, I have a tendency to lean towards function over form.

### Why not use ${other_thing}?

I wanted to learn React/Typescript, that's about it. So many side projects have languished because I gave up when it
came to building the UI. I wanted this one to be different.
