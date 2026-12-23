import { ActionIcon, Anchor, Badge, Button, Checkbox, Tooltip } from '@mantine/core';
import { IconCalendarPlus, IconPencil, IconTrash } from '@tabler/icons-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

import { NotSyncedBadge } from '@src/components/offline/NotSyncedBadge.tsx';
import classes from '@src/components/trip/notes/Lists.module.css';
import { entryLink } from '@src/lib/tripLinks.ts';
import { dueState, linkLabel } from '@src/lib/tripLists.ts';

import type { Trip, TripListItem } from '@src/types/trips.ts';

/** One entry: tick it, or plan it when it is an idea, with its details beside it. */
export const ListItemRow = ({
  item,
  trip,
  person,
  planned,
  canEdit,
  canTick,
  onToggle,
  onEdit,
  onDelete,
  onPlan,
}: {
  item: TripListItem;
  trip: Trip;
  /** Who it is for */
  person?: string;
  /** An idea that is on the itinerary */
  planned?: boolean;
  canEdit: boolean;
  /** Someone who may only read the trip can still tick what is theirs */
  canTick: boolean;
  onToggle: (done: boolean) => void;
  onEdit: () => void;
  onDelete: () => void;
  onPlan: () => void;
}) => {
  const { t } = useTranslation();
  const isIdea = item.kind === 'idea';

  // Ticked in the same moment it is tapped; the lists follow a moment later
  const done = !!item.done;
  const [ticked, setTicked] = useState(done);
  const [lastDone, setLastDone] = useState(done);
  if (lastDone !== done) {
    setLastDone(done);
    setTicked(done);
  }

  const due = item.done ? undefined : dueState(item);
  const site = linkLabel(item.link);
  const editLabel = t('list_edit_entry', 'Edit {{name}}', { name: item.name });
  const deleteLabel = t('list_delete_entry', 'Delete {{name}}', { name: item.name });

  const name = (
    <>
      {item.name}
      {!!item.quantity && item.quantity > 0 && <span className={classes.quantity}> × {item.quantity}</span>}
    </>
  );

  return (
    <li className={classes.row} data-done={(!isIdea && ticked) || undefined}>
      <div className={classes.main}>
        {isIdea ? (
          <div className={classes.name}>{name}</div>
        ) : (
          <Checkbox
            className={classes.check}
            classNames={{ body: classes.checkBody, labelWrapper: classes.checkLabel, label: classes.name }}
            label={name}
            checked={ticked}
            disabled={!canTick}
            // Saved as it is ticked, so it does not hold back an app update
            data-saves-itself
            onChange={(event) => {
              setTicked(event.currentTarget.checked);
              onToggle(event.currentTarget.checked);
            }}
          />
        )}
        {item.notes && <div className={classes.notes}>{item.notes}</div>}
      </div>

      <div className={classes.meta}>
        {person && <span>{person}</span>}
        {due && (
          <Badge
            size="sm"
            variant="light"
            tt="none"
            className={classes.due}
            data-soon={(due.soon && !due.overdue) || undefined}
            color={due.overdue ? 'red' : 'gray'}
          >
            {due.overdue
              ? t('list_overdue', 'Overdue: {{date}}', { date: due.day.format('ll') })
              : t('list_due_on', 'Due {{date}}', { date: due.day.format('ll') })}
          </Badge>
        )}
        {site && (
          <Anchor href={item.link} target="_blank" rel="noopener noreferrer" size="xs" fw={600}>
            {site}
          </Anchor>
        )}
        {planned && item.activity && (
          <Anchor component={Link} to={entryLink(trip, item.activity)} size="xs" fw={600}>
            {t('list_planned', 'Planned')}
          </Anchor>
        )}
        <NotSyncedBadge tripId={trip.id} recordId={item.id} />
        {isIdea && !planned && canEdit && (
          <Button size="compact-sm" variant="light" leftSection={<IconCalendarPlus size={14} />} onClick={onPlan}>
            {t('list_plan_it', 'Plan it')}
          </Button>
        )}
      </div>

      {canEdit && (
        <div className={classes.actions}>
          <Tooltip label={t('edit', 'Edit')} openDelay={400}>
            <ActionIcon variant="subtle" color="gray" aria-label={editLabel} onClick={onEdit}>
              <IconPencil size={17} stroke={1.6} />
            </ActionIcon>
          </Tooltip>
          <Tooltip label={t('delete', 'Delete')} openDelay={400}>
            <ActionIcon
              variant="subtle"
              color="gray"
              className={classes.delete}
              aria-label={deleteLabel}
              onClick={onDelete}
            >
              <IconTrash size={17} stroke={1.6} />
            </ActionIcon>
          </Tooltip>
        </div>
      )}
    </li>
  );
};
