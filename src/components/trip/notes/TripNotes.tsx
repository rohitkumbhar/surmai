import { ActionIcon, Button, Text } from '@mantine/core';
import { IconNotes, IconPencil } from '@tabler/icons-react';
import { lazy, Suspense, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { NotSyncedBadge } from '@src/components/offline/NotSyncedBadge.tsx';
import styles from '@src/components/trip/notes/TripNotes.module.css';
import { SectionItem } from '@src/components/trip/Section.tsx';
import { saveTripNotes } from '@src/lib/api';
import { cleanNotes } from '@src/lib/noteHtml.ts';
import { showSaveErrorNotification, showSaveSuccessNotification } from '@src/lib/notifications.tsx';

import type { Trip } from '@src/types/trips.ts';

const NotesEditor = lazy(() => import('@src/components/trip/notes/NotesEditor.tsx'));

/** The free-form part of the Notes tab. */
export const TripNotes = ({
  value,
  trip,
  refetch,
  onEdit,
}: {
  value: string;
  trip: Trip;
  refetch: () => void;
  /** The notes are about to be edited, so the section should be open */
  onEdit: () => void;
}) => {
  const { t } = useTranslation();
  const { isMobile } = useSurmaiContext();
  const [editing, setEditing] = useState(false);
  const editLabel = trip.notes ? t('edit_notes', 'Edit notes') : t('start_notes', 'Add Notes');
  const edit = () => {
    onEdit();
    setEditing(true);
  };

  const save = async (contents: string) => {
    try {
      await saveTripNotes(trip.id, contents);
    } catch (error) {
      // What was written stays in the editor
      showSaveErrorNotification({ error, title: t('trip_notes_save_failed', 'Unable to save the notes') });
      return;
    }
    refetch();
    setEditing(false);
    showSaveSuccessNotification({
      title: t('trip_updated', 'Trip Updated'),
      message: t('trip_notes_saved', 'Trip notes saved'),
    });
  };

  return (
    <SectionItem
      value={value}
      icon={<IconNotes size={18} stroke={1.6} />}
      title={t('trip_notes_section', 'Trip notes')}
      actions={
        <>
          <NotSyncedBadge tripId={trip.id} recordId={trip.id} />
          {trip.canUpdate &&
            !editing &&
            (isMobile ? (
              <ActionIcon size="lg" variant="subtle" aria-label={editLabel} onClick={edit}>
                <IconPencil size={18} stroke={1.6} />
              </ActionIcon>
            ) : (
              <Button size="compact-sm" variant="light" leftSection={<IconPencil size={15} />} onClick={edit}>
                {editLabel}
              </Button>
            ))}
        </>
      }
    >
      <div className={styles.body}>
        {editing ? (
          <Suspense fallback={<div>{t('loading', 'Loading...')}</div>}>
            <NotesEditor notes={trip.notes || ''} onSave={save} />
          </Suspense>
        ) : trip.notes ? (
          <div className={styles.tiptap} dangerouslySetInnerHTML={{ __html: cleanNotes(trip.notes) }} />
        ) : (
          <Text size="sm" c="dimmed">
            {t('trip_notes_empty', 'Anything that has no place of its own: door codes, tips from friends, how to get around.')}
          </Text>
        )}
      </div>
    </SectionItem>
  );
};
