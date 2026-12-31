import { MantineProvider } from '@mantine/core';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_key: string, fallback: string, values: Record<string, unknown> = {}) =>
      fallback.replace(/{{(\w+)}}/g, (_match, name: string) => String(values[name])),
  }),
}));
vi.mock('@src/auth/useCurrentUser.ts', () => ({ useCurrentUser: () => ({ user: { currencyCode: 'USD' } }) }));

const { GetSetUpCard } = await import('@src/components/home/GetSetUpCard.tsx');

const renderCard = (hasOwnProfile: boolean) =>
  render(
    <MantineProvider>
      <MemoryRouter>
        <GetSetUpCard hasOwnProfile={hasOwnProfile} />
      </MemoryRouter>
    </MantineProvider>
  );
const card = () => screen.queryByRole('region', { name: 'Get set up' });

describe('GetSetUpCard', () => {
  beforeEach(() => {
    const saved = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => saved.get(key) ?? null,
      setItem: (key: string, value: string) => saved.set(key, value),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('stays away once dismissed', () => {
    renderCard(false);
    expect(card()).not.toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(card()).toBeNull();

    cleanup();
    renderCard(false);
    expect(card()).toBeNull();
  });

  it('goes in a browser tab once the profile and currency are set', () => {
    renderCard(true);
    expect(card()).toBeNull();
  });
});
