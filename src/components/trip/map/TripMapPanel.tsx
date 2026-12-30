import { ActionIcon, Anchor, Text, Tooltip, UnstyledButton } from '@mantine/core';
import {
  IconChevronDown,
  IconChevronRight,
  IconLayoutSidebarLeftCollapse,
  IconLayoutSidebarLeftExpand,
  IconMapPinOff,
  IconRoute,
} from '@tabler/icons-react';
import dayjs from 'dayjs';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { useCurrentUser } from '@src/auth/useCurrentUser.ts';
import { showInList } from '@src/components/trip/activities/explorer/mapView.ts';
import { ThingsToDo } from '@src/components/trip/activities/explorer/ThingsToDo.tsx';
import { useBottomSheet } from '@src/components/trip/activities/explorer/useBottomSheet.ts';
import classes from '@src/components/trip/map/TripMap.module.css';
import { entryLink } from '@src/components/trip/map/tripMapData.ts';
import { cruiseTimesAt, kindLabel, missingLabel, unplacedName } from '@src/components/trip/map/tripMapLabels.ts';
import { ENTRY_COLORS, iconForEntry } from '@src/components/trip/map/tripMarkerIcons.ts';
import { monthDayFormat } from '@src/lib/dateLanguage.ts';
import { formatDateTime } from '@src/lib/time.ts';

import type { ExplorerState } from '@src/components/trip/activities/explorer/useExplorerState.ts';
import type { TripMapEntry, TripMapMarker, UnplacedEntry } from '@src/components/trip/map/tripMapData.ts';
import type { RouteItem, TripStop } from '@src/components/trip/map/tripStops.ts';
import type { ExplorePlace } from '@src/lib/api';
import type { ReactNode } from 'react';

const days = (from: string, to?: string) => {
  const [first, last] = [from, to].map((day) => day && dayjs(day).format(monthDayFormat()));
  return last && last !== first ? `${first} – ${last}` : first;
};

const EntryIcon = ({ entry, muted }: { entry: TripMapEntry; muted?: boolean }) => {
  const Icon = muted ? IconMapPinOff : iconForEntry(entry);
  const color = muted ? 'var(--mantine-color-dimmed)' : ENTRY_COLORS[entry.entryType];
  return (
    <span className={classes.icon} style={{ color, background: `color-mix(in srgb, ${color} 13%, transparent)` }}>
      <Icon size={17} />
    </span>
  );
};

const Row = ({ icon, name, children }: { icon: ReactNode; name: ReactNode; children?: ReactNode }) => (
  <>
    {icon}
    <span className={classes.rowText}>
      <span className={classes.rowName}>{name}</span>
      {children && <span className={classes.rowMeta}>{children}</span>}
    </span>
  </>
);

/** The trip from afar: how it gets from one destination to the next. */
const WholeTrip = ({
  tripId,
  route,
  unplaced,
  empty,
  onOpen,
}: {
  tripId: string;
  route: RouteItem[];
  unplaced: UnplacedEntry[];
  empty: boolean;
  onOpen: (stop: TripStop) => void;
}) => {
  const { t } = useTranslation();
  const { user } = useCurrentUser();

  /** What happens at a stop: when a cruise is there, and how many activities, or that nothing is planned yet */
  const planned = (stop: TripStop): string[] => {
    const count = stop.entries.filter((entry) => entry.entryType === 'activity').length;
    const cruise = cruiseTimesAt(t, stop, user);
    if (!count && cruise.length === 0) {
      return [t('plan_nothing_planned', 'Nothing planned yet')];
    }
    return [...cruise, ...(count ? [t('plan_activities', '{{count}} planned', { count })] : [])];
  };
  const staying = ({ stay, entries }: TripStop) => {
    if (!stay) {
      return undefined;
    }
    const names = new Set(entries.filter((entry) => entry.entryType === 'lodging').map((entry) => entry.name));
    return [days(stay.from, stay.to), ...names].join(' · ');
  };

  return (
    <>
      {route.length > 0 && (
        <section>
          <h3 className={classes.heading}>{t('trip_map_route', 'Route')}</h3>
          <ul className={classes.rows} data-testid="trip-map-route">
            {route.map((item) => {
              if (item.type === 'journey') {
                const { journey } = item;
                return (
                  <li key={`journey-${journey.id}`} className={classes.row}>
                    <Row
                      icon={<EntryIcon entry={journey} />}
                      name={
                        <Anchor component={Link} to={entryLink(tripId, journey)} inherit c="inherit">
                          {journey.name}
                        </Anchor>
                      }
                    >
                      {journey.startTime ? formatDateTime(journey.startTime, user) : kindLabel(t, journey)}
                    </Row>
                  </li>
                );
              }
              const { stop } = item;
              const number = <span className={classes.number}>{stop.number}</span>;
              return (
                <li key={`stop-${stop.number}`} className={classes.row}>
                  {stop.position ? (
                    <UnstyledButton className={classes.rowButton} onClick={() => onOpen(stop)}>
                      <Row icon={number} name={stop.destination.name}>
                        {staying(stop) && <span>{staying(stop)}</span>}
                        {planned(stop).map((line, index) => (
                          <span key={`${index}-${line}`}>{line}</span>
                        ))}
                      </Row>
                      <IconChevronRight size={17} color="var(--mantine-color-dimmed)" aria-hidden />
                    </UnstyledButton>
                  ) : (
                    <Row icon={number} name={stop.destination.name}>
                      {t('trip_map_missing_place', 'No place with coordinates')}
                    </Row>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {unplaced.length > 0 && (
        <section data-testid="trip-map-unplaced">
          <h3 className={classes.heading}>{t('trip_map_not_on_map', 'Not on the map')}</h3>
          <Text size="xs" c="dimmed">
            {t(
              'trip_map_not_on_map_desc',
              'These entries have no place with coordinates. Pick a place, airport or destination when editing them to show them here.'
            )}
          </Text>
          <ul className={classes.rows}>
            {unplaced.map((entry, index) => (
              // A cruise can call at the same port twice, so the place in the list tells its rows apart
              <li key={`${entry.id}-${entry.missing}-${index}`} className={classes.row}>
                <Row
                  icon={<EntryIcon entry={entry} muted />}
                  name={
                    <Anchor component={Link} to={entryLink(tripId, entry)} inherit c="inherit">
                      {unplacedName(t, entry)}
                    </Anchor>
                  }
                >
                  {kindLabel(t, entry)} · {missingLabel(t, entry)}
                </Row>
              </li>
            ))}
          </ul>
        </section>
      )}

      {empty && (
        <Text size="sm" c="dimmed" mt="md">
          {t('trip_map_empty', 'Add transportation, lodging or activities to see them on the map.')}
        </Text>
      )}
    </>
  );
};

/** What is planned at a destination. */
const PlannedHere = ({
  stop,
  picked,
  startOpen,
  onPick,
}: {
  stop: TripStop;
  picked?: string;
  startOpen: boolean;
  onPick: (entry: TripMapMarker) => void;
}) => {
  const { t } = useTranslation();
  const { user } = useCurrentUser();
  const [open, setOpen] = useState(startOpen);
  const label = t('trip_map_in_your_plan', 'In your plan');

  if (stop.entries.length === 0) {
    return (
      <section>
        <h3 className={classes.heading}>{label}</h3>
        <Text size="sm" c="dimmed">
          {t('plan_nothing_planned', 'Nothing planned yet')}
        </Text>
      </section>
    );
  }
  return (
    <section>
      <h3 className={classes.heading}>
        <UnstyledButton className={classes.fold} aria-expanded={open} onClick={() => setOpen(!open)}>
          {label}
          <span className={classes.count}>{stop.entries.length}</span>
          <IconChevronDown size={14} aria-hidden />
        </UnstyledButton>
      </h3>
      {open && (
        <ul className={classes.rows} data-testid="trip-map-planned">
          {stop.entries.map((entry) => (
            <li key={entry.key} className={classes.row}>
              <UnstyledButton
                className={classes.rowButton}
                aria-pressed={picked === entry.key}
                onClick={() => onPick(entry)}
              >
                <Row icon={<EntryIcon entry={entry} />} name={entry.name}>
                  {entry.startTime &&
                    (entry.entryType === 'lodging'
                      ? days(entry.startTime, entry.endTime)
                      : formatDateTime(entry.startTime, user))}
                </Row>
              </UnstyledButton>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};

/**
 * The list beside the map, or the sheet over the bottom of it on a phone: the
 * whole trip, or one destination with what is planned and what there is to do.
 */
export const TripMapPanel = ({
  tripId,
  stops,
  route,
  unplaced,
  empty,
  open,
  explorer,
  pickedEntry,
  onOpen,
  onPickEntry,
}: {
  tripId: string;
  stops: TripStop[];
  route: RouteItem[];
  unplaced: UnplacedEntry[];
  /** Nothing is booked or planned yet */
  empty: boolean;
  /** The destination that is open, or none for the whole trip */
  open?: TripStop;
  /** Missing where people cannot add to the trip, or there is nothing to ask */
  explorer?: ExplorerState;
  pickedEntry?: string;
  onOpen: (stop?: TripStop) => void;
  onPickEntry: (entry: Pick<TripMapMarker, 'key'>) => void;
}) => {
  const { t } = useTranslation();
  const { isMobile } = useSurmaiContext();
  const [shown, setShown] = useState(true);
  const panel = useRef<HTMLDivElement>(null);
  const sheet = useBottomSheet(panel);
  const chips = useRef<HTMLDivElement>(null);

  // The chip of the open destination may be far along the row
  const openNumber = open?.number;
  useEffect(() => {
    const chip = chips.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (chip) {
      showInList(chip);
    }
  }, [openNumber]);

  // The map has to show for something to be seen on it
  const showMap = () => {
    if (sheet.size === 'full') {
      sheet.goTo('half');
    }
  };

  const pickPlace = (place: ExplorePlace) => {
    showMap();
    const entryId = explorer!.plannedAs.get(place.id);
    if (entryId) {
      onPickEntry({ key: `${entryId}-place` });
    } else {
      explorer!.select(place, 'list');
    }
  };

  if (!shown && !isMobile) {
    return (
      <Tooltip label={t('trip_map_show_list', 'Show the list')} position="right">
        <ActionIcon
          className={classes.reopen}
          size={34}
          variant="default"
          onClick={() => setShown(true)}
          aria-label={t('trip_map_show_list', 'Show the list')}
        >
          <IconLayoutSidebarLeftExpand size={18} />
        </ActionIcon>
      </Tooltip>
    );
  }

  return (
    <div ref={panel} className={classes.panel} data-explorer-panel>
      <div className={classes.sheetHeader} {...sheet.dragProps}>
        <UnstyledButton
          className={classes.grabber}
          aria-expanded={sheet.size === 'full'}
          aria-label={
            sheet.size === 'full'
              ? t('explorer_sheet_less', 'Show more map')
              : t('explorer_sheet_more', 'Show more results')
          }
          onClick={sheet.toggle}
        />
        <div className={classes.top}>
          <div
            ref={chips}
            className={classes.chips}
            data-list
            role="group"
            aria-label={t('trip_map_part', 'Part of the trip to show')}
          >
            <UnstyledButton className={classes.chip} aria-pressed={!open} onClick={() => onOpen()}>
              <IconRoute size={16} aria-hidden />
              {t('trip_map_whole_trip', 'Whole trip')}
            </UnstyledButton>
            {stops
              .filter((stop) => stop.position)
              .map((stop) => (
                <UnstyledButton
                  key={stop.number}
                  className={classes.chip}
                  aria-pressed={stop === open}
                  onClick={() => onOpen(stop)}
                >
                  <span className={classes.chipNumber} aria-hidden>
                    {stop.number}
                  </span>
                  {stop.destination.name}
                </UnstyledButton>
              ))}
          </div>
          {!isMobile && (
            <ActionIcon
              variant="subtle"
              color="gray"
              onClick={() => setShown(false)}
              aria-label={t('trip_map_hide_list', 'Hide the list')}
            >
              <IconLayoutSidebarLeftCollapse size={18} />
            </ActionIcon>
          )}
        </div>
      </div>

      {/* Each part starts at its top */}
      <div key={openNumber ?? 'trip'} className={classes.body} data-list>
        {open ? (
          <>
            <PlannedHere
              stop={open}
              picked={pickedEntry}
              // On a phone there is room for one of the two
              startOpen={!isMobile || !explorer}
              onPick={(entry) => {
                showMap();
                onPickEntry(entry);
              }}
            />
            {explorer && (
              <section>
                <h3 className={classes.heading}>{t('plan_things_to_do', 'Things to do')}</h3>
                <ThingsToDo state={explorer} onSelect={pickPlace} />
              </section>
            )}
          </>
        ) : (
          <WholeTrip tripId={tripId} route={route} unplaced={unplaced} empty={empty} onOpen={onOpen} />
        )}
      </div>
    </div>
  );
};
