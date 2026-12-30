import type { User } from '@src/types/auth.ts';
import type { Dayjs } from 'dayjs';
import type { RecordModel } from 'pocketbase';

export type Entity = Omit<RecordModel, 'collectionId' | 'collectionName'>;

export type Participant = {
  name: string;
  email?: string;
  userId?: string;
};

export type Place = Entity & {
  stateName?: string;
  countryName?: string;
  latitude?: string;
  longitude?: string;
  name: string;
  category?: string;
  timezone?: string;
  /** What it is called elsewhere, only in search results; `other` has older names */
  translations?: Record<string, string | string[]>;
};

/** Where exactly an entry is, kept in its metadata with the address it goes with */
export type EntryLocation = {
  /** The OpenStreetMap element, such as node/123 */
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  address: string;
};

export type Trip = Entity & {
  ownerId: string;
  name: string;
  description?: string;
  notes?: string;
  startDate: string;
  endDate: string;
  /** The first and last days, stored like other dates; see src/lib/localTime.ts. */
  startDay?: string;
  endDay?: string;
  daysSource?: string;
  coverImage?: string;
  participants?: Participant[];
  destinations?: Place[];
  collaborators?: User[];
  budget?: Cost;
  travellers?: string[];
  canUpdate?: boolean;
};

export type NewTrip = Omit<Trip, 'id'>;

export type CreateTripForm = {
  name: string;
  description?: string;
  dateRange: [string | null, string | null];
  coverImage?: string;
  participants?: string[];
  destinations?: Place[];
  budgetAmount?: number;
  budgetCurrency?: string;
  travellers?: string[];
};

export type Cost = {
  value: number;
  currency: string;
};

export type Attachment = {
  id: string;
  name: string;
  file: string;
};

export type ExpenseSplit = {
  travellerId: string;
  amount: number;
};

export type Expense = Entity & {
  name: string;
  trip: string;
  cost?: Cost;
  occurredOn?: string;
  notes?: string;
  category?: string;
  attachmentReferences?: string[];
  splits?: ExpenseSplit[];
  /** The traveler who paid, which says nothing of who shares the cost */
  paidBy?: string;
};

export type ListKind = 'todo' | 'packing' | 'idea';

/** An entry of a trip's to-do, packing or idea list. */
export type TripListItem = Entity & {
  trip: string;
  kind: ListKind;
  name: string;
  done?: boolean;
  /** How many to pack; 0 when it was left out */
  quantity?: number;
  /** The traveler who does it or packs it; empty for everyone */
  traveller?: string;
  /** The day a to-do is due, stored like other days; see src/lib/localTime.ts */
  due?: string;
  link?: string;
  notes?: string;
  /** The activity an idea became */
  activity?: string;
  /** What the entries are ordered by */
  position?: number;
};

/** What someone wrote about a day of a trip. */
export type JournalNote = Entity & {
  trip: string;
  /** The account it belongs to. Empty when it came with an imported trip, or that account was deleted */
  author?: string;
  /** Set by the server, since users cannot read each other's accounts */
  authorName?: string;
  /** Stored like other days; see src/lib/localTime.ts */
  day: string;
  text: string;
};

export type ConvertedExpense = Expense & {
  convertedCost?: Cost;
};

export type CreateExpense = Omit<Expense, 'id'>;

export type ExpenseFormSchema = {
  name: string;
  amount: number | '';
  currency: string;
  occurredOn: string | null;
  notes: string;
  category: string | null;
  splitEnabled: boolean;
  splits: ExpenseSplit[];
  paidBy: string | null;
};

export type Transportation = Entity & {
  type: string;
  origin: string;
  destination: string;
  cost: Cost;
  departureTime: string;
  arrivalTime: string;
  /** The IANA zones of the two ends, worked out by the server; see src/lib/bookingZones.ts */
  departureTimezone?: string;
  arrivalTimezone?: string;
  trip: string;
  metadata: { [key: string]: any };
  attachments?: string[];
  attachmentReferences?: string[];
  expenseId?: string;
  travellers?: string[];
  /** The traveler whose name the booking is in */
  bookedBy?: string;
};

export type CreateTransportation = {
  type: string;
  origin: string;
  destination: string;
  cost?: Cost;
  departureTime: string;
  arrivalTime: string;
  trip: string;
  metadata?: { [key: string]: any };
  attachments?: string[];
  attachmentReferences?: string[];
  expenseId?: string;
  link?: string;
};

export type CarRentalFormSchema = {
  rentalCompany?: string;
  pickupLocation?: string;
  dropOffLocation?: string;
  pickupTime?: string;
  dropOffTime?: string;
  confirmationCode?: string;
  cost?: number;
  currencyCode?: string;
  link?: string;
  place?: Place;
  travellers?: string[];
  bookedBy?: string | null;
  paidBy?: string | null;
  notes?: string;
};

export type TransportationFormSchema = {
  provider?: string;
  origin?: string;
  destination?: string;
  departureTime?: string;
  arrivalTime?: string;
  reservation?: string;
  cost?: number;
  currencyCode?: string;
  originAddress?: string;
  destinationAddress?: string;
  /** The stations that were picked for the addresses */
  originLocation?: EntryLocation;
  destinationLocation?: EntryLocation;
  flightNumber?: string;
  assignedSeats?: string;
  link?: string;
  travellers?: string[];
  bookedBy?: string | null;
  paidBy?: string | null;
  notes?: string;
};

export type FlightFormSchema = Omit<TransportationFormSchema, 'origin' | 'destination'> & {
  flightNumber?: string;
  seats?: string;
  origin?: Airport;
  destination: Airport;
};

export type BikeFormSchema = TransportationFormSchema & {
  elevationGain?: string;
  distance?: string;
};

export type ParkingFormSchema = {
  provider?: string;
  address?: string;
  startDate?: string;
  endDate?: string;
  confirmationCode?: string;
  cost?: number;
  currencyCode?: string;
  spotNumber?: string;
  link?: string;
  place?: Place;
  travellers?: string[];
  bookedBy?: string | null;
  paidBy?: string | null;
  notes?: string;
};

/** A stop of a cruise. Its times are ship time, with no time zone, stored like other booking times; see docs/time-zones.md. */
export type PortCall = {
  place: Place;
  arrival: string;
  /** When everyone has to be back on the ship */
  allAboard?: string;
  /** Anchored off the port, with small boats to the shore */
  tender?: boolean;
};

/** The details of a cruise, kept in the metadata of its booking. */
export type CruiseDetails = {
  ship?: string;
  cabin?: string;
  portCalls: PortCall[];
};

export type PortCallFormSchema = {
  key: string;
  place?: Place;
  arrival?: string | null;
  allAboard?: string | null;
  tender: boolean;
};

export type CruiseFormSchema = Omit<TransportationFormSchema, 'origin' | 'destination'> & {
  origin?: Place | string;
  destination?: Place | string;
  ship: string;
  cabin: string;
  portCalls: PortCallFormSchema[];
};

export type CroppedImage = {
  height: number;
  width: number;
  x: number;
  y: number;
};

export type Collaborator = {
  id?: string;
  trip: string;
  user: string | User;
};

export type Lodging = {
  id: string;
  type: string;
  name: string;
  address?: string;
  cost?: Cost;
  startDate: string;
  endDate: string;
  timezone?: string;
  trip: string;
  confirmationCode?: string;
  metadata?: { [key: string]: any };
  attachments?: string[];
  attachmentReferences?: string[];
  expenseId?: string;
  link?: string;
  travellers?: string[];
  /** The traveler whose name the booking is in */
  bookedBy?: string;
};

export type CreateLodging = Omit<Lodging, 'id'>;

export type LodgingFormSchema = {
  type?: string;
  name?: string;
  address?: string;
  cost?: number;
  currencyCode?: string;
  startDate?: string;
  endDate?: string;
  confirmationCode?: string;
  place?: Place;
  location?: EntryLocation;
  link?: string;
  travellers?: string[];
  bookedBy?: string | null;
  paidBy?: string | null;
  notes?: string;
};

export const enum LodgingType {
  HOTEL = 'hotel',
  HOME = 'home',
  RENTAL = 'vacation_rental',
  CAMP_SITE = 'camp_site',
}

export interface Activity extends RecordModel {
  id: string;
  name: string;
  description: string;
  address?: string;
  startDate: string;
  endDate?: string;
  timezone?: string;
  cost?: Cost;
  trip: string;
  attachments?: string[];
  attachmentReferences?: string[];
  expenseId?: string;
  travellers?: string[];
  /** The traveler whose name the booking is in */
  bookedBy?: string;
  metadata?: { [key: string]: any };
}

export type CreateActivity = Omit<Activity, 'id'>;

export type ActivityFormSchema = {
  name?: string;
  description?: string;
  address?: string;
  cost?: number;
  currencyCode?: string;
  startDate?: string;
  endDate?: string;
  place?: Place;
  location?: EntryLocation;
  link?: string;
  travellers?: string[];
  bookedBy?: string | null;
  paidBy?: string | null;
};

export interface Airport extends Omit<RecordModel, 'collectionName,collectionId'> {
  iataCode?: string;
  name: string;
}

export interface Airline extends Omit<RecordModel, 'collectionName,collectionId'> {
  code?: string;
  logo?: string;
  name: string;
}

export type ItineraryLine = (Transportation | Lodging | Activity) & {
  itineraryType?: string;
  day: Dayjs;
};

export type TravellerAdditionalField = {
  key: string;
  label: string;
  value: string;
};

/** The expenses a traveler has a share in, as far as the user can see them. */
export type TravellerShares = {
  expenses: { id: string; name: string; trip: string }[];
  /** How many more there are, on trips the user cannot see */
  hidden: number;
};

export type TravellerProfileManager = {
  id: string;
  email: string;
  name?: string;
};

/** One passport a traveler holds. Dates are YYYY-MM-DD; countries are ISO 3166-1 alpha-2 codes. */
export type TravellerPassport = {
  id: string;
  number: string;
  issuingCountry?: string;
  nationality?: string;
  issueDate?: string;
  expiryDate?: string;
};

export type TravellerProfile = Entity & {
  email: string;
  legalName: string;
  /** null when none were ever saved */
  passports?: TravellerPassport[] | null;
  ownerId?: string;
  managers?: TravellerProfileManager[];
  attachments?: string[];
  additionalFields?: TravellerAdditionalField[];
};

export type NewTravellerProfile = Omit<TravellerProfile, 'id'>;
