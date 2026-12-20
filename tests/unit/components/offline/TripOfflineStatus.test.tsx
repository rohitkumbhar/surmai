import { MantineProvider } from '@mantine/core';
import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

let saved: { savedAt: number; missingFiles: number } | undefined;
vi.mock('@src/lib/offline/savedData.ts', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useSavedTrip: () => saved,
}));

let offline = false;
vi.mock('@src/app/useSurmaiContext.ts', () => ({
  useSurmaiContext: () => ({ offline }),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_key: string, fallback: string, vars?: Record<string, unknown>) =>
      vars ? fallback.replace(/{{(\w+)}}/g, (_m: string, name: string) => String(vars[name] ?? '')) : fallback,
  }),
}));

const { TripOfflineStatus } = await import('@src/components/offline/TripOfflineStatus.tsx');

const renderStatus = () =>
  render(
    <MantineProvider>
      <TripOfflineStatus tripId="trip1" />
    </MantineProvider>
  );

beforeEach(() => {
  saved = { savedAt: Date.now(), missingFiles: 0 };
  offline = false;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

it('says the trip is available offline once it and its files are saved', () => {
  vi.stubGlobal('caches', {});
  renderStatus();
  expect(screen.getByText(/Available offline, saved/)).toBeInTheDocument();
});

it('counts the documents that could not be downloaded', () => {
  vi.stubGlobal('caches', {});
  saved = { savedAt: Date.now(), missingFiles: 2 };
  renderStatus();
  expect(screen.getByText('Documents not downloaded: 2')).toBeInTheDocument();
});

it('says documents need HTTPS when the browser cannot keep files', () => {
  // Over plain HTTP to another machine, browsers have no Cache Storage
  vi.stubGlobal('caches', undefined);
  saved = { savedAt: Date.now(), missingFiles: 4 };
  renderStatus();
  expect(screen.getByText(/Documents, and opening Surmai offline, need HTTPS/)).toBeInTheDocument();
  expect(screen.queryByText(/Documents not downloaded/)).not.toBeInTheDocument();
  expect(screen.queryByText(/Available offline/)).not.toBeInTheDocument();
});

it('says so while offline too', () => {
  vi.stubGlobal('caches', undefined);
  saved = { savedAt: Date.now(), missingFiles: 4 };
  offline = true;
  renderStatus();
  expect(screen.getByText(/browsers only allow it over HTTPS/)).toBeInTheDocument();
});
