import { describe, expect, it } from 'vitest';

import { placeOnStrip } from '@src/components/home/yearStripLayout';

// Two trips a few weeks apart, as on the demo's home: a weekend in late
// December and a trip from the end of April
const weekend = { start: 0, end: 3 };
const later = { start: 25, end: 36 };
const YEAR = 365;

/** The days a name covers: its width in pixels over the strip's pixels per day. */
const labelDays = (namePx: number, stripPx: number) => namePx / (stripPx / YEAR);

describe('placeOnStrip', () => {
  it('keeps trips on one row when their names fit between them', () => {
    // a strip wide enough that a 130px name covers about 18 days
    const wide = 2600;
    const spans = [
      { ...weekend, labelDays: labelDays(130, wide) },
      { ...later, labelDays: labelDays(110, wide) },
    ];
    expect(placeOnStrip(spans, YEAR).map((place) => place.lane)).toEqual([0, 0]);
  });

  it('puts the next trip on its own row when a name would run into it', () => {
    // a phone strip, 330px wide: the same name covers about 144 days
    const narrow = 330;
    const spans = [
      { ...weekend, labelDays: labelDays(130, narrow) },
      { ...later, labelDays: labelDays(110, narrow) },
    ];
    expect(placeOnStrip(spans, YEAR).map((place) => place.lane)).toEqual([0, 1]);
  });

  it('keeps a gap between one name and the next trip', () => {
    const spans = [
      { start: 0, end: 5, labelDays: 10 },
      { start: 10, end: 20, labelDays: 5 },
    ];
    expect(placeOnStrip(spans, YEAR).map((place) => place.lane)).toEqual([0, 0]);
    expect(placeOnStrip(spans, YEAR, 2).map((place) => place.lane)).toEqual([0, 1]);
  });

  it('reuses a row once the trips on it are over', () => {
    const spans = [
      { start: 0, end: 40, labelDays: 10 },
      { start: 10, end: 20, labelDays: 5 },
      { start: 50, end: 60, labelDays: 5 },
    ];
    expect(placeOnStrip(spans, YEAR).map((place) => place.lane)).toEqual([0, 1, 0]);
  });

  it('pulls a name back to end at the edge of the strip', () => {
    // a trip in the last days of the window with a name 30 days long
    const [place] = placeOnStrip([{ start: 350, end: 355, labelDays: 30 }], YEAR);
    expect(place).toEqual({ lane: 0, labelShift: 15 });
  });

  it('counts a pulled-back name against the trip before it', () => {
    const spans = [
      { start: 320, end: 330, labelDays: 10 },
      { start: 350, end: 355, labelDays: 40 },
    ];
    // the second name now starts at day 325, over the first trip
    expect(placeOnStrip(spans, YEAR).map((place) => place.lane)).toEqual([0, 1]);
  });
});
