import type { Airline, Airport } from '@src/types/trips.ts';

/** What a call to AirTrail came to. */
export type AirTrailState =
  | 'ok'
  | 'off'
  | 'not_connected'
  | 'key'
  | 'scope'
  | 'unreachable'
  | 'rejected'
  | 'no_airport'
  | 'already';

/** The AirTrail server set by the administrator. */
export type AirTrailSettings = {
  url: string;
  internalUrl: string;
};

/** Whether AirTrail is on, and whether the user connected their account. The key is never sent back. */
export type AirTrailStatus = {
  enabled: boolean;
  connected: boolean;
  /** The address people open AirTrail at */
  server?: string;
  /** The name of the account in AirTrail */
  name?: string;
  state?: AirTrailState;
};

/** A flight from the user's AirTrail, as the flight form takes it. */
export type AirTrailSuggestion = {
  airtrailId: number;
  flightNumber?: string;
  /** Local times at the airports, as 2027-04-10 08:15:00 */
  departureTime?: string;
  arrivalTime?: string;
  /** The airports and airline as Surmai has them, when it does */
  origin?: Airport;
  destination?: Airport;
  provider?: Airline;
  originCode?: string;
  destinationCode?: string;
  airlineName?: string;
  seat?: string;
  /** The flight of this trip it is already on, if any */
  linked?: string;
};
