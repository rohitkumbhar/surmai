import { ActionIcon, Anchor, Avatar, Badge, Button, Modal, Text, Tooltip } from '@mantine/core';
import { openConfirmModal } from '@mantine/modals';
import { IconFile, IconPencil, IconPlus, IconTrash } from '@tabler/icons-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { PassportForm } from '@src/components/traveller/PassportForm.tsx';
import { PassportLine } from '@src/components/traveller/PassportLine.tsx';
import classes from '@src/components/traveller/Traveller.module.css';
import { getAttachmentUrl } from '@src/lib/api/index.ts';

import type { TravellerPassport, TravellerProfile } from '@src/types/trips.ts';

/**
 * One traveler: who they are and who manages the profile, then their
 * passports, other ID numbers and files. Adding a passport is one click.
 */
export const TravellerRow = ({
  profile,
  isYou = false,
  canEdit,
  canDelete,
  onEdit,
  onDelete,
  onSavePassports,
}: {
  profile: TravellerProfile;
  isYou?: boolean;
  canEdit: boolean;
  canDelete: boolean;
  onEdit: () => void;
  onDelete: () => void;
  /** Saves the profile's whole list of passports */
  onSavePassports: (passports: TravellerPassport[]) => Promise<unknown>;
}) => {
  const { t } = useTranslation();
  const { isMobile, offline } = useSurmaiContext();
  const nameId = useId();
  const [editing, setEditing] = useState<TravellerPassport | 'new' | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  const passports = profile.passports || [];
  const changeable = canEdit && !offline;
  const ids = (profile.additionalFields || []).filter((field) => field.key && field.value);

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

  return (
    <article className={classes.traveller} aria-labelledby={nameId}>
      <Avatar className={classes.avatar} size={30} radius="xl" name={profile.legalName} color="initials" aria-hidden />
      <div className={classes.main}>
        <h3 className={classes.name} id={nameId}>
          {profile.legalName}
          {isYou && (
            <Badge size="sm" variant="light">
              {t('you', 'You')}
            </Badge>
          )}
        </h3>
        <div className={classes.meta}>
          {[
            profile.email,
            (profile.managers || []).length > 0 &&
              t('profile_managed_with', 'Also managed by {{names}}', {
                names: (profile.managers || []).map((manager) => manager.name || manager.email).join(', '),
              }),
          ]
            .filter(Boolean)
            .join(' · ')}
        </div>
      </div>
      <div className={classes.actions}>
        {changeable &&
          (isMobile ? (
            <ActionIcon
              variant="light"
              aria-label={t('add_passport', 'Add passport')}
              aria-describedby={nameId}
              onClick={() => setEditing('new')}
            >
              <IconPlus size={17} stroke={1.6} />
            </ActionIcon>
          ) : (
            <Button
              size="compact-sm"
              variant="light"
              leftSection={<IconPlus size={14} />}
              onClick={() => setEditing('new')}
              aria-describedby={nameId}
            >
              {t('add_passport', 'Add passport')}
            </Button>
          ))}
        {changeable && (
          <Tooltip label={t('edit', 'Edit')} openDelay={400}>
            <ActionIcon
              variant="subtle"
              color="gray"
              aria-label={t('edit', 'Edit')}
              aria-describedby={nameId}
              onClick={onEdit}
            >
              <IconPencil size={17} stroke={1.6} />
            </ActionIcon>
          </Tooltip>
        )}
        {canDelete && !offline && (
          <Tooltip label={t('delete', 'Delete')} openDelay={400}>
            <ActionIcon
              variant="subtle"
              color="gray"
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

      <div className={classes.documents}>
        {passports.length > 0 ? (
          <ul className={classes.passports} aria-label={t('passports', 'Passports')}>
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

        {ids.length > 0 && (
          <dl className={`${classes.ids} surmai-numbers`} aria-label={t('other_ids', 'Other IDs')}>
            {ids.map((field) => (
              <div className={classes.id} key={field.key}>
                <dt>{field.label || field.key}</dt>
                <dd>{field.value}</dd>
              </div>
            ))}
          </dl>
        )}

        {(profile.attachments || []).length > 0 && (
          <div className={classes.files}>
            {(profile.attachments || []).map((file) => (
              <Anchor
                key={file}
                href={getAttachmentUrl(profile, file)}
                target="_blank"
                rel="noopener noreferrer"
                size="xs"
              >
                <IconFile size={13} style={{ verticalAlign: '-2px', marginRight: 3 }} />
                {file}
              </Anchor>
            ))}
          </div>
        )}
      </div>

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
