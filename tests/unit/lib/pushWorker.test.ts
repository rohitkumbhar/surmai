import dayjs from 'dayjs';
import localizedFormat from 'dayjs/plugin/localizedFormat';
import utc from 'dayjs/plugin/utc';
import i18next from 'i18next';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { noticeLink, noticeText, testNoticeText } from '@src/lib/notices.ts';

import type { Notification } from '@src/types/notifications.ts';

dayjs.extend(localizedFormat);
dayjs.extend(utc);

const read = (path: string) => readFileSync(path, 'utf8');
const texts = (language: string) => JSON.parse(read(`public/locales/${language}/translation.json`)) as object;

/** Runs the service worker's file, with stand-ins for what a browser gives it. */
const startWorker = (kept: Record<string, object>, pages: { postMessage: unknown; focus: unknown }[] = []) => {
  const handlers: Record<string, (event: object) => void> = {};
  const self = {
    navigator: { language: 'en-US' },
    location: { origin: 'https://trips.example' },
    clients: { matchAll: vi.fn(async () => pages), openWindow: vi.fn() },
    registration: { showNotification: vi.fn() },
    addEventListener: (name: string, handler: (event: object) => void) => {
      handlers[name] = handler;
    },
  };
  runInNewContext(read('public/push-sw.js'), {
    self,
    URL,
    Intl,
    caches: {
      match: async (url: string, options: object) =>
        kept[url] && JSON.stringify(options) === '{"ignoreSearch":true}'
          ? { ok: true, json: async () => kept[url] }
          : undefined,
    },
    fetch: async () => Promise.reject(new Error('offline')),
  });
  const run = async (name: string, event: object) => {
    let work: Promise<unknown> = Promise.resolve();
    handlers[name]({ ...event, waitUntil: (promise: Promise<unknown>) => (work = promise) });
    await work;
  };
  return {
    self,
    receive: (message: unknown) => run('push', { data: { json: () => message } }),
    receiveNothing: () => run('push', { data: null }),
    click: (url?: string) => run('notificationclick', { notification: { close: vi.fn(), data: { url } } }),
    shown: () => self.registration.showNotification.mock.calls.at(-1) as unknown as [string, Record<string, unknown>],
  };
};

const english = { '/locales/en-US/translation.json': texts('en-US') };

const notice = (kind: string, data: Record<string, unknown> = {}, fields: Partial<Notification> = {}) =>
  ({ id: 'n1', kind, data, subject: 'Saved title', text: 'Saved text', message: '', ...fields }) as Notification;

const flight = {
  flight: 'BA178 JFK → LHR',
  time: '2027-01-10T14:05',
  booked: '2027-01-10T13:20',
  gate: 'B1',
  terminal: '4',
};

const examples = [
  notice('invitation', { person: 'Ada', trip: 'Lisbon' }),
  notice('invitation_accepted', { person: 'Ada', trip: 'Lisbon' }),
  notice('invitation_declined', { person: 'Ada', trip: 'Lisbon' }),
  notice('bookings_imported', { count: 1, trip: 'Lisbon' }),
  notice('bookings_imported', { count: 3, trip: 'Lisbon' }),
  notice('bookings_unmatched', { count: 2, start: '2027-02-03', end: '2027-02-05' }),
  notice('bookings_unmatched', { count: 1 }),
  notice('bookings_unsaved', { count: 2 }),
  notice('import_failed'),
  notice('import_empty'),
  notice('datasets_failed'),
  notice('announcement'),
  notice('flight_delayed', { ...flight, parts: ['leaves_late', 'gate', 'terminal'] }),
  notice('flight_on_time', { ...flight, parts: ['leaves', 'gate'] }),
  notice('flight_gate', { ...flight, parts: ['leaves', 'terminal'] }),
  notice('flight_gate_changed', { ...flight, parts: ['leaves_late'] }),
  notice('flight_terminal_changed', { ...flight, parts: ['leaves', 'gate'] }),
  notice('flight_reinstated', { ...flight, parts: ['leaves'] }),
  notice('flight_baggage', { flight: flight.flight, claim: '6', terminal: '5', parts: ['terminal'] }),
  notice('flight_baggage', { flight: flight.flight, claim: '6', parts: [] }, { text: '' }),
  notice('flight_cancelled', { flight: flight.flight }),
  notice('flight_diverted', { flight: flight.flight }),
];

describe('the texts of notifications', () => {
  const t = i18next.createInstance();

  beforeEach(async () => {
    await t.init({
      lng: 'en-US',
      resources: { 'en-US': { translation: texts('en-US') } },
      interpolation: { escapeValue: false },
    });
  });

  it('are the same on the phone as in the app', async () => {
    const worker = startWorker(english);
    for (const example of examples) {
      await worker.receive({
        kind: example.kind,
        data: example.data,
        title: example.subject,
        body: example.text,
        lang: 'en-US',
      });
      const [title, { body }] = worker.shown();
      expect({ title, text: body }).toEqual(noticeText(t.t, example));
      expect(title + body).not.toMatch(/{{|undefined|NaN/);
    }
    await worker.receive({ kind: 'test', title: 'x', body: 'y', lang: 'en-US' });
    const [title, { body }] = worker.shown();
    expect({ title, text: body }).toEqual(testNoticeText(t.t));
  });

  it('say how many, and when', () => {
    const text = (index: number) => noticeText(t.t, examples[index]);
    expect(text(3).title).toBe('1 booking added to Lisbon');
    expect(text(4).title).toBe('3 bookings added to Lisbon');
    expect(text(5).text).toContain('Feb 3, 2027 to Feb 5, 2027');
  });

  it('say where a flight stands, on the clock at the airport', async () => {
    const delayed = examples.find((example) => example.kind === 'flight_delayed')!;
    const worker = startWorker(english);
    for (const [clock, format, text] of [
      [undefined, undefined, 'Leaves 2:05 PM instead of 1:20 PM · Gate B1 · Terminal 4'],
      ['12', 'h:mm A', 'Leaves 2:05 PM instead of 1:20 PM · Gate B1 · Terminal 4'],
      ['24', 'HH:mm', 'Leaves 14:05 instead of 13:20 · Gate B1 · Terminal 4'],
    ]) {
      expect(noticeText(t.t, delayed, format)).toEqual({ title: 'BA178 JFK → LHR is delayed', text });
      await worker.receive({ kind: delayed.kind, data: delayed.data, title: 'x', body: 'y', lang: 'en-US', clock });
      expect(worker.shown()).toEqual(['BA178 JFK → LHR is delayed', expect.objectContaining({ body: text })]);
    }
    const early = { ...delayed, data: { ...delayed.data, booked: '2027-01-10T00:05' } };
    expect(noticeText(t.t, early, 'HH:mm').text).toContain('instead of 00:05');
    await worker.receive({ kind: early.kind, data: early.data, title: 'x', body: 'y', lang: 'en-US', clock: '24' });
    expect(worker.shown()[1].body).toContain('instead of 00:05');
  });

  it('cover every kind the server sends', () => {
    const kinds = [...read('backend/notices/notices.go').matchAll(/^\t[A-Z]\w+ += "([a-z_]+)"$/gm)].map(
      ([, kind]) => kind
    );
    expect(kinds.length).toBeGreaterThan(8);
    const known = new Set(examples.map((example) => example.kind));
    const groups = ['announcements', 'invitations', 'imports', 'flights'];
    expect(kinds.filter((kind) => !groups.includes(kind) && !known.has(kind))).toEqual([]);
  });

  it('are left as they were saved for a kind this version does not know', () => {
    expect(noticeText(t.t, notice('train_platform'))).toEqual({ title: 'Saved title', text: 'Saved text' });
    expect(noticeText(t.t, notice('', {}, { message: 'Longer' }))).toEqual({ title: 'Saved title', text: 'Longer' });
  });
});

describe('the service worker', () => {
  const message = {
    kind: 'bookings_imported',
    data: { count: 2, trip: 'Lisbon' },
    title: '2 bookings added to Lisbon',
    body: 'From an email you sent to Surmai.',
    url: '/trips/abc',
    tag: 'n1',
    lang: 'xx-XX',
  };

  it('uses the language of the user', async () => {
    const words = {
      notice_bookings_imported_other: '{{count}} Buchungen in {{trip}}',
      notice_bookings_imported_text: 'Aus einer E-Mail.',
    };
    const worker = startWorker({ ...english, '/locales/de-DE/translation.json': words });
    await worker.receive({ ...message, lang: 'de-DE' });
    expect(worker.shown()).toEqual([
      '2 Buchungen in Lisbon',
      expect.objectContaining({ body: 'Aus einer E-Mail.', tag: 'n1' }),
    ]);
  });

  it('shows the text that came along when there is no translation', async () => {
    const worker = startWorker({});
    await worker.receive(message);
    expect(worker.shown()).toEqual([message.title, expect.objectContaining({ body: message.body })]);

    // Nor half of one, when only a part of the text is missing
    const partly = startWorker({
      '/locales/de-DE/translation.json': { notice_flight_gate: '{{flight}}: Gate {{gate}}', flight_status_leaves: 'x' },
    });
    await partly.receive({
      ...message,
      kind: 'flight_gate',
      lang: 'de-DE',
      data: { flight: 'BA178', gate: 'B1', parts: ['leaves', 'terminal'] },
    });
    expect(partly.shown()).toEqual(['BA178: Gate B1', expect.objectContaining({ body: message.body })]);
  });

  it('makes itself heard again when newer news takes the place of old', async () => {
    const worker = startWorker(english);
    await worker.receive({ ...message, tag: 'flight-1' });
    expect(worker.shown()[1]).toMatchObject({ tag: 'flight-1', renotify: true });
    // A browser refuses to do that for one without a tag
    await worker.receiveNothing();
    expect(worker.shown()[1]).toMatchObject({ renotify: false });
  });

  it('always shows something, or the browser would stop delivering', async () => {
    const worker = startWorker({});
    await worker.receiveNothing();
    expect(worker.shown()[0]).toBe('Surmai');
  });

  it('opens the page in the app that is open, or opens the app', async () => {
    const page = { postMessage: vi.fn(), focus: vi.fn() };
    const open = startWorker({}, [page]);
    await open.click('https://trips.example/trips/abc');
    expect(page.postMessage).toHaveBeenCalledWith({ type: 'surmai-open', url: 'https://trips.example/trips/abc' });
    expect(page.focus).toHaveBeenCalled();
    expect(open.self.clients.openWindow).not.toHaveBeenCalled();

    const closed = startWorker({});
    await closed.click('/trips/abc');
    expect(closed.self.clients.openWindow).toHaveBeenCalledWith('https://trips.example/trips/abc');
  });

  it('never leaves the app', async () => {
    const worker = startWorker({});
    for (const url of ['https://evil.example/x', '//evil.example', 'javascript:alert(1)']) {
      await worker.click(url);
      expect(worker.self.clients.openWindow).toHaveBeenLastCalledWith('https://trips.example');
    }
    for (const link of ['https://evil.example', '//evil.example', '/\\evil.example', 'javascript:x', '', undefined]) {
      expect(noticeLink({ link })).toBeUndefined();
    }
    expect(noticeLink({ link: '/trips/abc' })).toBe('/trips/abc');
  });
});
