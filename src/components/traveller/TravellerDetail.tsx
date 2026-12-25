import { ActionIcon, Anchor, Avatar, Badge, Button, Modal, Text, Tooltip } from '@mantine/core';
import { openConfirmModal } from '@mantine/modals';
import { IconPencil, IconPlus, IconTrash, IconX } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { OtherIds } from '@src/components/traveller/OtherIds.tsx';
import { PassportForm } from '@src/components/traveller/PassportForm.tsx';
import { PassportLine } from '@src/components/traveller/PassportLine.tsx';
import classes from '@src/components/traveller/Traveller.module.css';
import { TravellerFiles } from '@src/components/traveller/TravellerFiles.tsx';
import { listAllTrips } from '@src/lib/api/index.ts';
import { useTripPhaseLabel } from '@src/lib/hooks/useTripPhaseLabel.ts';
import { formatTripDates } from '@src/lib/tripPhase.ts';

import type { TravellerPassport, TravellerProfile, TravellerProfileManager, Trip } from '@src/types/trips.ts';

/** The trips a traveler is on, newest first, from the list the jump box also reads. */
const TravellerTrips = ({ profile }: { profile: TravellerProfile }) => {
  const { t } = useTranslation();
  const { offline } = useSurmaiContext();
  const phaseLabel = useTripPhaseLabel();
  const { data: trips } = useQuery<Trip[]>({
    queryKey: ['all_trips_meta'],
    queryFn: listAllTrips,
    enabled: !offline,
  });
  if (!trips) return null;
  const theirs = trips.filter((trip) => trip.travellers?.includes(profile.id));

  return (
    <section className={classes.section} aria-label={t('trips', 'Trips')}>
      <Text className={classes.label}>{t('trips', 'Trips')}</Text>
      {theirs.length === 0 ? (
        <Text size="xs" c="dimmed">
          {t('traveller_no_trips', 'Not on any trip yet. Assign travelers from a trip’s Basic Information.')}
        </Text>
      ) : (
        <ul className={classes.trips}>
          {theirs.map((trip) => (
            <li key={trip.id} className={`${classes.trip} surmai-numbers`}>
              <Anchor component={Link} to={`/trips/${trip.id}`} fw={600} size="sm">
                {trip.name}
              </Anchor>
              <Text span size="xs" c="dimmed">
                {formatTripDates(trip)} · {phaseLabel(trip)}
              </Text>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};

/**
 * One traveler, open: who they are and who manages the profile, then their
 * passports, other ID numbers, files and trips. Adding a passport is one click.
 */
export const TravellerDetail = ({
  profile,
  isYou = false,
  canEdit,
  canDelete,
  onEdit,
  onDelete,
  onSavePassports,
  onRemoveManager,
}: {
  profile: TravellerProfile;
  isYou?: boolean;
  canEdit: boolean;
  canDelete: boolean;
  onEdit: () => void;
  onDelete: () => void;
  /** Saves the profile's whole list of passports */
  onSavePassports: (passports: TravellerPassport[]) => Promise<unknown>;
  /** Only for the profile's owner */
  onRemoveManager?: (manager: TravellerProfileManager) => void;
}) => {
  const { t } = useTranslation();
  const { isMobile, offline } = useSurmaiContext();
  const nameId = useId();
  const [editing, setEditing] = useState<TravellerPassport | 'new' | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  const passports = profile.passports || [];
  const changeable = canEdit && !offline;
  const ids = (profile.additionalFields || []).filter((field) => field.key && field.value);
  const managers = profile.managers || [];

  const save = (next: TravellerPassport[]) => {
    setSaving(true);
    return onSavePassports(next)
      .then(() => setEditing(undefined))
      .finally(() => setSaving(false));
  };

  const removePassport = (passport: TravellerPassport) =>
    openConfirmModal({
      title: t('delete_passport', 'Delete passport'),
      confirmProps: { color: 'red' },
      children: (
        <Text size="sm">
          {t('delete_passport_confirm', 'Delete the passport ending {{end}} from {{name}}’s profile?', {
            end: passport.number.slice(-4),
            name: profile.legalName,
          })}
        </Text>
      ),
      labels: { confirm: t('delete', 'Delete'), cancel: t('cancel', 'Cancel') },
      onConfirm: () => save(passports.filter((entry) => entry.id !== passport.id)),
    });

  const removeManager = (manager: TravellerProfileManager) =>
    openConfirmModal({
      title: t('remove_manager', 'Remove manager'),
      confirmProps: { color: 'red' },
      children: (
        <Text size="sm">
          {t(
            'remove_manager_confirm',
            '{{manager}} will no longer see or change {{name}}’s passports, IDs and files.',
            { manager: manager.name || manager.email, name: profile.legalName }
          )}
        </Text>
      ),
      labels: { confirm: t('remove', 'Remove'), cancel: t('cancel', 'Cancel') },
      onConfirm: () => onRemoveManager?.(manager),
    });

  return (
    <article className={classes.detail} aria-labelledby={nameId}>
      <header className={classes.detailHead}>
        <Avatar size={40} radius="xl" name={profile.legalName} color="initials" aria-hidden />
        <div className={classes.main}>
          <h2 className={classes.detailName} id={nameId}>
            {profile.legalName}
            {isYou && (
              <Badge size="sm" variant="light">
                {t('you', 'You')}
              </Badge>
            )}
          </h2>
          <div className={classes.meta}>{profile.email}</div>
        </div>
        <div className={classes.detailActions}>
          {changeable && (
            <Tooltip label={t('edit', 'Edit')} openDelay={400}>
              <ActionIcon variant="default" aria-label={t('edit', 'Edit')} aria-describedby={nameId} onClick={onEdit}>
                <IconPencil size={17} stroke={1.6} />
              </ActionIcon>
            </Tooltip>
          )}
          {canDelete && !offline && (
            <Tooltip label={t('delete', 'Delete')} openDelay={400}>
              <ActionIcon
                variant="default"
                className={classes.delete}
                aria-label={t('delete', 'Delete')}
                aria-describedby={nameId}
                onClick={onDelete}
              >
                <IconTrash size={17} stroke={1.6} />
              </ActionIcon>
            </Tooltip>
          )}
        </div>
      </header>

      <section className={classes.section} aria-label={t('passports', 'Passports')}>
        <div className={classes.sectionHead}>
          <Text className={classes.label}>{t('passports', 'Passports')}</Text>
          <span className={classes.grow} />
          {changeable && (
            <Button
              size="compact-sm"
              variant="light"
              leftSection={<IconPlus size={14} />}
              onClick={() => setEditing('new')}
            >
              {t('add_passport', 'Add passport')}
            </Button>
          )}
        </div>
        {passports.length > 0 ? (
          <ul className={classes.passports}>
            {passports.map((passport) => (
              <PassportLine
                key={passport.id}
                passport={passport}
                onEdit={changeable ? () => setEditing(passport) : undefined}
                onDelete={changeable ? () => removePassport(passport) : undefined}
              />
            ))}
          </ul>
        ) : (
          <Text size="xs" c="dimmed">
            {t('no_passport_yet', 'No passport saved yet.')}
          </Text>
        )}
      </section>

      {ids.length > 0 && (
        <section className={classes.section} aria-label={t('other_ids', 'Other IDs')}>
          <Text className={classes.label}>{t('other_ids', 'Other IDs')}</Text>
          <OtherIds fields={ids} />
        </section>
      )}

      {(profile.attachments || []).length > 0 && (
        <section className={classes.section} aria-label={t('attachments', 'Attachments')}>
          <Text className={classes.label}>{t('attachments', 'Attachments')}</Text>
          <TravellerFiles profile={profile} />
        </section>
      )}

      {managers.length > 0 && (
        <section className={classes.section} aria-label={t('managers', 'Managers')}>
          <Text className={classes.label}>{t('managers', 'Managers')}</Text>
          <ul className={classes.managers}>
            {managers.map((manager) => (
              <li key={manager.id}>
                <Text size="sm" span>
                  {manager.name ? `${manager.name} (${manager.email})` : manager.email}
                </Text>
                {onRemoveManager && !offline && (
                  <Tooltip label={t('remove_manager', 'Remove manager')} openDelay={400}>
                    <ActionIcon
                      size="sm"
                      variant="subtle"
                      color="gray"
                      aria-label={t('remove_manager_name', 'Remove {{name}} as a manager', {
                        name: manager.name || manager.email,
                      })}
                      onClick={() => removeManager(manager)}
                    >
                      <IconX size={14} />
                    </ActionIcon>
                  </Tooltip>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <TravellerTrips profile={profile} />

      <Modal
        opened={editing !== undefined}
        onClose={() => setEditing(undefined)}
        title={
          editing === 'new'
            ? t('add_passport_for', 'Add a passport for {{name}}', { name: profile.legalName })
            : t('edit_passport', 'Edit passport')
        }
        fullScreen={isMobile}
      >
        {editing !== undefined && (
          <PassportForm
            passport={editing === 'new' ? undefined : editing}
            saving={saving}
            onCancel={() => setEditing(undefined)}
            onSubmit={(passport) =>
              save(
                editing === 'new'
                  ? [...passports, passport]
                  : passports.map((entry) => (entry.id === passport.id ? passport : entry))
              )
            }
          />
        )}
      </Modal>
    </article>
  );
};
