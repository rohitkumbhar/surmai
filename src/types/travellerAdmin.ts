import type { TravellerAdditionalField, TravellerPassport } from '@src/types/trips.ts';

/** A user account, as an administrator recognises it. */
export type AdminPerson = { id: string; name: string; email: string };

export type NamedItem = { id: string; name: string };

/** A traveler profile as administrators see it, whoever owns it. */
export type AdminTraveller = {
  id: string;
  legalName: string;
  email: string;
  owner: AdminPerson | null;
  managers: AdminPerson[];
  passports: TravellerPassport[];
  additionalFields: TravellerAdditionalField[];
  documents: number;
  /** The account with the profile's email, who sees the trips it is on */
  account: AdminPerson | null;
  trips: number;
  created: string;
};

/** What a merge or a deletion changes for one user. */
export type AccessChange = {
  user: AdminPerson;
  seesProfiles: NamedItem[];
  becomesOwner: boolean;
  becomesManager: boolean;
  losesProfile: boolean;
  gainsTrips: NamedItem[];
  losesTrips: NamedItem[];
};

export type TravellerMergePlan = {
  /** Sent back to merge: the server refuses when the plan has changed since */
  version: string;
  keep: AdminTraveller;
  remove: AdminTraveller[];
  result: AdminTraveller;
  missingDocuments: string[];
  trips: NamedItem[];
  bookings: number;
  expenses: number;
  combinedShares: number;
  access: AccessChange[];
};

export type TravellerDeletePlan = {
  version: string;
  profile: AdminTraveller;
  trips: NamedItem[];
  bookings: number;
  /** Expenses the traveler has a share in, which prevent the deletion */
  shares: (NamedItem & { trip: string })[];
  access: AccessChange[];
};
