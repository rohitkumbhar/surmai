import { Tooltip } from '@mantine/core';

import classes from '@src/pages/TravelBoard/TravelBoard.module.css';

import type { ReactNode } from 'react';

export type RankedBar = {
  key: string;
  icon?: ReactNode;
  name: ReactNode;
  /** The figure printed beside the name, which the bar draws; empty when it is not known */
  figure: string;
  value: number;
  sub?: ReactNode;
};

/**
 * Parts ranked largest first, a row each: the name and its figure, then a
 * thin bar in the theme colour against the largest. The figure is text, so
 * the bar is only a picture of it and screen readers skip it.
 */
export const RankedBars = ({ rows, label }: { rows: RankedBar[]; label: string }) => {
  const max = Math.max(...rows.map((row) => row.value), 0);
  return (
    <ul className={classes.bars} aria-label={label}>
      {rows.map((row) => (
        <li key={row.key} className={classes.bar}>
          <span className={classes.barName}>
            {row.icon}
            <span>{row.name}</span>
          </span>
          <span className={classes.barFigure}>{row.figure}</span>
          <span className={classes.track} aria-hidden>
            {row.figure && (
              <span
                className={classes.fill}
                style={{ display: 'block', width: max > 0 ? `${(row.value / max) * 100}%` : 0 }}
              />
            )}
          </span>
          {row.sub && <span className={classes.barSub}>{row.sub}</span>}
        </li>
      ))}
    </ul>
  );
};

export type Column = { key: string; axis: string; label: string; value: number };

/**
 * Columns on one baseline, such as days away each month: the value on each
 * column's cap, and the same in words on hover and keyboard focus, which is
 * also each column's name for screen readers.
 */
export const Columns = ({ columns, label }: { columns: Column[]; label: string }) => {
  const max = Math.max(...columns.map((column) => column.value), 1);
  return (
    <div role="group" aria-label={label}>
      <div className={classes.columns} style={{ ['--count' as string]: columns.length }}>
        {columns.map((column) => (
          <Tooltip key={column.key} label={column.label} openDelay={100}>
            <div className={classes.column} tabIndex={0} role="img" aria-label={column.label}>
              {column.value > 0 && <span className={`${classes.columnValue} surmai-numbers`}>{column.value}</span>}
              <span className={classes.columnBar} style={{ height: `${(column.value / max) * 110}px` }} />
            </div>
          </Tooltip>
        ))}
      </div>
      <div className={classes.axis} style={{ ['--count' as string]: columns.length }} aria-hidden>
        {columns.map((column) => (
          <span key={column.key}>{column.axis}</span>
        ))}
      </div>
    </div>
  );
};
