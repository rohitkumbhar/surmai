import { Button, Card, Text } from '@mantine/core';
import { IconBed, IconChecklist, IconCircleCheck, IconId, IconPlaneDeparture, IconRoute } from '@tabler/icons-react';
import dayjs from 'dayjs';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { useCurrentUser } from '@src/auth/useCurrentUser.ts';
import classes from '@src/components/home/Home.module.css';
import { addLink, entryLink, listsLink, travellerLink } from '@src/lib/tripLinks.ts';

import type { TodoItem } from '@src/lib/agenda.ts';
import type { Trip } from '@src/types/trips.ts';
import type { ReactNode } from 'react';

type ListTodo = Extract<TodoItem, { kind: 'list_item' }>;

const Row = ({
  icon,
  warn,
  title,
  detail,
  fix,
}: {
  icon: ReactNode;
  warn?: boolean;
  title: string;
  detail?: string;
  /** Where to go to sort it out, with the button's text */
  fix?: { to: string; label: string };
}) => (
  <div className={classes.row}>
    <div className={`${classes.icon} ${warn ? classes.warn : ''}`}>{icon}</div>
    <div className={classes.rowText}>
      <Text fw={600} size="sm">
        {title}
      </Text>
      {detail && (
        <Text size="xs" c="dimmed">
          {detail}
        </Text>
      )}
    </div>
    {fix && (
      <Button component={Link} to={fix.to} size="compact-sm" variant="default">
        {fix.label}
      </Button>
    )}
  </div>
);

/** A to-do from the trip's own list that is due. */
export const ListTodoRow = ({ trip, todo }: { trip: Trip; todo: ListTodo }) => {
  const { t } = useTranslation();
  const date = todo.day.format('ll');
  return (
    <Row
      warn={todo.overdue}
      icon={<IconChecklist size={18} stroke={1.6} />}
      title={todo.item.name}
      detail={todo.overdue ? t('list_overdue', 'Overdue: {{date}}', { date }) : t('list_due_on', 'Due {{date}}', { date })}
      fix={{ to: listsLink(trip), label: t('todo_fix_open_list', 'Open list') }}
    />
  );
};

/** What is still to sort out before a trip, worked out from what is saved. */
export const BeforeYouGoCard = ({ trip, todos }: { trip: Trip; todos: TodoItem[] }) => {
  const { t } = useTranslation();
  const { offline } = useSurmaiContext();
  const { user } = useCurrentUser();
  const canEdit = trip.canUpdate !== false && !offline;

  const rows = todos.map((todo, index) => {
    switch (todo.kind) {
      case 'passport_expired':
        return (
          <Row
            key={index}
            warn
            icon={<IconId size={18} stroke={1.6} />}
            title={t('todo_passport_expired', "{{name}}'s passport expires {{date}}", {
              name: todo.traveller.legalName,
              date: todo.expiry.format('ll'),
            })}
            detail={t('todo_passport_expired_detail', 'Before this trip ends')}
            fix={{ to: travellerLink(todo.traveller, user?.email), label: t('todo_fix_update', 'Update') }}
          />
        );
      case 'passport_expiring':
        return (
          <Row
            key={index}
            warn
            icon={<IconId size={18} stroke={1.6} />}
            title={t('todo_passport_expired', "{{name}}'s passport expires {{date}}", {
              name: todo.traveller.legalName,
              date: todo.expiry.format('ll'),
            })}
            detail={t('todo_passport_expiring_detail', 'Within 6 months of coming back, which some countries refuse')}
            fix={{ to: travellerLink(todo.traveller, user?.email), label: t('todo_fix_update', 'Update') }}
          />
        );
      case 'nights_without_lodging':
        return (
          <Row
            key={index}
            warn
            icon={<IconBed size={18} stroke={1.6} />}
            title={t('todo_nights_without_lodging', '{{count}} nights without lodging', { count: todo.nights })}
            detail={
              todo.nights === 1
                ? todo.from.format('ddd, ll')
                : `${todo.from.format('ddd, ll')} – ${todo.to.format('ddd, ll')}`
            }
            fix={
              canEdit
                ? {
                    to: addLink(trip, 'lodging', {
                      type: 'hotel',
                      from: todo.from.format('YYYY-MM-DD'),
                      to: todo.to.add(1, 'day').format('YYYY-MM-DD'),
                    }),
                    label: t('todo_fix_add_stay', 'Add stay'),
                  }
                : undefined
            }
          />
        );
      case 'missing_confirmation':
        return (
          <Row
            key={index}
            icon={<IconPlaneDeparture size={18} stroke={1.6} />}
            title={t('todo_missing_confirmation', '{{name}} has no confirmation code', {
              name:
                todo.transportation.metadata?.flightNumber ||
                `${todo.transportation.origin} → ${todo.transportation.destination}`,
            })}
            detail={dayjs(todo.transportation.departureTime).format('ddd, ll')}
            fix={
              canEdit
                ? { to: entryLink(trip, todo.transportation.id), label: t('todo_fix_add_code', 'Add code') }
                : undefined
            }
          />
        );
      case 'no_transportation':
        return (
          <Row
            key={index}
            icon={<IconRoute size={18} stroke={1.6} />}
            title={t('todo_no_transportation', 'No travel booked yet')}
            detail={t('todo_no_transportation_detail', 'Add flights, trains or a car to get there')}
            fix={
              canEdit
                ? {
                    to: addLink(trip, 'transportation', {
                      type: 'flight',
                      from: dayjs(trip.startDate).format('YYYY-MM-DD'),
                    }),
                    label: t('todo_fix_add_flight', 'Add flight'),
                  }
                : undefined
            }
          />
        );
      case 'list_item':
        return <ListTodoRow key={todo.item.id} trip={trip} todo={todo} />;
    }
    return null;
  });

  return (
    <Card withBorder component="section" aria-label={t('before_trip', 'Before {{name}}', { name: trip.name })}>
      <Text className={classes.cardTitle} mb={4} truncate>
        <Link to={`/trips/${trip.id}`} style={{ color: 'inherit', textDecoration: 'none' }}>
          {t('before_trip', 'Before {{name}}', { name: trip.name })}
        </Link>
      </Text>
      {rows.length > 0 ? (
        rows
      ) : (
        <Row
          icon={<IconCircleCheck size={18} stroke={1.6} />}
          title={t('todo_all_set', 'All set')}
          detail={t('todo_all_set_detail', 'Lodging covers every night and the bookings have their codes.')}
        />
      )}
    </Card>
  );
};
