import { MantineProvider } from '@mantine/core';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { PlaceDetails, PlaceKind } from '@src/components/trip/activities/explorer/PlaceDetails.tsx';

import type { ExplorePlace } from '@src/lib/api';
import type { ReactElement } from 'react';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_key: string, fallback: string, values?: { amount: string }) =>
      fallback.replace('{{amount}}', values?.amount || ''),
  }),
}));

const place = (details: Partial<ExplorePlace>): ExplorePlace => ({
  id: 'node/1',
  name: 'X',
  category: 'food_drink',
  kind: 'restaurant',
  latitude: 1,
  longitude: 2,
  ...details,
});
const shown = (ui: ReactElement) => {
  render(
    <MantineProvider>
      <div data-testid="shown">{ui}</div>
    </MantineProvider>
  );
  return screen.getByTestId('shown').textContent;
};

describe('PlaceKind', () => {
  it.each<[string, Partial<ExplorePlace>, string]>([
    ['the kind alone', {}, 'Restaurant'],
    ['the food behind it', { kind: 'fast_food', cuisine: ['burger', 'american'] }, 'Fast food (Burger, American)'],
    ['nothing twice', { kind: 'cafe', cuisine: ['coffee_shop'] }, 'Cafe'],
    ['the rest of the food then', { kind: 'cafe', cuisine: ['coffee_shop', 'cake'] }, 'Cafe (Cake)'],
    ['the kind as food once', { kind: 'ice_cream', cuisine: ['ice_cream'] }, 'Ice cream'],
    [
      'the diet',
      { cuisine: ['thai'], vegetarian: 'yes', vegan: 'yes' },
      'Restaurant (Thai) · Vegetarian options · Vegan options',
    ],
    ['only the stricter diet, once', { cuisine: ['vegan'], vegetarian: 'only', vegan: 'only' }, 'Restaurant · Vegan'],
    ['all vegetarian with some vegan', { vegetarian: 'only', vegan: 'yes' }, 'Restaurant · Vegetarian · Vegan options'],
    ['the category without a kind', { kind: '' }, 'Food & Drink'],
  ])('shows %s', (_, details, expected) => {
    expect(shown(<PlaceKind place={place(details)} />)).toBe(expected);
  });
});

describe('PlaceDetails', () => {
  it.each<[string, Partial<ExplorePlace>, string]>([
    ['nothing that nobody noted', {}, ''],
    [
      'the price and who can get in',
      { fee: 'yes', charge: '12 EUR', wheelchair: 'limited' },
      'Entry fee: 12 EUR · Partly wheelchair accessible',
    ],
    ['a price alone', { charge: '5 EUR' }, 'Entry fee: 5 EUR'],
    ['free entry', { fee: 'no' }, 'Free entry'],
    ['not what it does not know', { fee: 'maybe' as never, wheelchair: 'bad' as never }, ''],
  ])('shows %s', (_, details, expected) => {
    expect(shown(<PlaceDetails place={place(details)} />)).toBe(expected);
  });
});
