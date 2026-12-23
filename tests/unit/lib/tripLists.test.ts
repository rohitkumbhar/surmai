import { describe, expect, it } from 'vitest';

import { linkLabel, packingToCopy, readEntry, webLink } from '@src/lib/tripLists.ts';

import type { TripListItem } from '@src/types/trips.ts';

describe('readEntry', () => {
  it.each([
    ['T-shirts x5', { name: 'T-shirts', quantity: 5 }],
    ['T-shirts X 5', { name: 'T-shirts', quantity: 5 }],
    ['T-shirts ×5', { name: 'T-shirts', quantity: 5 }],
    ['T-shirts×5', { name: 'T-shirts', quantity: 5 }],
    ['  rain   jacket ', { name: 'rain jacket' }],
    ['Box 5', { name: 'Box 5' }],
    ['Linux5', { name: 'Linux5' }],
    ['Socks x0', { name: 'Socks x0' }],
    ['x5', { name: 'x5' }],
    ['   ', { name: '' }],
  ])('reads %j as something to pack', (typed, entry) => {
    expect(readEntry('packing', typed)).toEqual(entry);
  });

  it('leaves the words of a to-do alone', () => {
    expect(readEntry('todo', 'Print the tickets x2')).toEqual({ name: 'Print the tickets x2' });
  });

  it.each([
    ['https://www.example.com/lisbon/tile-museum.html?x=1', 'example.com: tile museum'],
    ['https://example.com', 'example.com'],
    ['https://example.com/caf%C3%A9', 'example.com: café'],
    ['https://example.com/100%', 'example.com: 100%'],
  ])('makes a link of an address pasted into the ideas: %s', (address, name) => {
    expect(readEntry('idea', address)).toEqual({ name, link: address });
  });

  it('keeps an idea that mentions an address as text', () => {
    expect(readEntry('idea', 'See https://example.com')).toEqual({ name: 'See https://example.com' });
    expect(readEntry('idea', 'javascript:alert(1)')).toEqual({ name: 'javascript:alert(1)' });
  });
});

describe('links', () => {
  it('are only opened when they are web addresses', () => {
    expect(linkLabel('https://www.example.com/a')).toBe('example.com');
    for (const link of ['javascript:alert(1)', 'data:text/html,x', 'example', '', undefined]) {
      expect(webLink(link)).toBeUndefined();
      expect(linkLabel(link)).toBeUndefined();
    }
  });
});

describe('packingToCopy', () => {
  const item = (name: string, fields: Partial<TripListItem> = {}) =>
    ({ id: name, trip: 't1', kind: 'packing', name, ...fields }) as TripListItem;

  it('starts with nothing packed, and shares what belonged to someone who is not coming', () => {
    const from = [
      item('Socks', { quantity: 5, traveller: 'ada', done: true }),
      item('Hat', { traveller: 'bob', due: 'x', position: 9 }),
    ];
    expect(packingToCopy(from, [], ['ada'])).toEqual([
      { name: 'Socks', quantity: 5, traveller: 'ada' },
      { name: 'Hat', quantity: undefined, traveller: '' },
    ]);
  });

  it('leaves out what is on the list already, so copying twice adds nothing', () => {
    const from = [item('Socks', { traveller: 'ada' }), item('Socks'), item(' socks '), item('Hat')];
    const existing = [item('socks', { traveller: 'ada' }), item('Hat', { kind: 'todo' })];
    const first = packingToCopy(from, existing, ['ada']);
    expect(first.map(({ name, traveller }) => [name, traveller])).toEqual([
      ['Socks', ''],
      ['Hat', ''],
    ]);
    const after = [...existing, ...first.map((copied) => item(copied.name, copied))];
    expect(packingToCopy(from, after, ['ada'])).toEqual([]);
  });
});
