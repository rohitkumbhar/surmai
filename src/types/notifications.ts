export type Notification = {
  id: string;
  created: string;
  updated: string;
  userId: string;
  subject: string;
  text: string;
  message: string;
  expiry: string;
  sender: string;
  read: boolean;
  /** What it is about, as in backend/notices; empty for one from before there were kinds */
  kind?: string;
  /** The values for its text, and the subject of the email it is about */
  data?: Record<string, unknown> | null;
  /** The page of the app it is about */
  link?: string;
};

export type Announcement = {
  id: string;
  created: string;
  updated: string;
  subject: string;
  text: string;
  message: string;
  expiry: string;
  sender: string;
};
