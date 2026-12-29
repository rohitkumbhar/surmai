import { pb, pbAdmin } from '@src/lib/api/pocketbase/pocketbase.ts';

import type { AirTrailState, AirTrailStatus, AirTrailSuggestion } from '@src/types/airtrail.ts';

const sendJson = (method: string, body: object) => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

export type AirTrailServerCheck = { reachable: boolean; version?: string; error?: string };

/** Whether AirTrail is on, and whether the user connected their account. */
export const getAirTrailStatus = () => pb.send<AirTrailStatus>('/api/surmai/airtrail', { method: 'GET' });

/** Checks a key with AirTrail and keeps it for the user. */
export const connectAirTrail = (apiKey: string) =>
  pb.send<AirTrailStatus>('/api/surmai/airtrail/account', sendJson('POST', { apiKey }));

/** Forgets the user's key. Flights already added stay in AirTrail. */
export const disconnectAirTrail = () => pb.send<AirTrailStatus>('/api/surmai/airtrail/account', { method: 'DELETE' });

/** The user's AirTrail flights on a day, as YYYY-MM-DD. */
export const listAirTrailFlights = (tripId: string, day: string) =>
  pb.send<{ state: AirTrailState; flights: AirTrailSuggestion[] }>(
    `/api/surmai/trip/${tripId}/airtrail/flights?date=${encodeURIComponent(day)}`,
    { method: 'GET' }
  );

/** Adds a flight of the trip to the user's AirTrail. Nothing is added otherwise. */
export const addFlightToAirTrail = (tripId: string, transportationId: string) =>
  pb.send<{ state: AirTrailState; airtrailId?: number }>(
    `/api/surmai/trip/${tripId}/airtrail/flights`,
    sendJson('POST', { transportationId })
  );

/** The flights of the trip the user linked to their AirTrail, by id, with the AirTrail ids. */
export const listAirTrailLinks = (tripId: string) =>
  pb.send<{ links: Record<string, number> }>(`/api/surmai/trip/${tripId}/airtrail/links`, { method: 'GET' });

/** Links a flight of the trip to one the user has in AirTrail, after it was filled in from there. */
export const linkAirTrailFlight = (tripId: string, transportationId: string, airtrailId: number) =>
  pb.send<{ state: AirTrailState; airtrailId?: number }>(
    `/api/surmai/trip/${tripId}/airtrail/links`,
    sendJson('POST', { transportationId, airtrailId })
  );

/** Forgets which flight in AirTrail a flight of the trip is. It stays in AirTrail. */
export const unlinkAirTrailFlight = (tripId: string, transportationId: string) =>
  pb.send<{ state: AirTrailState }>(`/api/surmai/trip/${tripId}/airtrail/links/${transportationId}`, {
    method: 'DELETE',
  });

/** Asks a server for its version, for an administrator. */
export const checkAirTrailServer = (server: { url: string; internalUrl: string }) =>
  pbAdmin.send<AirTrailServerCheck>('/api/surmai/settings/airtrail/check', sendJson('POST', server));
