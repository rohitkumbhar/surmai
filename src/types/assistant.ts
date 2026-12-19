// What the email import assistant would do with one email, as returned by
// POST /api/surmai/assistant/test. Nothing in it has been saved.

export type TimestampFlag = '' | 'offset' | 'unparseable' | 'missing' | 'date_only';

export type TimestampTrace = {
  field: string;
  storedAs: string;
  modelValue: string;
  parsed: string;
  stored: string;
  shownAs: string;
  offset: string;
  flag: TimestampFlag;
  message: string;
};

export type TripCandidate = {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  covers: boolean;
  why: string;
};

export type TripMatch = {
  found: boolean;
  tripId?: string;
  tripName?: string;
  start: string;
  end: string;
  reason: string;
  candidates: TripCandidate[];
};

export type PlannedRecord = {
  collection: string;
  role: 'attachment' | 'expense' | 'booking';
  fields: Record<string, unknown>;
};

export type BookingPlan = {
  kind: 'flight' | 'lodging' | 'activity' | 'car_rental' | 'parking' | 'transportation';
  timestamps: TimestampTrace[];
  trip: TripMatch;
  wouldSave: boolean;
  records: PlannedRecord[];
};

export type AssistantDryRun = {
  dryRun: boolean;
  model: string;
  email: {
    format: 'eml' | 'html' | 'text';
    from: string;
    recipients: string[];
    subject: string;
    date: string;
    messageId: string;
    hasText: boolean;
    hasHtml: boolean;
    attachments: { name: string; type: string; size: number }[];
  };
  user: {
    email: string;
    source: 'from_header' | 'chosen' | 'none';
    found: boolean;
    id?: string;
    name?: string;
  };
  classification: {
    category: string;
    isBooking: boolean;
    imported: boolean;
  };
  modelInput: string;
  rawResponse: string;
  parseError?: string;
  extracted: Record<string, unknown> | null;
  bookings: BookingPlan[];
  notes: string[];
  instructions: string;
};
