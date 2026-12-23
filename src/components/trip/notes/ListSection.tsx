import { ActionIcon, Button, Modal, TextInput } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { notifications } from '@mantine/notifications';
import { IconBulb, IconChecklist, IconCopy, IconLuggage, IconPlus } from '@tabler/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { useCurrentUser } from '@src/auth/useCurrentUser.ts';
import { refreshTrips } from '@src/components/offline/refreshTrips.ts';
import { GenericActivityForm } from '@src/components/trip/activities/GenericActivityForm.tsx';
import { CopyPackingModal } from '@src/components/trip/notes/CopyPackingModal.tsx';
import { ListItemForm } from '@src/components/trip/notes/ListItemForm.tsx';
import { ListItemRow } from '@src/components/trip/notes/ListItemRow.tsx';
import classes from '@src/components/trip/notes/Lists.module.css';
import { SectionItem } from '@src/components/trip/Section.tsx';
import { readEntry } from '@src/lib/tripLists.ts';

import type { TripLists } from '@src/components/trip/notes/useTripLists.ts';
import type { Activity, ListKind, TravellerProfile, Trip, TripListItem } from '@src/types/trips.ts';
import type { FormEvent } from 'react';

const ICONS = { todo: IconChecklist, packing: IconLuggage, idea: IconBulb };

const EVERYTHING = 'all';
const SHARED = 'shared';

/** One of the trip's lists: its entries, and a box to add the next one. */
export const ListSection = ({
  kind,
  trip,
  lists,
  travellers,
  activityIds,
  onUsed,
}: {
  kind: ListKind;
  trip: Trip;
  lists: TripLists;
  travellers: TravellerProfile[];
  /** The trip's activities, once loaded, to tell which ideas are planned */
  activityIds?: Set<string>;
  /** Something was added or removed, so the list should stay open */
  onUsed: () => void;
}) => {
  const { t } = useTranslation();
  const { isMobile } = useSurmaiContext();
  const { user } = useCurrentUser();
  const queryClient = useQueryClient();
  const canEdit = !!trip.canUpdate;
  const Icon = ICONS[kind];

  const [typed, setTyped] = useState('');
  const [editingId, setEditingId] = useState<string>();
  const [planning, setPlanning] = useState<TripListItem>();
  const [filter, setFilter] = useState(EVERYTHING);
  const [copyOpened, copyModal] = useDisclosure(false);

  const items = (lists.items || []).filter((item) => item.kind === kind);
  const isPlanned = (item: TripListItem) => !!item.activity && (!activityIds || activityIds.has(item.activity));
  const isDone = (item: TripListItem) => (kind === 'idea' ? isPlanned(item) : !!item.done);
  // The server checks the same: the entry names the profile with the user's email
  const isMine = (item: TripListItem) =>
    !!user?.email &&
    travellers.some(
      ({ id, email }) => id === item.traveller && email?.toLowerCase() === user.email.toLowerCase()
    );
  const doneCount = items.filter(isDone).length;

  const travellerName = (id: string | undefined) =>
    id
      ? travellers.find((traveller) => traveller.id === id)?.legalName || t('list_other_traveller', 'Another traveler')
      : undefined;

  const text = {
    todo: {
      title: t('list_todo', 'To-do'),
      add: t('list_add_todo', 'Add a to-do'),
      example: t('list_add_todo_example', 'Renew the travel insurance'),
      progress: t('list_progress_done', '{{done}} of {{total}} done', { done: doneCount, total: items.length }),
    },
    packing: {
      title: t('list_packing', 'Packing'),
      add: t('list_add_packing', 'Add something to pack'),
      example: t('list_add_packing_example', 'T-shirts x5'),
      progress: t('list_progress_packed', '{{done}} of {{total}} packed', { done: doneCount, total: items.length }),
    },
    idea: {
      title: t('list_ideas', 'Ideas'),
      add: t('list_add_idea', 'Add an idea'),
      example: t('list_add_idea_example', 'Tile museum, or paste a link'),
      progress: t('list_progress_planned', '{{done}} of {{total}} planned', { done: doneCount, total: items.length }),
    },
  }[kind];

  // Everyone's own list, when things are packed by person
  const owners = [...new Set(items.map((item) => item.traveller || SHARED))];
  const people =
    kind === 'packing' && travellers.length > 0 && items.length > 0
      ? [
          ...travellers.map((traveller) => traveller.id),
          ...owners.filter((id) => id !== SHARED && !travellers.some((traveller) => traveller.id === id)),
          SHARED,
        ]
      : [];
  const activeFilter = people.includes(filter) ? filter : EVERYTHING;
  const belongsTo = (person: string) => (item: TripListItem) => (item.traveller || SHARED) === person;
  const shown = activeFilter === EVERYTHING ? items : items.filter(belongsTo(activeFilter));
  const personName = (person: string) => (person === SHARED ? t('list_shared', 'Shared') : travellerName(person));

  const add = async (event: FormEvent) => {
    event.preventDefault();
    const entry = readEntry(kind, typed);
    if (!entry.name) return;
    // Emptied before it is saved, so that a second Enter does not add it again
    setTyped('');
    onUsed();
    const traveller = activeFilter === EVERYTHING || activeFilter === SHARED ? undefined : activeFilter;
    const saved = await lists.add({ ...entry, kind, ...(traveller && { traveller }) });
    if (!saved) setTyped((current) => current || typed);
  };

  const remove = async (item: TripListItem) => {
    onUsed();
    if (!(await lists.remove(item.id))) return;
    const { name, done, quantity, traveller, due, link, notes, activity, position } = item;
    const id = `list-item-deleted-${item.id}`;
    notifications.show({
      id,
      withBorder: true,
      withCloseButton: true,
      closeButtonProps: { 'aria-label': t('close', 'Close') },
      autoClose: 8000,
      message: (
        <div className={classes.undo}>
          <span>{t('list_entry_deleted', '{{name}} was deleted', { name })}</span>
          <Button
            size="compact-sm"
            variant="light"
            onClick={() => {
              notifications.hide(id);
              void lists.add({ kind, name, done, quantity, traveller, due, link, notes, activity, position });
            }}
          >
            {t('undo', 'Undo')}
          </Button>
        </div>
      ),
    });
  };

  return (
    <SectionItem
      value={kind}
      icon={<Icon size={18} stroke={1.6} />}
      title={text.title}
      count={!lists.items ? undefined : items.length > 0 ? text.progress : t('list_empty', 'Nothing yet')}
      loading={!lists.items}
      actions={
        kind === 'packing' &&
        canEdit &&
        (isMobile ? (
          <ActionIcon
            size="lg"
            variant="subtle"
            aria-label={t('list_copy_from_trip', 'Copy from another trip')}
            onClick={copyModal.open}
          >
            <IconCopy size={18} stroke={1.6} />
          </ActionIcon>
        ) : (
          <Button
            size="compact-sm"
            variant="subtle"
            leftSection={<IconCopy size={15} stroke={1.6} />}
            onClick={copyModal.open}
          >
            {t('list_copy_from_trip', 'Copy from another trip')}
          </Button>
        ))
      }
    >
      {people.length > 0 && (
        <div className={classes.people} role="group" aria-label={t('list_show_for', 'Show what is for')}>
          {[EVERYTHING, ...people].map((person) => {
            const theirs = person === EVERYTHING ? items : items.filter(belongsTo(person));
            return (
              <Button
                key={person}
                size="compact-sm"
                variant={person === activeFilter ? 'light' : 'subtle'}
                aria-pressed={person === activeFilter}
                onClick={() => setFilter(person)}
              >
                {person === EVERYTHING ? t('list_everything', 'Everything') : personName(person)}
                <span className={`${classes.personCount} surmai-numbers`}>
                  {theirs.filter(isDone).length}/{theirs.length}
                </span>
              </Button>
            );
          })}
        </div>
      )}

      {shown.length > 0 && (
        <ul className={classes.rows} aria-label={text.title}>
          {shown.map((item) =>
            editingId === item.id && canEdit ? (
              <li key={item.id}>
                <ListItemForm
                  item={item}
                  travellers={travellers}
                  travellerName={travellerName}
                  onCancel={() => setEditingId(undefined)}
                  onSave={async (values) => {
                    const saved = await lists.update(item.id, values);
                    if (saved) setEditingId((current) => (current === item.id ? undefined : current));
                    return saved;
                  }}
                />
              </li>
            ) : (
              <ListItemRow
                key={item.id}
                item={item}
                trip={trip}
                // Said once by the filter when it is on
                person={activeFilter === EVERYTHING ? travellerName(item.traveller) : undefined}
                planned={isPlanned(item)}
                canEdit={canEdit}
                canTick={canEdit || isMine(item)}
                onToggle={(done) => void lists.update(item.id, { done })}
                onEdit={() => setEditingId(item.id)}
                onDelete={() => void remove(item)}
                onPlan={() => setPlanning(item)}
              />
            )
          )}
        </ul>
      )}

      {canEdit && (
        <form className={classes.add} onSubmit={add}>
          <TextInput
            className={classes.addField}
            size="sm"
            aria-label={text.add}
            placeholder={`${text.add}: ${text.example}`}
            maxLength={500}
            enterKeyHint="done"
            autoComplete="off"
            value={typed}
            onChange={(event) => setTyped(event.currentTarget.value)}
          />
          <Button type="submit" size="sm" variant="light" leftSection={<IconPlus size={15} />}>
            {t('add', 'Add')}
          </Button>
        </form>
      )}

      {kind === 'packing' && canEdit && (
        <CopyPackingModal trip={trip} lists={lists} opened={copyOpened} onClose={copyModal.close} />
      )}

      {kind === 'idea' && (
        <Modal
          opened={!!planning}
          onClose={() => setPlanning(undefined)}
          title={t('activity_add_new', 'Add Activity')}
          size="xl"
          fullScreen={isMobile}
        >
          {planning && (
            <GenericActivityForm
              trip={trip}
              activity={{ name: planning.name, description: planning.notes, link: planning.link } as unknown as Activity}
              tripTravellers={travellers}
              onCancel={() => setPlanning(undefined)}
              onSuccess={async (activity) => {
                setPlanning(undefined);
                if (activity) await lists.update(planning.id, { activity: activity.id });
                await refreshTrips(queryClient, [trip.id]);
              }}
            />
          )}
        </Modal>
      )}
    </SectionItem>
  );
};
