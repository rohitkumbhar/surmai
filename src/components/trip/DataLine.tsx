import { ActionIcon, Menu, rem, Text, Tooltip } from '@mantine/core';
import { IconCopy, IconDots, IconLink, IconPencil, IconTrash } from '@tabler/icons-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';

import { NotSyncedBadge } from '@src/components/offline/NotSyncedBadge.tsx';
import classes from '@src/components/trip/DataLine.module.css';

import type { Trip } from '@src/types/trips.ts';
import type { ReactNode } from 'react';

export type EntryTone = 'primary' | 'grape' | 'teal';

export type EntryField = {
  label: string;
  value?: ReactNode;
};

/**
 * One booking or activity as a row: what it is, when, its reference fields,
 * and its actions in plain sight. On a phone the columns fold under the title.
 * Empty fields show a dash, so the columns of the rows above and below line up.
 */
export const DataLine = ({
  children,
  onEdit,
  onDelete,
  onDuplicate,
  trip,
  recordId,
  link = undefined,
  icon,
  tone = 'primary',
  typeLabel,
  title,
  meta,
  when,
  whenMeta,
  fields = [],
  details,
}: {
  trip: Trip;
  /** Marks the line while its changes are on this device only */
  recordId?: string;
  link: string | undefined;
  /** Modals and other content that is not part of the row */
  children?: ReactNode;
  onEdit?: () => void;
  onDelete?: () => void;
  onDuplicate?: () => void;
  icon: ReactNode;
  tone?: EntryTone;
  /** What kind of entry it is, for the icon's tooltip and screen readers */
  typeLabel: string;
  title: ReactNode;
  meta?: ReactNode;
  when?: ReactNode;
  whenMeta?: ReactNode;
  fields?: EntryField[];
  /** Travelers, notes and files, under the row */
  details?: ReactNode;
}) => {
  const { t } = useTranslation();
  const titleId = useId();
  const canChange = trip.canUpdate !== false;

  return (
    <article className={classes.entry} aria-labelledby={titleId}>
      {children}
      <Tooltip label={typeLabel} openDelay={400}>
        <div className={classes.icon} data-tone={tone}>
          {icon}
        </div>
      </Tooltip>
      <div className={classes.main}>
        <div className={classes.title} id={titleId}>
          <span className={classes.typeLabel}>{typeLabel}: </span>
          <span>{title}</span>
        </div>
        {meta && <div className={classes.meta}>{meta}</div>}
        {recordId && <NotSyncedBadge tripId={trip.id} recordId={recordId} />}
      </div>
      <div className={`${classes.when} surmai-numbers`}>
        {when && <div className={classes.whenMain}>{when}</div>}
        {whenMeta && <div className={classes.meta}>{whenMeta}</div>}
      </div>
      <dl className={`${classes.fields} surmai-numbers`}>
        {fields.map((field) => {
          const empty = field.value === undefined || field.value === null || field.value === '';
          return (
            <div key={field.label} className={classes.field} data-empty={empty || undefined}>
              <dt>{field.label}</dt>
              <dd>
                {empty ? (
                  <Text span c="dimmed" aria-label={t('not_set', 'Not set')}>
                    —
                  </Text>
                ) : (
                  field.value
                )}
              </dd>
            </div>
          );
        })}
      </dl>
      <div className={classes.actions}>
        {onEdit && canChange && (
          <Tooltip label={t('edit', 'Edit')} openDelay={400}>
            <ActionIcon
              variant="subtle"
              color="gray"
              onClick={onEdit}
              aria-label={t('edit', 'Edit')}
              aria-describedby={titleId}
            >
              <IconPencil size={17} stroke={1.6} />
            </ActionIcon>
          </Tooltip>
        )}
        {onDelete && canChange && (
          <Tooltip label={t('delete', 'Delete')} openDelay={400}>
            <ActionIcon
              variant="subtle"
              color="gray"
              className={classes.delete}
              onClick={onDelete}
              aria-label={t('delete', 'Delete')}
              aria-describedby={titleId}
            >
              <IconTrash size={17} stroke={1.6} />
            </ActionIcon>
          </Tooltip>
        )}
        {(link || (onDuplicate && canChange)) && (
          <Menu position="bottom-end">
            <Menu.Target>
              <ActionIcon variant="subtle" color="gray" aria-label={t('more', 'More')} aria-describedby={titleId}>
                <IconDots size={17} stroke={1.6} />
              </ActionIcon>
            </Menu.Target>
            <Menu.Dropdown>
              {onDuplicate && canChange && (
                <Menu.Item
                  onClick={onDuplicate}
                  leftSection={<IconCopy style={{ width: rem(16), height: rem(16) }} stroke={1.5} />}
                >
                  {t('duplicate', 'Duplicate')}
                </Menu.Item>
              )}
              {link && (
                <Menu.Item
                  component="a"
                  href={link}
                  target="_blank"
                  rel="noopener noreferrer"
                  leftSection={<IconLink style={{ width: rem(16), height: rem(16) }} stroke={1.5} />}
                >
                  {t('view_link', 'View Link')}
                </Menu.Item>
              )}
            </Menu.Dropdown>
          </Menu>
        )}
      </div>
      {details && <div className={classes.details}>{details}</div>}
    </article>
  );
};

/** Notes under a row, kept to their line breaks. */
export const EntryNotes = ({ notes }: { notes?: string }) =>
  notes && notes.trim() !== '' ? <p className={classes.notes}>{notes}</p> : null;
