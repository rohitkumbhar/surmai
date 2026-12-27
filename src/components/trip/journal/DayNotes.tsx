import { ActionIcon, Text } from '@mantine/core';
import { openConfirmModal } from '@mantine/modals';
import { IconPencil, IconTrash } from '@tabler/icons-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useCurrentUser } from '@src/auth/useCurrentUser.ts';
import { NotSyncedBadge } from '@src/components/offline/NotSyncedBadge.tsx';
import classes from '@src/components/trip/journal/Journal.module.css';
import { NoteEditor } from '@src/components/trip/journal/NoteEditor.tsx';

import type { TripJournal } from '@src/components/trip/journal/useTripJournal.ts';
import type { JournalNote, Trip } from '@src/types/trips.ts';

/** What people wrote about one day of the trip, and the box to write in. */
export const DayNotes = ({
  trip,
  day,
  dayName,
  notes,
  journal,
  writing,
  headingId,
  onClose,
}: {
  trip: Trip;
  /** YYYY-MM-DD */
  day: string;
  /** The day as people write it, for screen readers */
  dayName: string;
  notes: JournalNote[];
  journal: TripJournal;
  /** Whether the box for a new note is open */
  writing: boolean;
  /** The heading of the day, which gets the focus once a box or a note is gone */
  headingId: string;
  /** The box for a new note was closed */
  onClose: () => void;
}) => {
  const { t } = useTranslation();
  const { user } = useCurrentUser();
  const [editing, setEditing] = useState<string>();
  const label = t('journal_note_about', 'Your note about {{day}}', { day: dayName });

  const focusDay = () => document.getElementById(headingId)?.focus({ preventScroll: true });

  const askToRemove = (note: JournalNote) =>
    openConfirmModal({
      title: t('journal_delete_title', 'Delete this note?'),
      children: <Text size="sm">{t('journal_delete_desc', 'It is gone for everyone on the trip.')}</Text>,
      labels: { confirm: t('delete', 'Delete'), cancel: t('cancel', 'Cancel') },
      confirmProps: { color: 'red' },
      onConfirm: () => void journal.remove(note.id).then((removed) => removed && focusDay()),
    });

  return (
    <>
      {notes.map((note) => {
        const mine = !!note.author && note.author === user?.id;
        const name = mine ? t('journal_you', 'You') : note.authorName || t('journal_someone', 'Someone');
        const noteLabel = mine
          ? label
          : t('journal_note_by_about', 'Note by {{name}} about {{day}}', { name, day: dayName });
        // A note that belongs to no account is looked after by those who can edit the trip
        const canEdit = mine || (!note.author && !!trip.canUpdate);
        if (editing === note.id) {
          return (
            <NoteEditor
              key={note.id}
              draftKey={note.id}
              text={note.text}
              label={noteLabel}
              onSave={(text) => journal.update(note.id, text)}
              onClose={() => {
                setEditing(undefined);
                focusDay();
              }}
            />
          );
        }
        return (
          <article key={note.id} className={classes.note} aria-label={noteLabel}>
            <div className={classes.noteHead}>
              <span className={classes.author}>{name}</span>
              <NotSyncedBadge tripId={trip.id} recordId={note.id} />
              <span className={classes.actions}>
                {canEdit && (
                  <ActionIcon
                    variant="subtle"
                    color="gray"
                    size="md"
                    aria-label={t('journal_edit', 'Edit note')}
                    onClick={() => setEditing(note.id)}
                  >
                    <IconPencil size={15} />
                  </ActionIcon>
                )}
                {(mine || !!trip.canUpdate) && (
                  <ActionIcon
                    variant="subtle"
                    color="gray"
                    size="md"
                    aria-label={t('journal_delete', 'Delete note')}
                    onClick={() => askToRemove(note)}
                  >
                    <IconTrash size={15} />
                  </ActionIcon>
                )}
              </span>
            </div>
            <p className={classes.text}>{note.text}</p>
          </article>
        );
      })}
      {writing && (
        <NoteEditor
          draftKey={`${trip.id}/${day}`}
          label={label}
          onSave={(text) => journal.add(day, text)}
          onClose={() => {
            onClose();
            focusDay();
          }}
        />
      )}
    </>
  );
};
