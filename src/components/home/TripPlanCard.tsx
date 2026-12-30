import { Button, Text } from '@mantine/core';
import {
  IconBed,
  IconCar,
  IconChevronRight,
  IconEPassport,
  IconPlane,
  IconPlus,
  IconTicket,
  IconTrain,
  IconUsers,
  IconWallet,
} from '@tabler/icons-react';
import dayjs from 'dayjs';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { useCurrentUser } from '@src/auth/useCurrentUser.ts';
import { ListTodoRow } from '@src/components/home/BeforeYouGoCard.tsx';
import classes from '@src/components/home/Home.module.css';
import { openEditTrip } from '@src/components/trip/basic/tripActions.ts';
import { defaultCurrency, formatCost } from '@src/components/trip/expenses/helper.ts';
import { exploreLink } from '@src/components/trip/map/tripStops.ts';
import { cruiseOnNight, stayOnNight, tripTodos } from '@src/lib/agenda.ts';
import { travelPassport } from '@src/lib/passports.ts';
import { tripSwatch } from '@src/lib/tripCover.ts';
import { addLink, myTravelInfoLink, travellerLink } from '@src/lib/tripLinks.ts';
import { formatTripDates, tripDays, tripPhase } from '@src/lib/tripPhase.ts';

import type { TripEntries } from '@src/lib/agenda.ts';
import type { TravellerProfile, Trip } from '@src/types/trips.ts';
import type { ReactNode } from 'react';

// More than these would push the trips off the first screen
const SHOWN_TODOS = 3;

const day = (value: dayjs.Dayjs) => value.format('YYYY-MM-DD');

const Tile = ({
  icon,
  title,
  status,
  warn,
  done,
  children,
}: {
  icon: ReactNode;
  title: string;
  status: ReactNode;
  warn?: boolean;
  done?: boolean;
  children?: ReactNode;
}) => (
  <div className={classes.tile}>
    <div className={classes.tileHead}>
      <div className={`${classes.icon} ${warn ? classes.warn : ''} ${done ? classes.done : ''}`}>{icon}</div>
      <div className={classes.rowText}>
        <Text fw={600} size="sm">
          {title}
        </Text>
        <Text size="xs" c={warn ? undefined : 'dimmed'} className={warn ? classes.warnText : undefined}>
          {status}
        </Text>
      </div>
    </div>
    {children && <div className={classes.tileActions}>{children}</div>}
  </div>
);

const AddButton = ({ to, icon, children }: { to: string; icon?: ReactNode; children: ReactNode }) => (
  <Button component={Link} to={to} size="compact-sm" variant="light" leftSection={icon || <IconPlus size={14} />}>
    {children}
  </Button>
);

/**
 * The next trip as a plan: what is booked, what is still open, and a button
 * that opens the right form for each gap, already filled in with the dates.
 */
export const TripPlanCard = ({
  trip,
  entries,
  travellers: loadedTravellers,
  hasOwnProfile,
  refetch,
}: {
  trip: Trip;
  entries?: TripEntries;
  /** The travelers assigned to the trip whose profiles this person may see, once loaded */
  travellers?: TravellerProfile[];
  /** Whether the person has a traveler profile of their own */
  hasOwnProfile: boolean;
  refetch: () => void;
}) => {
  const { t } = useTranslation();
  const { isMobile, offline, placesExplorerEnabled } = useSurmaiContext();
  const { user } = useCurrentUser();
  const canEdit = trip.canUpdate !== false && !offline;
  const travellers = loadedTravellers || [];
  const phase = tripPhase(trip);
  const days = tripDays(trip);
  const nights = days.slice(0, -1);
  const loaded = !!entries?.transportations && !!entries.lodgings && !!entries.activities;
  const transportations = entries?.transportations || [];
  const lodgings = entries?.lodgings || [];
  const activities = entries?.activities || [];
  const todos = entries ? tripTodos(entries, travellers) : [];

  const listTodos = todos.flatMap((todo) => (todo.kind === 'list_item' ? [todo] : []));

  // A night aboard a cruise is covered; other overnight journeys count as they did
  const covered = nights.map((night) => !!stayOnNight(lodgings, night) || !!cruiseOnNight(transportations, night));
  const coveredCount = covered.filter(Boolean).length;
  const gap = todos.find((todo) => todo.kind === 'nights_without_lodging');
  const passports = todos.filter((todo) => todo.kind === 'passport_expired' || todo.kind === 'passport_expiring');
  // Only a passport with an expiry date has been checked
  const assigned = trip.travellers?.length || 0;
  const unchecked = travellers.filter((traveller) => !travelPassport(traveller.passports));
  const passportsOk =
    hasOwnProfile && assigned > 0 && travellers.length >= assigned && unchecked.length === 0 && passports.length === 0;
  const passportTravellers = [
    ...passports.flatMap((todo) => ('traveller' in todo ? [todo.traveller] : [])),
    ...unchecked,
  ];

  const start = day(dayjs(trip.startDate));
  const lodgingRange = gap
    ? { from: day(gap.from), to: day(gap.to.add(1, 'day')) }
    : { from: start, to: day(dayjs(trip.endDate)) };

  const ready = [
    transportations.length > 0,
    nights.length === 0 || coveredCount === nights.length,
    activities.length > 0,
    !!trip.budget?.value,
    (trip.travellers?.length || 0) > 0,
    passportsOk,
  ].filter(Boolean).length;

  const destinations = (trip.destinations || []).map((d) => d.name).join(', ');
  const daysUntil = phase.phase === 'upcoming' ? phase.daysUntil : 0;

  return (
    <section className={classes.plan} aria-labelledby="next-trip-title">
      <header className={classes.planHead}>
        <div className={classes.swatch} style={{ background: tripSwatch(trip) }} aria-hidden />
        <div className={classes.rowText}>
          <div className={classes.cardTitle}>{t('next_trip', 'Next trip')}</div>
          <Text component="h2" id="next-trip-title" fw={700} size="lg" className={classes.planName}>
            {trip.name}
          </Text>
          <Text size="xs" c="dimmed" className="surmai-numbers">
            {[
              formatTripDates(trip),
              nights.length > 0 ? t('trip_nights', '{{count}} nights', { count: nights.length }) : undefined,
              destinations,
            ]
              .filter(Boolean)
              .join(' · ')}
          </Text>
        </div>
        <div className={`${classes.planCount} surmai-numbers`}>
          <div className={classes.big}>
            {daysUntil} <span>{t('countdown_days', 'days')}</span>
          </div>
          <Text size="xs" c="dimmed">
            {loaded && t('plan_ready', '{{ready}} of {{total}} ready', { ready, total: 6 })}
          </Text>
        </div>
        <Button
          component={Link}
          to={`/trips/${trip.id}`}
          variant="default"
          size="sm"
          rightSection={<IconChevronRight size={14} />}
        >
          {t('open_trip', 'Open trip')}
        </Button>
      </header>

      <div className={classes.tiles}>
        <Tile
          icon={<IconPlane size={17} stroke={1.6} />}
          title={t('plan_getting_there', 'Getting there')}
          warn={loaded && transportations.length === 0}
          done={transportations.length > 0}
          status={
            !loaded
              ? '…'
              : transportations.length === 0
                ? t('todo_no_transportation', 'No travel booked yet')
                : t('plan_bookings', '{{count}} booked', { count: transportations.length })
          }
        >
          {canEdit && (
            <>
              <AddButton
                to={addLink(trip, 'transportation', { type: 'flight', from: start })}
                icon={<IconPlane size={14} />}
              >
                {t('transportation_flight', 'Flight')}
              </AddButton>
              <AddButton
                to={addLink(trip, 'transportation', { type: 'train', from: start })}
                icon={<IconTrain size={14} />}
              >
                {t('transportation_train', 'Train')}
              </AddButton>
              <AddButton
                to={addLink(trip, 'transportation', { type: 'car', from: start })}
                icon={<IconCar size={14} />}
              >
                {t('transportation_car_taxi', 'Car')}
              </AddButton>
            </>
          )}
        </Tile>

        <Tile
          icon={<IconBed size={17} stroke={1.6} />}
          title={t('plan_places_to_stay', 'Places to stay')}
          warn={loaded && coveredCount < nights.length}
          done={loaded && nights.length > 0 && coveredCount === nights.length}
          status={
            !loaded
              ? '…'
              : t('plan_nights_covered', '{{covered}} of {{nights}} nights covered', {
                  covered: coveredCount,
                  nights: nights.length,
                })
          }
        >
          {nights.length > 0 && (
            <div className={classes.nights} aria-hidden>
              {covered.map((isCovered, index) => (
                <span key={index} data-covered={isCovered || undefined} />
              ))}
            </div>
          )}
          {canEdit && (
            <>
              <AddButton to={addLink(trip, 'lodging', { type: 'hotel', ...lodgingRange })}>
                {t('lodging_hotel', 'Hotel')}
              </AddButton>
              <AddButton to={addLink(trip, 'lodging', { type: 'vacation_rental', ...lodgingRange })}>
                {t('lodging_vacation_rental', 'Rental')}
              </AddButton>
            </>
          )}
        </Tile>

        <Tile
          icon={<IconTicket size={17} stroke={1.6} />}
          title={t('plan_things_to_do', 'Things to do')}
          done={activities.length > 0}
          status={
            !loaded
              ? '…'
              : activities.length === 0
                ? t('plan_nothing_planned', 'Nothing planned yet')
                : t('plan_activities', '{{count}} planned', { count: activities.length })
          }
        >
          {canEdit && (
            <AddButton to={addLink(trip, 'activity', { from: start })}>{t('activity_label', 'Activity')}</AddButton>
          )}
          {canEdit && placesExplorerEnabled && !offline && (
            <Button component={Link} to={exploreLink(trip)} size="compact-sm" variant="subtle">
              {t('activity_explore', 'Explore things to do')}
            </Button>
          )}
        </Tile>

        <Tile
          icon={<IconWallet size={17} stroke={1.6} />}
          title={t('budget', 'Budget')}
          done={!!trip.budget?.value}
          status={
            trip.budget?.value
              ? formatCost({ value: trip.budget.value, currency: defaultCurrency(trip, user) })
              : t('no_budget_set', 'No budget set')
          }
        >
          {canEdit && !trip.budget?.value && (
            <Button
              size="compact-sm"
              variant="light"
              leftSection={<IconPlus size={14} />}
              onClick={() => openEditTrip({ trip, t, isMobile, refetch })}
            >
              {t('budget_set', 'Set a budget')}
            </Button>
          )}
        </Tile>

        <Tile
          icon={<IconUsers size={17} stroke={1.6} />}
          title={t('plan_who_is_going', 'Who is going')}
          done={(trip.travellers?.length || 0) > 0}
          status={
            travellers.length > 0
              ? travellers.map((traveller) => traveller.legalName).join(', ')
              : (trip.travellers?.length || 0) > 0
                ? t('plan_travellers_count', '{{count}} travelers', { count: trip.travellers?.length })
                : t('travellers_none', 'Nobody assigned')
          }
        >
          {canEdit && (trip.travellers?.length || 0) === 0 && (
            <Button
              size="compact-sm"
              variant="light"
              leftSection={<IconPlus size={14} />}
              onClick={() => openEditTrip({ trip, t, isMobile, refetch })}
            >
              {t('travellers_assign', 'Assign travelers')}
            </Button>
          )}
        </Tile>

        <Tile
          icon={<IconEPassport size={17} stroke={1.6} />}
          title={t('plan_documents', 'Documents')}
          warn={passports.length > 0 || !hasOwnProfile}
          done={passportsOk}
          status={
            passports.length > 0
              ? passports
                  .map((todo) =>
                    'traveller' in todo
                      ? t('todo_passport_expired', "{{name}}'s passport expires {{date}}", {
                          name: todo.traveller.legalName,
                          date: todo.expiry.format('ll'),
                        })
                      : ''
                  )
                  .join(' · ')
              : !hasOwnProfile
                ? t('plan_no_profile', 'No traveler profile for you, so no passport check')
                : assigned === 0
                  ? t('plan_passports_nobody', 'Assign travelers to check their passports')
                  : unchecked.length > 0
                    ? t('plan_passports_missing', 'No passport with an expiry date for {{names}}', {
                        names: unchecked.map((traveller) => traveller.legalName).join(', '),
                      })
                    : passportsOk
                      ? t('plan_passports_ok', 'Passports valid for the trip')
                      : loadedTravellers
                        ? t('plan_passports_hidden', 'Some travelers’ passports are not shared with you')
                        : '…'
          }
        >
          {(!hasOwnProfile || passportTravellers.length > 0) && !offline && (
            <AddButton
              to={
                hasOwnProfile && passportTravellers.length > 0
                  ? travellerLink(passportTravellers[0], user?.email)
                  : myTravelInfoLink
              }
            >
              {hasOwnProfile ? t('plan_update_profile', 'Update profile') : t('plan_add_profile', 'Add my profile')}
            </AddButton>
          )}
        </Tile>
      </div>

      {listTodos.length > 0 && (
        <div className={classes.planTodos} role="group" aria-label={t('plan_todos_due', 'To-dos due soon')}>
          {listTodos.slice(0, SHOWN_TODOS).map((todo) => (
            <ListTodoRow key={todo.item.id} trip={trip} todo={todo} />
          ))}
          {listTodos.length > SHOWN_TODOS && (
            <Text size="xs" c="dimmed" pb="xs">
              {t('plan_todos_more', 'And {{more}} more due soon', { more: listTodos.length - SHOWN_TODOS })}
            </Text>
          )}
        </div>
      )}
    </section>
  );
};
