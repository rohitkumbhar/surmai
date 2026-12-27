import { MantineProvider } from '@mantine/core';
import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { PlaceDetails } from '@src/components/trip/activities/explorer/PlaceDetails.tsx';

import type { ExplorePlace } from '@src/lib/api';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_key: string, fallback: string, values?: { amount: string }) =>
      fallback.replace('{{amount}}', values?.amount || ''),
  }),
}));

const lines = (details: Partial<ExplorePlace>) => {
  const place = {
    id: 'node/1',
    name: 'X',
    category: 'food_drink',
    kind: 'cafe',
    latitude: 1,
    longitude: 2,
    ...details,
  };
  const { container } = render(
    <MantineProvider>
      <div data-testid="details">
        <PlaceDetails place={place} />
      </div>
    </MantineProvider>
  );
  return [...container.querySelectorAll('[data-testid="details"] > div')].map((line) => line.textContent);
};

describe('PlaceDetails', () => {
  it.each<[string, Partial<ExplorePlace>, string[]]>([
    ['nothing that nobody noted', {}, []],
    [
      'the food',
      { cuisine: ['italian', 'fine_dining'], vegetarian: 'yes', vegan: 'yes' },
      ['Italian, Fine dining · Vegetarian options · Vegan options'],
    ],
    ['only the stricter of the two', { vegetarian: 'only', vegan: 'only' }, ['Vegan']],
    ['all vegetarian with some vegan', { vegetarian: 'only', vegan: 'yes' }, ['Vegetarian · Vegan options']],
    [
      'the price and who can get in',
      { fee: 'yes', charge: '12 EUR', wheelchair: 'limited' },
      ['Entry fee: 12 EUR · Partly wheelchair accessible'],
    ],
    ['a price alone', { charge: '5 EUR' }, ['Entry fee: 5 EUR']],
    ['free entry', { fee: 'no' }, ['Free entry']],
    ['not what it does not know', { fee: 'maybe' as never, wheelchair: 'bad' as never }, []],
  ])('shows %s', (_, details, expected) => {
    expect(lines(details)).toEqual(expected);
  });
});
