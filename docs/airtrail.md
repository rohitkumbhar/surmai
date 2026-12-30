# Flights from and to AirTrail

Surmai can fill in a flight from your log in [AirTrail](https://github.com/johanohly/AirTrail), a self-hosted log of the
flights you have taken, and add a flight to that log once you have flown it.
Each person connects their own AirTrail account, with an API key of their own.

This is **off** by default, and until it is turned on nothing about AirTrail shows.

**Nothing is synced automatically.** Surmai only reads your flights while you fill in a flight, and only adds a flight
to AirTrail when you press **Add to AirTrail** on it. A flight that was rebooked or cancelled never ends up in your log.

## Turning it on

You need AirTrail **3.13 or newer**. In AirTrail from version **3.16** onward, the link opens
the flight directly; older versions open the map instead.

1. Sign in as the administrator, and open **Site Settings → Flights**.
2. Under **Address of AirTrail**, enter the address people open it at, such as `https://flights.example.com`.
3. If Surmai reaches AirTrail somewhere else, enter that under **Address for Surmai**, such as `http://airtrail:3000`
   when both run in the same Docker network.
4. **Check the connection** shows which version answers. Then **Save**.

People see the change the next time they open Surmai. Leave the address empty to turn it off again.

## Connecting your account

1. In AirTrail, open **Settings → Security** and create an API key with `flight.read.own`, `flight.create.own`,
   `reference_data.read` and `profile.read`.
2. In Surmai, open your profile, choose **AirTrail**, paste the key and **Connect**. Surmai shows the name of the
   account it connected to.

**Disconnect** removes the key from Surmai. Flights already added stay in AirTrail. When you connect the same account
again, Surmai still knows which of your flights are in it.

## Filling in a flight

When you add a flight to a trip, the form shows an **AirTrail** box with your flights in AirTrail on the day of the
flight, or the first day of the trip. Pick another day to see other flights. Picking one fills in the flight number,
the airports, the airline, the scheduled times at both airports and your seat. A flight that left late is filled in
with the times it was booked for, when AirTrail has them.

Once the flight is saved, it is linked to that flight in AirTrail, as long as it is still the same flight: if the flight
number or the day was changed after picking it, it is not linked. A flight already on the trip
is marked **Already on this trip**.

## Adding a flight you took

Once a flight has landed (that is, by the landing airport's local time), its card on the trip
shows **Add to AirTrail**. When a flight data provider shows the flight's live status on the card, the button waits
until that says it has landed, and does not show for a cancelled flight.
Pressing it adds the flight to your log, with you as its passenger, and your seat number, when the flight has one, such as
`17F`. The card then shows **In AirTrail**, with a link to the flight there.

A flight is added once for each person. Everyone on the trip, including travellers with
read-only access, can add the flight to their own Airtrail log. Surmai sends the planned times of the flight.

## Unlinking a flight

After picking the wrong flight, or when a flight was rebooked, press **Unlink** next to **In AirTrail** on its card.
The flight stays in AirTrail; Surmai only forgets which one it is. You can then pick another one in the flight's form,
or add the flight again.

## Who sees what

- **Each person sees only their own AirTrail**: their flights in the form, and whether a flight is in their log. Others
  on the trip do not see your account, your key or your flights.
- The keys are in Surmai's database, and so in its backups. Whoever can read those can use the keys. They are never sent
  back to the browser, and do not appear in logs or error messages.
- Surmai asks AirTrail for your flights on one day at a time, and for airports and airlines by their code. It sends a
  flight only when you press the button.
- Exports of a trip, calendars, the printed itinerary and AI assistants get nothing from AirTrail.

## What Surmai does not see

- **A flight deleted in AirTrail** still shows **In AirTrail** in Surmai, and its link opens nothing. Surmai does not
  notice. **Unlink** it to add it again.
- **A flight changed in AirTrail**, or in Surmai after it was added, is not changed on the other side.
- **Delays**: when a flight data provider is set up, Surmai shows delays, but still sends the planned times to AirTrail.

## When something does not work

| Message                                         | What to do                                                                       |
| ----------------------------------------------- | -------------------------------------------------------------------------------- |
| AirTrail is not set up on this server           | An administrator has to enter its address under **Site Settings → Flights**      |
| Connect your AirTrail account in your profile   | Connect it under **AirTrail** in your profile                                    |
| AirTrail does not accept the API key            | The key was deleted or has expired. Make a new one and connect again             |
| The API key may not do this                     | Make a new key with all four permissions listed above                            |
| AirTrail does not answer                        | Try **Check the connection** in the settings. The server's log has the reason    |
| AirTrail does not know one of the airports      | Add the airport in AirTrail, or check its code on the flight in Surmai           |
| AirTrail did not take the flight                | Check the times of the flight in Surmai                                          |
| The flight is saved, but not linked to AirTrail | Open the flight, and pick it again under **AirTrail**                            |
| Surmai did not hear back from AirTrail          | Look in AirTrail first: the flight may be there. If it is not, try again         |
| No flights of yours in AirTrail on this day     | Pick another day. AirTrail flights saved with only a month or a year do not show |
