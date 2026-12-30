import { describe, expect, it } from 'vitest';

import { cruisePorts, isSameDestination, withCruisePorts } from '@src/lib/cruiseDestinations.ts';

import type { Place } from '@src/types/trips.ts';

const at = (id: string, name: string, more: Partial<Place> = {}) => ({ id, name, ...more }) as Place;
const located = (id: string, name: string, more: Partial<Place> = {}) =>
  at(id, name, { latitude: '20.5', longitude: '-86.9', ...more });
const names = (places: Place[]) => places.map((place) => place.name);

const tampa = located('p0', 'Tampa', { stateName: 'Florida', countryName: 'United States' });
const cozumel = located('p1', 'Cozumel', { stateName: 'Quintana Roo', countryName: 'Mexico' });
const belize = located('p2', 'Belize City', { countryName: 'Belize' });
const roatan = located('p3', 'Roatán', { countryName: 'Honduras' });

describe('isSameDestination', () => {
  it('is the same place by id, or by name with capitals and accents aside', () => {
    expect(isSameDestination(tampa, at('p0', 'Somewhere'))).toBe(true);
    expect(isSameDestination(roatan, at('create_new_1', 'roatan'))).toBe(true);
    expect(isSameDestination(cozumel, at('create_new_2', 'Cozumel', { countryName: 'méxico' }))).toBe(true);
  });

  it('is another place in another country, even by the same name', () => {
    expect(isSameDestination(at('a', 'Progreso', { countryName: 'Mexico' }), at('b', 'Progreso', { countryName: 'Honduras' }))).toBe(
      false
    );
    expect(isSameDestination(at('a', 'Progreso', { countryName: 'Mexico' }), at('b', 'Progreso'))).toBe(true);
    expect(isSameDestination(at('a', ''), at('b', ''))).toBe(false);
  });
});

describe('cruisePorts', () => {
  it('lists the ports in sailing order, the home port of a round trip once at the start', () => {
    expect(names(cruisePorts([tampa, cozumel, belize, { ...tampa }]))).toEqual(['Tampa', 'Cozumel', 'Belize City']);
  });

  it('lists a port called at twice once, and leaves out ports kept as text', () => {
    expect(names(cruisePorts(['Old Port', cozumel, belize, cozumel, undefined, tampa]))).toEqual([
      'Cozumel',
      'Belize City',
      'Tampa',
    ]);
  });

  it('keeps only what is worth keeping of a place', () => {
    const [port] = cruisePorts([{ ...tampa, translations: { fr: 'x'.repeat(100) } } as Place]);
    expect(port).not.toHaveProperty('translations');
  });
});

describe('withCruisePorts', () => {
  it('puts new ports after the port before them, and keeps the others where they are', () => {
    const { destinations, changed } = withCruisePorts([tampa, roatan], [tampa, cozumel, belize]);
    expect(names(destinations)).toEqual(['Tampa', 'Cozumel', 'Belize City', 'Roatán']);
    expect(changed).toBe(true);
  });

  it('puts the ports before the first one that is a destination just before it', () => {
    const nassau = located('p9', 'Nassau');
    const { destinations } = withCruisePorts([nassau, roatan], [tampa, cozumel, roatan, belize]);
    expect(names(destinations)).toEqual(['Nassau', 'Tampa', 'Cozumel', 'Roatán', 'Belize City']);
  });

  it('adds the ports at the end, in sailing order, when none is a destination', () => {
    const nassau = located('p9', 'Nassau');
    expect(names(withCruisePorts([nassau], [tampa, cozumel]).destinations)).toEqual(['Nassau', 'Tampa', 'Cozumel']);
    expect(names(withCruisePorts(undefined, [tampa, cozumel]).destinations)).toEqual(['Tampa', 'Cozumel']);
  });

  it('never moves or removes a destination, in whatever order they are', () => {
    const nassau = located('p9', 'Nassau');
    // Cozumel comes before Tampa here, though the ship sails from Tampa; and Nassau is not on the cruise
    const { destinations } = withCruisePorts([cozumel, nassau, tampa], [tampa, cozumel, belize]);
    expect(names(destinations)).toEqual(['Cozumel', 'Belize City', 'Nassau', 'Tampa']);
  });

  it('saves nothing when every port is a destination with a location already', () => {
    const before = [tampa, cozumel, belize];
    const { destinations, changed } = withCruisePorts(before, [{ ...tampa, latitude: '1', longitude: '1' }, cozumel]);
    expect(changed).toBe(false);
    expect(destinations).toEqual(before);
  });

  it("fills in a destination's missing location, state and country from its port, and keeps its name and id", () => {
    const typedIn = at('create_new_7', 'cozumel', { countryName: 'México' });
    const { destinations, changed } = withCruisePorts([tampa, typedIn], [tampa, cozumel]);
    expect(changed).toBe(true);
    expect(destinations).toEqual([
      tampa,
      {
        id: 'create_new_7',
        name: 'cozumel',
        latitude: '20.5',
        longitude: '-86.9',
        stateName: 'Quintana Roo',
        // Not blank, so kept as it was written; accents aside, it is the port's country
        countryName: 'México',
      },
    ]);
  });

  it('fills in a blank state and country, and leaves those that are there', () => {
    const blank = at('d1', 'Cozumel');
    const [filled] = withCruisePorts([blank], [cozumel]).destinations;
    expect(filled).toMatchObject({ id: 'd1', stateName: 'Quintana Roo', countryName: 'Mexico', latitude: '20.5' });
  });

  it('never changes a destination that has a location', () => {
    const elsewhere = located('d1', 'Cozumel', { latitude: '20.4', longitude: '-86.8' });
    const { destinations, changed } = withCruisePorts([elsewhere], [cozumel]);
    expect(destinations[0]).toBe(elsewhere);
    expect(changed).toBe(false);
  });

  it('adds a port of the same name in another country as a place of its own', () => {
    const progresoHonduras = located('h', 'Progreso', { countryName: 'Honduras' });
    const progresoMexico = located('m', 'Progreso', { countryName: 'Mexico' });
    const { destinations } = withCruisePorts([progresoHonduras], [progresoMexico]);
    expect(destinations.map((place) => place.id)).toEqual(['h', 'm']);
  });

  it('changes nothing for a matched port without a location', () => {
    const { changed } = withCruisePorts([at('d1', 'Costa Maya')], [at('create_new_1', 'Costa Maya')]);
    expect(changed).toBe(false);
  });
});
