import { Container, Skeleton, Text } from '@mantine/core';
import { IconBuildingEstate, IconCar } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';

import { Header } from '@src/components/nav/Header.tsx';
import { formatCost } from '@src/components/trip/expenses/helper.ts';
import { typeIcons as lodgingIcons } from '@src/components/trip/lodging/typeIcons.ts';
import { typeIcons as transportationIcons } from '@src/components/trip/transportation/typeIcons.ts';
import { listAllTrips } from '@src/lib/api';
import { countryFlag, countryName } from '@src/lib/countries.ts';
import { monthDayFormat, monthYearFormat } from '@src/lib/dateLanguage.ts';
import { usePageTitle } from '@src/lib/hooks/usePageTitle.ts';
import { ALL_YEARS } from '@src/lib/time.ts';
import { tripSwatch } from '@src/lib/tripCover.ts';
import { formatTripDates } from '@src/lib/tripPhase.ts';
import { Columns, RankedBars } from '@src/pages/TravelBoard/BoardCharts.tsx';
import { BoardMap } from '@src/pages/TravelBoard/BoardMap.tsx';
import { EARTH_KM } from '@src/pages/TravelBoard/boardStats.ts';
import classes from '@src/pages/TravelBoard/TravelBoard.module.css';
import { useTravelBoardStatistics } from '@src/pages/TravelBoard/useTravelBoardStatistics.ts';
import { YearPicker } from '@src/pages/TravelBoard/YearPicker.tsx';

import type { Trip } from '@src/types/trips.ts';
import type { ReactNode } from 'react';

const duration = (minutes: number) => {
  const hours = Math.floor(minutes / 60);
  const mins = Math.round(minutes % 60);
  if (hours === 0) return `${mins}m`;
  return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
};

const Panel = ({
  title,
  aside,
  children,
  flush = false,
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
  flush?: boolean;
}) => (
  <section className={classes.panel} aria-label={title}>
    <header className={classes.panelHead}>
      <h2 className={classes.panelTitle}>{title}</h2>
      {aside && <span className={classes.aside}>{aside}</span>}
    </header>
    <ScrollBody flush={flush} label={title}>
      {children}
    </ScrollBody>
  </section>
);

/**
 * A panel's contents, which scroll within the panel when they are taller
 * than the row allows. Only then can it take keyboard focus, so the arrow
 * keys can scroll it.
 */
const ScrollBody = ({ flush, label, children }: { flush: boolean; label: string; children: ReactNode }) => {
  const body = useRef<HTMLDivElement>(null);
  const [state, setState] = useState({ scrolls: false, more: false });
  const measure = () => {
    const element = body.current;
    if (!element) return;
    const scrolls = element.scrollHeight > element.clientHeight + 1;
    const more = scrolls && element.scrollTop + element.clientHeight < element.scrollHeight - 1;
    setState((previous) => (previous.scrolls === scrolls && previous.more === more ? previous : { scrolls, more }));
  };
  useEffect(() => {
    const element = body.current;
    if (!element) return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    if (element.firstElementChild) observer.observe(element.firstElementChild);
    measure();
    return () => observer.disconnect();
  }, []);
  return (
    <div
      ref={body}
      className={`${classes.scroll} ${flush ? '' : classes.body}`}
      onScroll={measure}
      data-more-below={state.more || undefined}
      tabIndex={state.scrolls ? 0 : undefined}
      role={state.scrolls ? 'group' : undefined}
      aria-label={state.scrolls ? label : undefined}
    >
      <div>{children}</div>
    </div>
  );
};

const Tile = ({ label, value, note }: { label: string; value: ReactNode; note?: ReactNode }) => (
  <div className={classes.tile}>
    <div className={classes.label}>{label}</div>
    <div className={`${classes.value} surmai-numbers`}>{value}</div>
    {note && <div className={classes.note}>{note}</div>}
  </div>
);

/**
 * Your travel at a glance, a year at a time or all of it: the headline
 * numbers, a map of where you went and the flights there, when you were away,
 * how you got there, where you stayed, what it cost, and the trips.
 */
const TravelBoard = () => {
  const { t, i18n } = useTranslation();
  usePageTitle(t('travel_board', 'Travel Board'));
  const [searchParams, setSearchParams] = useSearchParams();
  const currentYear = dayjs().year().toString();
  const selected = searchParams.get('year') || currentYear;
  const all = selected === ALL_YEARS;

  const { data: allTrips } = useQuery<Trip[]>({ queryKey: ['all_trips_meta'], queryFn: listAllTrips });
  const years = useMemo(() => {
    const found = new Set((allTrips || []).map((trip) => dayjs(trip.startDate).year().toString()));
    found.add(currentYear);
    if (!all) found.add(selected);
    return [...found].sort((a, b) => Number(b) - Number(a));
  }, [allTrips, currentYear, selected, all]);

  const { stats, board, isLoading } = useTravelBoardStatistics(selected);
  const miles = i18n.language === 'en-US';
  const distance = (km: number) => Math.round(miles ? km * 0.621371 : km).toLocaleString(i18n.language);
  const unit = miles ? t('unit_miles', 'mi') : t('unit_km', 'km');
  const money = (value: number) => formatCost({ value, currency: stats?.userCurrency || 'USD' });

  const header = (
    <Header>
      <Text size={'md'} fw={650}>
        {t('travel_board', 'Travel Board')}
      </Text>
    </Header>
  );

  const yearPicker = (
    <YearPicker
      label={t('year', 'Year')}
      value={selected}
      onChange={(year) => setSearchParams((previous) => ({ ...Object.fromEntries(previous), year }))}
      options={[
        { value: ALL_YEARS, label: t('all_time', 'All time') },
        ...years.map((year) => ({ value: year, label: year })),
      ]}
    />
  );

  if (isLoading || !stats || !board) {
    return (
      <Container size="xl" px={0} py="sm">
        {header}
        <div className={classes.page}>
          <div className={classes.head}>
            <Skeleton height={28} width={240} />
            {yearPicker}
          </div>
          <Skeleton height={84} radius="lg" />
          <Skeleton height={340} radius="lg" />
        </div>
      </Container>
    );
  }

  const trips = board.tripRows;
  const title = all
    ? t('board_all_title', 'All your travel')
    : t('board_year_title', 'Your {{year}} in travel', { year: selected });
  const firstStart = board.firstTrip ? dayjs(board.firstTrip.startDate) : undefined;
  const lastEnd = trips.length ? dayjs(Math.max(...trips.map((row) => dayjs(row.trip.endDate).valueOf()))) : undefined;
  const subtitle =
    trips.length === 0
      ? undefined
      : all
        ? t('board_all_sub', 'Since {{date}} · {{count}} trips', {
            date: firstStart?.format(monthYearFormat()),
            count: trips.length,
          })
        : t('board_year_sub', '{{count}} trips between {{from}} and {{to}}', {
            count: trips.length,
            from: firstStart?.format(monthDayFormat()),
            to: lastEnd?.format(monthDayFormat()),
          });
  const delta =
    board.previousYearTrips === undefined
      ? undefined
      : stats.totalTrips - board.previousYearTrips === 0
        ? t('board_same_as', 'same as {{year}}', { year: Number(selected) - 1 })
        : t('board_versus', '{{delta}} vs {{year}}', {
            delta: `${stats.totalTrips - board.previousYearTrips > 0 ? '+' : ''}${stats.totalTrips - board.previousYearTrips}`,
            year: Number(selected) - 1,
          });
  const yearDays = all ? 365 : dayjs(`${Number(selected) + 1}-01-01`).diff(`${selected}-01-01`, 'day');
  const countryLabel = (code: string | undefined, name: string) => (code ? countryName(code, i18n.language) : name);

  return (
    <Container size="xl" px={0} py="sm">
      {header}
      <div className={classes.page}>
        <div className={classes.head}>
          <div>
            <h1 className={classes.title}>{title}</h1>
            {subtitle && (
              <Text size="sm" c="dimmed">
                {subtitle}
              </Text>
            )}
          </div>
          {yearPicker}
        </div>

        <section className={`${classes.panel} ${classes.tiles}`} aria-label={t('board_numbers', 'The numbers')}>
          <Tile
            label={t('trips', 'Trips')}
            value={stats.totalTrips}
            note={all ? t('board_over_years', 'over {{count}} years', { count: board.years?.length || 0 }) : delta}
          />
          <Tile
            label={t('board_days_away', 'Days away')}
            value={board.daysAway}
            note={
              all
                ? board.longestTrip > 0 &&
                  t('board_longest_trip', 'longest trip {{count}} days', { count: board.longestTrip })
                : t('board_share_of_year', '{{percent}}% of the year', {
                    percent: Math.round((board.daysAway / yearDays) * 100),
                  })
            }
          />
          <Tile
            label={t('countries', 'Countries')}
            value={board.countries.length}
            note={
              all
                ? board.countries
                    .slice(0, 3)
                    .map((country) => countryLabel(country.code, country.name))
                    .join(', ')
                : board.newCountries
                  ? t('board_new_countries', '{{count}} new', { count: board.newCountries })
                  : undefined
            }
          />
          <Tile
            label={t('board_flown', 'Flown')}
            value={
              <>
                {distance(board.flights.km)}
                <small>{unit}</small>
              </>
            }
            note={
              board.flights.km > 0
                ? t('board_around_earth', '{{times}}× around the Earth', {
                    times: (board.flights.km / EARTH_KM).toLocaleString(i18n.language, { maximumFractionDigits: 1 }),
                  })
                : board.flights.unknown > 0
                  ? t('board_flights_without_airports', '{{count}} flights without airports picked', {
                      count: board.flights.unknown,
                    })
                  : undefined
            }
          />
          <Tile
            label={t('board_spent', 'Spent')}
            value={money(stats.totalExpenseAmount)}
            note={
              stats.isDefaultCurrency
                ? t('board_default_currency', 'In USD: set your currency in your profile')
                : all && trips.length > 0
                  ? t('board_average_trip', 'average {{amount}} a trip', {
                      amount: money(stats.totalExpenseAmount / trips.length),
                    })
                  : stats.numCurrencies > 1
                    ? t('board_converted_from', 'Converted from {{count}} currencies', { count: stats.numCurrencies })
                    : undefined
            }
          />
        </section>

        {trips.length === 0 ? (
          <section className={classes.panel}>
            <div className={classes.empty}>
              {all
                ? t('board_no_trips_ever', 'No trips yet. Plan one from the home page and it shows up here.')
                : t('board_no_trips', 'No trips in {{year}}.', { year: selected })}
            </div>
          </section>
        ) : (
          <>
            <div className={`${classes.wide} ${classes.mapRow}`}>
              <Panel
                title={t('board_where_you_went', 'Where you went')}
                flush
                aside={
                  <span className={classes.legend}>
                    <span>
                      <span className={classes.legendDot} aria-hidden />
                      {t('board_places', '{{count}} places', { count: board.places.length })}
                    </span>
                    <span>
                      <span className={classes.legendLine} aria-hidden />
                      {t('board_flights', '{{count}} flights', {
                        count: board.flights.routes.reduce((sum, route) => sum + route.flights, 0),
                      })}
                    </span>
                  </span>
                }
              >
                <BoardMap
                  routes={board.flights.routes}
                  places={board.places}
                  label={t('board_map_label', 'Map of the places you went and the flights there')}
                  placeLabel={(place) => place.name}
                />
              </Panel>
              <Panel title={t('countries', 'Countries')} aside={board.countries.length || undefined}>
                {board.countries.length === 0 ? (
                  <Text size="sm" c="dimmed">
                    {t('board_no_countries', 'Add destinations to your trips to see the countries here.')}
                  </Text>
                ) : (
                  <RankedBars
                    label={t('countries', 'Countries')}
                    rows={board.countries.map((country) => ({
                      key: country.key,
                      icon: country.code ? (
                        <span className={classes.flag} aria-hidden>
                          {countryFlag(country.code)}
                        </span>
                      ) : undefined,
                      name: countryLabel(country.code, country.name),
                      // Without a stay or a journey, the days in each country are not known
                      figure: country.days ? t('board_days', '{{count}} days', { count: country.days }) : '',
                      value: country.days,
                      sub: [
                        t('board_trip_count', '{{count}} trips', { count: country.trips }),
                        country.places.join(', '),
                      ]
                        .filter(Boolean)
                        .join(' · '),
                    }))}
                  />
                )}
              </Panel>
            </div>

            <div className={`${classes.three} ${classes.chartRow}`}>
              {all ? (
                <Panel title={t('board_trips_each_year', 'Trips each year')}>
                  <Columns
                    label={t('board_trips_each_year', 'Trips each year')}
                    columns={(board.years || []).map((entry) => ({
                      key: String(entry.year),
                      axis: String(entry.year),
                      value: entry.trips,
                      label: t('board_year_column', '{{year}}: {{trips}} trips, {{days}} days away', {
                        year: entry.year,
                        trips: entry.trips,
                        days: entry.days,
                      }),
                    }))}
                  />
                </Panel>
              ) : (
                <Panel title={t('board_days_each_month', 'Days away each month')}>
                  <Columns
                    label={t('board_days_each_month', 'Days away each month')}
                    columns={(board.months || []).map((value, index) => {
                      const month = dayjs(`${selected}-01-01`).month(index);
                      const name = month.format('MMM');
                      return {
                        key: String(index),
                        // Three letters is what fits on a phone, but juin and juil. need four
                        axis: name.slice(0, name.startsWith('jui') ? 4 : 3),
                        value,
                        label: t('board_month_column', '{{month}}: {{count}} days away', {
                          month: month.format('MMMM'),
                          count: value,
                        }),
                      };
                    })}
                  />
                </Panel>
              )}

              <Panel
                title={t('board_how_you_got_there', 'How you got there')}
                aside={
                  board.modes.length > 0 &&
                  t('board_on_the_move', '{{time}} on the move', {
                    time: duration(board.modes.reduce((sum, mode) => sum + mode.minutes, 0)),
                  })
                }
              >
                {board.modes.length === 0 ? (
                  <Text size="sm" c="dimmed">
                    {t('board_no_journeys', 'No flights, trains or drives saved.')}
                  </Text>
                ) : (
                  <RankedBars
                    label={t('board_how_you_got_there', 'How you got there')}
                    rows={board.modes.map((mode) => {
                      // @ts-expect-error not every type has its own icon
                      const Icon = transportationIcons[mode.type] || IconCar;
                      return {
                        key: mode.type,
                        icon: <Icon size={15} stroke={1.6} aria-hidden />,
                        name: t(`transportation_${mode.type}`, mode.type),
                        figure: duration(mode.minutes),
                        value: mode.minutes,
                        sub: [
                          t('board_journeys', '{{count}} journeys', { count: mode.journeys }),
                          mode.longest &&
                            t('board_longest_journey', 'longest {{from}} → {{to}}, {{time}}', {
                              from: mode.longest.from,
                              to: mode.longest.to,
                              time: duration(mode.longest.minutes),
                            }),
                        ]
                          .filter(Boolean)
                          .join(' · '),
                      };
                    })}
                  />
                )}
              </Panel>

              <Panel
                title={t('board_where_you_stayed', 'Where you stayed')}
                aside={board.stays.length > 0 && t('board_nights', '{{count}} nights', { count: stats.totalNights })}
              >
                {board.stays.length === 0 ? (
                  <Text size="sm" c="dimmed">
                    {t('board_no_stays', 'No stays saved.')}
                  </Text>
                ) : (
                  <RankedBars
                    label={t('board_where_you_stayed', 'Where you stayed')}
                    rows={board.stays.map((stay) => {
                      // @ts-expect-error not every type has its own icon
                      const Icon = lodgingIcons[stay.type] || IconBuildingEstate;
                      return {
                        key: stay.type,
                        icon: <Icon size={15} stroke={1.6} aria-hidden />,
                        name: t(`lodging_${stay.type}`, stay.type),
                        figure: t('board_nights', '{{count}} nights', { count: stay.nights }),
                        value: stay.nights,
                        sub: [
                          t('board_stays', '{{count}} stays', { count: stay.stays }),
                          stay.longest &&
                            stay.stays > 1 &&
                            t('board_longest_stay', 'longest {{count}} nights at {{name}}', {
                              count: stay.longest.nights,
                              name: stay.longest.name,
                            }),
                        ]
                          .filter(Boolean)
                          .join(' · '),
                      };
                    })}
                  />
                )}
              </Panel>
            </div>

            <div className={`${classes.wide} ${classes.tripRow}`}>
              <Panel
                title={
                  all
                    ? t('board_all_trips', 'Every trip')
                    : t('board_trips_in', 'Trips in {{year}}', { year: selected })
                }
                aside={trips.length}
                flush
              >
                <ul className={classes.trips}>
                  {trips.map(({ trip, days, cost }) => (
                    <li key={trip.id} className={classes.trip}>
                      <span className={classes.swatch} style={{ background: tripSwatch(trip) }} aria-hidden />
                      <div className={classes.tripName}>
                        <Link to={`/trips/${trip.id}`} className={classes.tripLink}>
                          {trip.name}
                        </Link>
                        <div className={classes.tripMeta}>
                          {[formatTripDates(trip), (trip.destinations || []).map((place) => place.name).join(', ')]
                            .filter(Boolean)
                            .join(' · ')}
                        </div>
                      </div>
                      <span className={classes.tripFigure}>{t('board_days', '{{count}} days', { count: days })}</span>
                      <span className={classes.tripFigure}>
                        {cost !== undefined &&
                          days > 0 &&
                          t('board_per_day', '{{amount}} a day', { amount: money(cost / days) })}
                      </span>
                      <span className={classes.tripCost}>{cost !== undefined ? money(cost) : '—'}</span>
                    </li>
                  ))}
                </ul>
              </Panel>

              <Panel
                title={t('board_spent_on', 'What you spent it on')}
                aside={t('board_in_currency', 'in {{currency}}', { currency: stats.userCurrency })}
              >
                <div className={`${classes.hero} surmai-numbers`}>{money(stats.totalExpenseAmount)}</div>
                {(stats.numCurrencies > 1 || stats.missingRates.length > 0) && (
                  <Text size="xs" c="dimmed" mb="sm">
                    {stats.missingRates.length > 0
                      ? t('board_missing_rates', 'Leaves out {{currencies}}, which have no exchange rate yet', {
                          currencies: stats.missingRates.join(', '),
                        })
                      : t('board_converted_today', '{{count}} currencies converted at the latest rates', {
                          count: stats.numCurrencies,
                        })}
                  </Text>
                )}
                {board.byCategory.length === 0 ? (
                  <Text size="sm" c="dimmed">
                    {t('board_no_expenses', 'No expenses saved.')}
                  </Text>
                ) : (
                  <RankedBars
                    label={t('board_spent_on', 'What you spent it on')}
                    rows={board.byCategory.map((category) => ({
                      key: category.category || 'other',
                      name: t(`expense_category_${category.category || 'other'}`, category.category || 'Other'),
                      figure: money(category.total),
                      value: category.total,
                    }))}
                  />
                )}
              </Panel>
            </div>
          </>
        )}
      </div>
    </Container>
  );
};

export default TravelBoard;
