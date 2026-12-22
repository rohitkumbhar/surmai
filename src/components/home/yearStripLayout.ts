/** Where a trip sits on the 12-month strip, in days from the strip's first day. */
export type StripSpan = { start: number; end: number; labelDays: number };

/** Where a trip's bar and name go: the row, and how far its name is pulled left to stay on the strip. */
export type StripPlacement = { lane: number; labelShift: number };

/**
 * Rows for the trips on the strip, so that no two bars or names touch. A
 * name runs on past a short bar, so a trip takes up the days its name covers
 * at the strip's width, not just its dates. A name that would run off the end
 * of the strip is pulled back to end at the edge, and takes those days
 * instead. Trips come in by start date.
 */
export const placeOnStrip = (spans: StripSpan[], totalDays: number, gapDays = 0): StripPlacement[] => {
  const laneEnds: number[] = [];
  return spans.map(({ start, end, labelDays }) => {
    const labelStart = Math.max(0, Math.min(start, totalDays - labelDays));
    const from = Math.min(start, labelStart);
    const to = Math.max(end, labelStart + labelDays);
    let lane = laneEnds.findIndex((laneEnd) => laneEnd + gapDays <= from);
    if (lane === -1) lane = laneEnds.length;
    laneEnds[lane] = to;
    return { lane, labelShift: start - labelStart };
  });
};
