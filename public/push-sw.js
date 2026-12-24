/*
  The part of the service worker that shows notifications. Workbox writes the
  rest and imports this file (see vite.config.ts). It runs when a message
  arrives, usually with the app closed.

  The words are the app's own translations, notice_<kind> and notice_<kind>_text
  (see src/lib/notices.ts), which the service worker has kept for offline use. Data
  with a list of parts has its text made of flight_status_<part> instead. The message has the text in English as well, for when they cannot be read.
*/
(() => {
  const translations = async (language) => {
    const url = `/locales/${language}/translation.json`;
    const response = (await caches.match(url, { ignoreSearch: true })) || (await fetch(url));
    return response.ok ? response.json() : {};
  };

  // 12 or 24 as the user chose, or the way of their language
  const clocks = { 12: { hour12: true }, 24: { hourCycle: 'h23' } };

  const fillIn = (text, data, { language, clock }) =>
    text.replace(/{{\s*(\w+)\s*}}/g, (_, name) => {
      const value = data[name];
      if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
        return new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(value));
      }
      // The clock at an airport
      if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) {
        return new Intl.DateTimeFormat(language, {
          hour: clock === '24' ? '2-digit' : 'numeric',
          minute: '2-digit',
          timeZone: 'UTC',
          ...clocks[clock],
        })
          .format(new Date(`${value}Z`))
          .replace(/\u202f/g, ' ');
      }
      return value === undefined || value === null ? '' : String(value);
    });

  const translate = (words, key, data, reader) => {
    const plural =
      typeof data.count === 'number'
        ? words[`${key}_${new Intl.PluralRules(reader.language).select(data.count)}`]
        : undefined;
    const text = plural || words[`${key}_other`] || words[key];
    return text ? fillIn(text, data, reader) : undefined;
  };

  const partsOf = (words, data, reader) => {
    const parts = data.parts.map((part) => translate(words, `flight_status_${part}`, data, reader));
    return parts.every(Boolean) ? parts.join(' · ') : undefined;
  };

  const wordsFor = async (message) => {
    const language = message.lang || self.navigator.language;
    try {
      const words = await translations(language);
      const data = message.data || {};
      const reader = { language, clock: message.clock };
      const title = translate(words, `notice_${message.kind}`, data, reader);
      const body = Array.isArray(data.parts)
        ? partsOf(words, data, reader)
        : (data.start && translate(words, `notice_${message.kind}_dates`, data, reader)) ||
          translate(words, `notice_${message.kind}_text`, data, reader);
      // Without a title in this language, half a translation would read worse than none
      if (title) return { title, body: body || message.body };
    } catch {
      // Not kept, and no connection: the text that came with it will do
    }
    return { title: message.title, body: message.body };
  };

  /** A page of this app to open, whatever the message says. */
  const pageOf = (url) => {
    const page = new URL(url || '/', self.location.origin);
    return page.origin === self.location.origin ? page.href : self.location.origin;
  };

  const openPages = () => self.clients.matchAll({ type: 'window', includeUncontrolled: true });

  const receive = async (event) => {
    let message = {};
    try {
      message = event.data.json();
    } catch {
      // Shown all the same: a browser stops delivering to an app that shows nothing
    }
    const { title, body } = await wordsFor(message);
    await self.registration.showNotification(title || 'Surmai', {
      body: body || '',
      tag: message.tag,
      // Newer news in the place of old is still news
      renotify: !!message.tag,
      icon: '/icons/pwa-192x192.png',
      badge: '/icons/pwa-64x64.png',
      data: { url: pageOf(message.url) },
    });
    for (const page of await openPages()) page.postMessage({ type: 'surmai-notification', url: message.url });
  };

  const open = async (url) => {
    const [page] = await openPages();
    if (!page) return self.clients.openWindow(url);
    // The app goes there itself, which keeps it from loading again
    page.postMessage({ type: 'surmai-open', url });
    return page.focus();
  };

  self.addEventListener('push', (event) => event.waitUntil(receive(event)));
  self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    event.waitUntil(open(pageOf(event.notification.data && event.notification.data.url)));
  });
})();
