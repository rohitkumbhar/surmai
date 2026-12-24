import dayjs from 'dayjs';
import localizedFormat from 'dayjs/plugin/localizedFormat';
import i18next from 'i18next';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { noticeLink, noticeText, testNoticeText } from '@src/lib/notices.ts';

import type { Notification } from '@src/types/notifications.ts';

dayjs.extend(localizedFormat);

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
  notice('announcement'),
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

  it('cover every kind the server sends', () => {
    const kinds = [...read('backend/notices/notices.go').matchAll(/^\t[A-Z]\w+ += "([a-z_]+)"$/gm)].map(
      ([, kind]) => kind
    );
    expect(kinds.length).toBeGreaterThan(8);
    const known = new Set(examples.map((example) => example.kind));
    const groups = ['announcements', 'invitations', 'imports'];
    expect(kinds.filter((kind) => !groups.includes(kind) && !known.has(kind))).toEqual([]);
  });

  it('are left as they were saved for a kind this version does not know', () => {
    expect(noticeText(t.t, notice('flight_gate'))).toEqual({ title: 'Saved title', text: 'Saved text' });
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
