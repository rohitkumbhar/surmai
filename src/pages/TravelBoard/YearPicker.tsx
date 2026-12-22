import { SegmentedControl } from '@mantine/core';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import classes from '@src/pages/TravelBoard/TravelBoard.module.css';

type Option = { value: string; label: string };

/**
 * All time and every year with a trip, newest first. Years past the width
 * scroll sideways, the edges fade where there are more, and the chosen year
 * is scrolled into sight, so a year from long ago is never off screen.
 */
export const YearPicker = ({
  value,
  options,
  label,
  onChange,
}: {
  value: string;
  options: Option[];
  label: string;
  onChange: (value: string) => void;
}) => {
  const strip = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState({ before: false, after: false });

  const measure = () => {
    const element = strip.current;
    if (!element) return;
    const before = element.scrollLeft > 1;
    const after = element.scrollLeft + element.clientWidth < element.scrollWidth - 1;
    setMore((previous) => (previous.before === before && previous.after === after ? previous : { before, after }));
  };

  // Bring the chosen year into sight, without scrolling the page itself
  useLayoutEffect(() => {
    const element = strip.current;
    const active = element?.querySelector<HTMLElement>('[data-active]');
    if (!element || !active) return;
    const start = active.offsetLeft;
    const end = start + active.offsetWidth;
    if (start < element.scrollLeft) element.scrollLeft = start - 8;
    else if (end > element.scrollLeft + element.clientWidth) element.scrollLeft = end - element.clientWidth + 8;
    measure();
  }, [value, options.length]);

  useEffect(() => {
    const element = strip.current;
    if (!element) return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={strip}
      className={classes.years}
      onScroll={measure}
      data-more-before={more.before || undefined}
      data-more-after={more.after || undefined}
    >
      <SegmentedControl size="xs" aria-label={label} value={value} onChange={onChange} data={options} />
    </div>
  );
};
