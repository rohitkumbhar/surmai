import { ActionIcon, Button, Progress, Text, Tooltip } from '@mantine/core';
import { IconInfoSquare, IconMapPin, IconPhoto, IconPlus } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { useTranslation } from 'react-i18next';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { useCurrentUser } from '@src/auth/useCurrentUser.ts';
import classes from '@src/components/trip/basic/BasicInfo.module.css';
import { CollaboratorButton } from '@src/components/trip/basic/collaborators/CollaboratorCard.tsx';
import { PendingInvitationChip } from '@src/components/trip/basic/collaborators/PendingInvitationChip.tsx';
import { TravellerCard } from '@src/components/trip/basic/TravellerCard.tsx';
import { openCollaborators, openEditTrip, openPhotoAlbums } from '@src/components/trip/basic/tripActions.ts';
import { defaultCurrency, formatCost } from '@src/components/trip/expenses/helper.ts';
import { useTripExpenses } from '@src/components/trip/expenses/useTripExpenses.ts';
import { useSavedAlbums, useTripAlbums } from '@src/components/trip/photos/useTripPhotos.ts';
import { SectionItem } from '@src/components/trip/Section.tsx';
import { listCollaborators, listTravellerProfiles, listTripInvitations } from '@src/lib/api';
import { getMapsUrl } from '@src/lib/places.ts';
import { calculateTimezoneDifference, getFormatTimeString } from '@src/lib/time.ts';

import type { User } from '@src/types/auth.ts';
import type { Place, Trip } from '@src/types/trips.ts';
import type { ReactNode } from 'react';

const Cell = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className={classes.cell}>
    <div className={classes.label}>{label}</div>
    {children}
  </div>
);

/** The time where a place is, and how far that is from the user's own. */
const LocalTime = ({ destination }: { destination: Place }) => {
  const { t } = useTranslation();
  const { user } = useCurrentUser();
  if (!destination.timezone) return null;
  let now;
  try {
    now = dayjs().tz(destination.timezone);
  } catch {
    return null;
  }
  // Negative when the place is ahead of the user
  const hours = -calculateTimezoneDifference(user, destination.timezone);
  const offset =
    hours === 0
      ? t('tz_same_as_you', 'same time as you')
      : hours > 0
        ? t('tz_ahead_of_you', '{{hours}} h ahead of you', { hours: Math.abs(hours) })
        : t('tz_behind_you', '{{hours}} h behind you', { hours: Math.abs(hours) });
  return (
    <Text size="xs" c="dimmed" className="surmai-numbers">
      {t('tz_local_time', '{{time}} local', { time: now.format(getFormatTimeString(user)) })} · {offset}
    </Text>
  );
};

/**
 * What the trip is: where it goes, its budget, who is going and who plans it,
 * in one strip. The links in it open the right form directly.
 */
export const BasicInfo = ({ trip, refetch }: { trip: Trip; refetch: () => void }) => {
  const { t } = useTranslation();
  const { user } = useCurrentUser();
  const { isMobile, offline, photosEnabled } = useSurmaiContext();
  const canEdit = !!trip.canUpdate && !offline;
  const context = { trip, t, isMobile, refetch };

  const { data: collaborators } = useQuery<User[]>({
    queryKey: ['listCollaborators', trip.id],
    queryFn: () => listCollaborators({ tripId: trip.id }),
  });

  // Only who may edit the trip sees them, and they are not saved for offline use
  const { data: invitations } = useQuery({
    queryKey: ['listTripInvitations', trip.id],
    queryFn: () => listTripInvitations(trip.id),
    enabled: canEdit,
  });
  const pendingInvitations = (canEdit && invitations) || [];

  // Their names only: whether the photos can be had is for the itinerary to say
  const { data: tripAlbums, isError: albumsFailed } = useTripAlbums(trip.id);
  const { data: savedAlbums } = useSavedAlbums(trip.id);
  const albumNames = offline ? savedAlbums : tripAlbums?.map((album) => album.name);

  const { data: allTravellerProfiles } = useQuery({
    queryKey: ['traveller_profiles'],
    queryFn: listTravellerProfiles,
  });

  const tripTravellerProfiles = (allTravellerProfiles || []).filter((p) => trip.travellers?.includes(p.id));
  const {
    totalConverted: totalExpenses,
    missingRates,
    summaryUnavailable,
    pendingExpenseChanges,
  } = useTripExpenses({ trip });

  const budget = trip.budget?.value && trip.budget.value > 0 ? trip.budget : undefined;
  const currency = defaultCurrency(trip, user);
  const budgetPercentage = budget ? (totalExpenses / budget.value) * 100 : 0;

  const addLink = (label: string, onClick: () => void) =>
    canEdit && (
      <Button
        variant="subtle"
        size="compact-sm"
        leftSection={<IconPlus size={14} />}
        onClick={onClick}
        ml={-8}
        classNames={{ root: classes.link, label: classes.linkLabel }}
      >
        {label}
      </Button>
    );

  return (
    <SectionItem
      value="basic_info"
      icon={<IconInfoSquare size={18} stroke={1.6} />}
      title={t('trip_basic_information', 'Basic Information')}
    >
      {trip.description && <Text className={classes.description}>{trip.description}</Text>}
      <div className={classes.strip} data-photos={photosEnabled || undefined}>
        <Cell label={t('trip_destinations', 'Destinations')}>
          <div className={classes.list}>
            {(trip.destinations || []).map((destination) => (
              <div key={destination.id} className={classes.destination}>
                <div className={classes.place}>
                  <Text span fw={600} size="sm">
                    {destination.name}
                  </Text>{' '}
                  <Text span size="xs" c="dimmed">
                    {[destination.stateName, destination.countryName].filter(Boolean).join(', ')}
                  </Text>
                  <Tooltip label={t('open_in_maps', 'Open in maps')}>
                    <ActionIcon
                      component="a"
                      href={getMapsUrl(user, destination)}
                      target="_blank"
                      rel="noopener noreferrer"
                      variant="subtle"
                      size="md"
                      aria-label={t('open_in_maps', 'Open in maps')}
                    >
                      <IconMapPin size={14} />
                    </ActionIcon>
                  </Tooltip>
                </div>
                <LocalTime destination={destination} />
              </div>
            ))}
          </div>
        </Cell>

        <Cell label={t('budget', 'Budget')}>
          {budget ? (
            <>
              <Text size="sm" fw={650} className="surmai-numbers">
                {formatCost({ value: totalExpenses, currency })}{' '}
                <Text span size="sm" c="dimmed" fw={500}>
                  {t('budget_of', 'of {{budget}}', {
                    budget: formatCost({ value: budget.value, currency }),
                  })}
                </Text>
              </Text>
              <Progress
                value={Math.min(budgetPercentage, 100)}
                color={budgetPercentage > 100 ? 'red' : undefined}
                size="sm"
                my={6}
                aria-label={t('budget_percent_spent', '{{ percentage }}% spent', {
                  percentage: budgetPercentage.toFixed(0),
                })}
              />
              <Text size="xs" c="dimmed" className="surmai-numbers">
                {budgetPercentage > 100
                  ? t('budget_over', '{{amount}} over', {
                      amount: formatCost({ value: totalExpenses - budget.value, currency }),
                    })
                  : t('budget_left', '{{amount}} left', {
                      amount: formatCost({ value: budget.value - totalExpenses, currency }),
                    })}
                {` · ${t('budget_percent_spent', '{{ percentage }}% spent', { percentage: budgetPercentage.toFixed(0) })}`}
              </Text>
              {summaryUnavailable && (
                <Text size="xs" c="dimmed" mt={4}>
                  {t(
                    'expenses_totals_unavailable',
                    'Expense totals are not available right now. They will show again once Surmai can reach the server.'
                  )}
                </Text>
              )}
              {!summaryUnavailable && pendingExpenseChanges > 0 && (
                <Text size="xs" c="dimmed" mt={4}>
                  {t(
                    'expenses_totals_pending',
                    "These totals are from your server and don't include {{count}} expense changes saved on this device. They update once the changes are synced.",
                    { count: pendingExpenseChanges }
                  )}
                </Text>
              )}
              {missingRates.length > 0 && (
                <Text size="xs" c="dimmed" mt={4}>
                  {t(
                    'expenses_missing_rates',
                    'There is no exchange rate for {{currencies}}, so expenses in it are left out of the totals in {{currency}}.',
                    { currencies: missingRates.join(', '), currency }
                  )}
                </Text>
              )}
            </>
          ) : (
            <>
              <Text size="sm" c="dimmed">
                {t('no_budget_set', 'No budget set')}
              </Text>
              {addLink(t('budget_set', 'Set a budget'), () => openEditTrip(context))}
            </>
          )}
        </Cell>

        <Cell label={t('trip_travellers', 'Travelers')}>
          {tripTravellerProfiles.length > 0 ? (
            <div className={classes.chips}>
              {tripTravellerProfiles.map((profile) => (
                <TravellerCard key={profile.id} profile={profile} tripEnd={trip.endDate} />
              ))}
            </div>
          ) : (
            <Text size="sm" c="dimmed">
              {(trip.travellers?.length || 0) > 0
                ? t('travellers_no_access', 'Assigned, but their profiles are not shared with you')
                : t('travellers_none', 'Nobody assigned')}
            </Text>
          )}
          {addLink(t('travellers_assign', 'Assign travelers'), () => openEditTrip(context))}
        </Cell>

        <Cell label={t('trip_collaborators', 'Collaborators')}>
          {(collaborators && collaborators.length > 0) || pendingInvitations.length > 0 ? (
            <div className={classes.chips}>
              {(collaborators || []).map((person) => (
                <CollaboratorButton key={person.id} user={person} trip={trip} onSave={() => refetch()} />
              ))}
              {pendingInvitations.map((invitation) => (
                <PendingInvitationChip key={invitation.id} tripId={trip.id} invitation={invitation} />
              ))}
            </div>
          ) : (
            <Text size="sm" c="dimmed">
              {t('no_collaborators', 'No collaborators assigned to this trip.')}
            </Text>
          )}
          {addLink(t('collaborators_invite', 'Invite'), () => openCollaborators(context))}
        </Cell>

        {photosEnabled && (
          <Cell label={t('photo_album', 'Photo album')}>
            {albumNames && albumNames.length > 0 ? (
              <ul className={classes.albums} aria-label={t('albums_on_trip', 'Albums on this trip')}>
                {albumNames.map((name, index) => (
                  <li key={`${index}-${name}`}>
                    <IconPhoto size={16} stroke={1.6} aria-hidden />
                    <Text span size="sm" fw={600}>
                      {name}
                    </Text>
                  </li>
                ))}
              </ul>
            ) : (
              <Text size="sm" c="dimmed">
                {albumsFailed
                  ? t('albums_failed', 'The albums of this trip could not be loaded.')
                  : albumNames
                    ? t('no_album', 'No Immich album yet')
                    : '\u00a0'}
              </Text>
            )}
            {/* Holds its place until it is known which of the two it says */}
            <div style={{ visibility: albumNames || albumsFailed ? undefined : 'hidden' }}>
              {addLink(
                albumNames?.length ? t('album_change', 'Add or remove') : t('album_add_first', 'Add an album'),
                () => openPhotoAlbums(context)
              )}
            </div>
          </Cell>
        )}
      </div>
    </SectionItem>
  );
};
