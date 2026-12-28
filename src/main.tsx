import '@mantine/core/styles.css';
import '@mantine/dates/styles.css';
import '@mantine/notifications/styles.css';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import dayjs from 'dayjs';
import duration from 'dayjs/plugin/duration';
import localizedFormat from 'dayjs/plugin/localizedFormat';
import relativeTime from 'dayjs/plugin/relativeTime';
import timezone from 'dayjs/plugin/timezone';
import utc from 'dayjs/plugin/utc';
import React from 'react';
import ReactDOM from 'react-dom/client';

import '@src/index.css';
import '@src/lib/i18n';
import { SurmaiApp } from '@src/app/Surmai.tsx';
import { apiUrl, onUserGone } from '@src/lib/api';
import { configureI18next } from '@src/lib/i18n.ts';
import { watchConnectivity } from '@src/lib/offline/connectivity.ts';
import { NotSavedError } from '@src/lib/offline/readWithFallback.ts';
import { applyTextSize, savedTextSize } from '@src/lib/textSize.ts';

import type { SiteSettings } from '@src/types/settings.ts';

dayjs.extend(utc);
dayjs.extend(timezone);
dayjs.extend(localizedFormat);
dayjs.extend(duration);
dayjs.extend(relativeTime);

// The api layer decides what to do without a connection, so queries and saves
// must run rather than wait for the browser to report that it is back online.
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      networkMode: 'always',
      // Asking again will not put a copy on the device
      retry: (failures, error) => !(error instanceof NotSavedError) && failures < 3,
    },
    mutations: { networkMode: 'always' },
  },
});

const SETTINGS_KEY = 'surmai-site-settings';

const loadSiteSettings = async (): Promise<SiteSettings> => {
  try {
    const response = await fetch(`${apiUrl}/site-settings.json`, { signal: AbortSignal.timeout(2000) });
    const settings = (await response.json()) as SiteSettings;
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    return settings;
  } catch (error) {
    console.log('Could not load site settings, using the last known ones', error);
    const saved = localStorage.getItem(SETTINGS_KEY);
    return saved
      ? (JSON.parse(saved) as SiteSettings)
      : { demoMode: false, emailEnabled: false, signupsEnabled: false, offline: false, version: { tag: 'dev' } };
  }
};

// Before anything is drawn, so the page does not jump
applyTextSize(savedTextSize());

watchConnectivity();

// A full page load, so that nothing of one user is left in memory for the next
onUserGone((next) => window.location.assign(next ? '/' : '/login'));

// Left behind by earlier versions, which cached API responses
globalThis.caches?.delete('surmai-cache');

loadSiteSettings().then(async (settings) => {
  // Translations are needed with or without a server
  await configureI18next();
  launchApp(settings);
});

const launchApp = (settings: SiteSettings) => {
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <QueryClientProvider client={queryClient}>
        <SurmaiApp settings={settings} />
      </QueryClientProvider>
    </React.StrictMode>
  );
};
