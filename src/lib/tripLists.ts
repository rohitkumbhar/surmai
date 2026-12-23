import dayjs from 'dayjs';

import { dayString } from '@src/lib/localTime.ts';

import type { ListKind, TripListItem } from '@src/types/trips.ts';
import type { Dayjs } from 'dayjs';

export const LIST_KINDS: ListKind[] = ['todo', 'packing', 'idea'];

/** How long before it is due the home page mentions a to-do. */
export const DUE_SOON_DAYS = 14;

/** A link to open, or nothing when it is not a web address: anyone on the trip can type one. */
export const webLink = (link: string | undefined): URL | undefined => {
  try {
    const url = new URL(link || '');
    return url.protocol === 'https:' || url.protocol === 'http:' ? url : undefined;
  } catch {
    return undefined;
  }
};

const siteName = (url: URL) => url.hostname.replace(/^www\./, '');

/** "example.com: tile museum" for https://www.example.com/lisbon/tile-museum.html */
const pageName = (url: URL) => {
  let page = url.pathname.split('/').filter(Boolean).at(-1) || '';
  try {
    page = decodeURIComponent(page);
  } catch {
    // Not encoded as text: shown as it is
  }
  page = page.replace(/\.\w{2,5}$/, '').replace(/[-_+]+/g, ' ');
  return [siteName(url), page].filter(Boolean).join(': ').slice(0, 200);
};

/**
 * Reads what was typed into the box that adds an entry: "Socks x5" is five
 * socks, and an address pasted into the ideas is a link.
 */
export const readEntry = (kind: ListKind, typed: string): Pick<TripListItem, 'name' | 'quantity' | 'link'> => {
  const text = typed.trim().replace(/\s+/g, ' ');
  if (kind === 'packing') {
    const [, name, quantity] = /^(.*\S)(?:\s+x|\s*×)\s?(\d{1,3})$/i.exec(text) || [];
    if (Number(quantity) > 0) return { name, quantity: Number(quantity) };
  }
  if (kind === 'idea' && !text.includes(' ')) {
    const url = webLink(text);
    if (url) return { name: pageName(url), link: text };
  }
  return { name: text };
};

export const linkLabel = (link: string | undefined) => {
  const url = webLink(link);
  return url && siteName(url);
};

export type DueState = { day: Dayjs; overdue: boolean; soon: boolean };

/** The day an entry is due, and how close that is. A due day is over when it ends here. */
export const dueState = (item: Pick<TripListItem, 'due'>, now: Dayjs = dayjs()): DueState | undefined => {
  if (!item.due) return undefined;
  const day = dayjs(dayString(item.due));
  if (!day.isValid()) return undefined;
  const days = day.diff(now.startOf('day'), 'day');
  return { day, overdue: days < 0, soon: days <= DUE_SOON_DAYS };
};

/** The to-dos that are overdue or due soon, the most urgent first. */
export const dueTodos = (items: TripListItem[] = [], now: Dayjs = dayjs()) =>
  items
    .filter((item) => item.kind === 'todo' && !item.done)
    .flatMap((item) => {
      const due = dueState(item, now);
      return due?.soon ? [{ item, ...due }] : [];
    })
    .sort((a, b) => a.day.valueOf() - b.day.valueOf());

const sameEntry = (item: Pick<TripListItem, 'name' | 'traveller'>) =>
  `${item.name.trim().toLowerCase()}/${item.traveller || ''}`;

/**
 * What to add to a trip to give it another trip's packing list. Nothing is
 * packed yet, things of someone who is not coming are for whoever is, and what
 * is on the list already is left out.
 */
export const packingToCopy = (from: TripListItem[], existing: TripListItem[], travellers: string[] = []) => {
  const seen = new Set(existing.filter((item) => item.kind === 'packing').map(sameEntry));
  return from.flatMap(({ name, quantity, traveller }) => {
    const item = { name, quantity, traveller: traveller && travellers.includes(traveller) ? traveller : '' };
    if (seen.has(sameEntry(item))) return [];
    seen.add(sameEntry(item));
    return [item];
  });
};
