# Notifications

Surmai tells people about things that happen while they are not looking:

| What                                                                          | Who hears about it                               |
| ----------------------------------------------------------------------------- | ------------------------------------------------ |
| An invitation to a trip                                                       | The person invited, when they have an account    |
| An invitation accepted or declined                                            | Whoever sent it                                  |
| Bookings imported from an email, not matched to a trip, or not saved          | Whoever sent the email                           |
| An email that has not been readable for an hour, or that has no booking in it | Whoever sent it, when the mailbox is for bookings |
| An announcement                                                               | Everyone                                         |

They are all under the bell. When the administrator allows it, people can also get them on their phones and computers
with Surmai closed.

A mailbox counts as being for bookings when a filter address is set in the import settings, or when no Surmai user has
the mailbox's own address. In someone's personal inbox, most emails are not bookings, and nobody is told about those.

## On phones and computers

This is **off** by default.

1. Sign in as the administrator, open **Site Settings → Integrations** and turn on **Notifications on phones and
   computers**.
2. Each user then opens **Profile → Notifications** on each device they want them on, turns on **Notifications on this
   device**, and picks what they are about. **Send a test** shows whether they arrive.

It needs:

- **HTTPS.** Browsers do not allow notifications without it. Set the **Application URL** in the mail settings to the
  site's https address as well: push services are given it as the contact for your server.
- On an **iPhone or iPad**, iOS 16.4 or later and Surmai added to the Home Screen. A Safari tab cannot get them.
- A server that can reach the internet. It does not have to be reachable from it.

### What leaves your server

A notification goes through the push service of the browser's maker: Google for Chrome and most Android browsers, Apple,
Mozilla or Microsoft. It is encrypted for the one device it is for, so the service cannot read it. It does see that your
server sent something to a device, and when.

Notifications show on a locked screen, so they have names of people and trips in them, but no confirmation codes and no
subjects of emails. Those are only in the app.

Signing out of a device, or changing your password or email, stops notifications on it.

### For administrators

- The keys that sign the messages are made the first time they are needed and kept in the `push_identity` record of the
  `surmai_settings` collection. A backup of the database has them. Without them, everyone has to turn notifications on
  again; the app does that by itself the next time each person opens it.
- The server only sends to the push services above, because the address comes from the browser. To allow another one,
  such as a UnifiedPush server, add its origin to `extraServices` in the `push_notifications` record of
  `surmai_settings`: `{"enabled": true, "extraServices": ["https://push.example.com"]}`.
- A message the push service cannot take is tried twice more within about a minute. The notification is under the bell
  either way.
