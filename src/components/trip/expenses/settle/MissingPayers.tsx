import { Alert, Button, Group, Select, Text } from '@mantine/core';
import dayjs from 'dayjs';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import classes from '@src/components/trip/expenses/settle/SettleUp.module.css';

import type { Settlement } from '@src/components/trip/expenses/settle/useSettleUp.ts';
import type { TravellerProfile, Trip } from '@src/types/trips.ts';

const FIRST = 10;

/** The expenses the report leaves out because nobody knows who paid, and a way to say so. */
export const MissingPayers = ({
  trip,
  settlement,
  tripTravellers,
  saving,
  saved,
  onSave,
}: {
  trip: Trip;
  settlement: Settlement;
  tripTravellers: TravellerProfile[];
  saving: boolean;
  saved: number;
  onSave: () => void;
}) => {
  const { t } = useTranslation();
  const [opened, setOpened] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const { missing, chosen, setChosen, format } = settlement;
  const people = tripTravellers.map((traveller) => ({ value: traveller.id, label: traveller.legalName }));

  if (missing.length === 0) {
    return saved > 0 ? (
      <Text size="sm" c="green" fw={600} role="status" mt="sm">
        {t('settle_payers_saved', 'Payers saved to {{count}} expenses', { count: saved })}
      </Text>
    ) : null;
  }

  const left = missing.filter(({ expense }) => !chosen[expense.id]);
  const count = missing.length - left.length;
  const message =
    left.length > 0
      ? t('settle_no_payer', '{{count}} expenses have no payer ({{amount}}), so they are left out', {
          count: left.length,
          amount: format(left.reduce((sum, line) => sum + line.units, 0)),
        })
      : t('settle_all_chosen', 'Every expense has a payer now');

  const choose = (ids: string[], paidBy: string | null) =>
    setChosen((current) => {
      const next = { ...current };
      ids.forEach((id) => {
        if (paidBy) next[id] = paidBy;
        else delete next[id];
      });
      return next;
    });

  if (!opened) {
    return (
      <Alert color="orange" variant="light" mt="md" py="xs">
        <Group gap="sm">
          <Text size="sm">{message}</Text>
          <Button size="compact-sm" variant="default" onClick={() => setOpened(true)}>
            {t('settle_choose_payers', 'Choose payers')}
          </Button>
        </Group>
      </Alert>
    );
  }

  return (
    <section className={classes.missing} aria-label={t('settle_choose_payers', 'Choose payers')}>
      <Alert color="orange" variant="light" radius={0} py="xs">
        <Group gap="sm" justify="space-between">
          <Text size="sm">{message}</Text>
          {left.length > 1 && (
            <Select
              size="xs"
              w={220}
              aria-label={t('settle_set_rest', 'Set the other {{count}} to', { count: left.length })}
              placeholder={t('settle_set_rest', 'Set the other {{count}} to', { count: left.length })}
              data={people}
              value={null}
              onChange={(paidBy) =>
                choose(
                  left.map(({ expense }) => expense.id),
                  paidBy
                )
              }
            />
          )}
        </Group>
      </Alert>
      <ul className={classes.missingList}>
        {(showAll ? missing : missing.slice(0, FIRST)).map(({ expense, units }) => (
          <li key={expense.id}>
            <span className={classes.missingName}>
              <b>{expense.name}</b>{' '}
              {expense.occurredOn && (
                <Text span size="xs" c="dimmed">
                  {dayjs(expense.occurredOn).format('ll')}
                </Text>
              )}
            </span>
            <span className="surmai-numbers">{format(units)}</span>
            <Select
              size="xs"
              aria-label={t('settle_who_paid_for', 'Who paid for {{name}}?', { name: expense.name })}
              placeholder={t('settle_who_paid', 'Who paid?')}
              data={people}
              clearable
              value={chosen[expense.id] || null}
              onChange={(paidBy) => choose([expense.id], paidBy)}
            />
          </li>
        ))}
      </ul>
      {!showAll && missing.length > FIRST && (
        <Button variant="subtle" size="compact-sm" m="xs" onClick={() => setShowAll(true)}>
          {t('show_more', 'Show {{count}} more', { count: missing.length - FIRST })}
        </Button>
      )}
      <Group className={classes.missingActions} gap="xs">
        <Text size="xs" c="dimmed" className={classes.missingHint} role="status">
          {count > 0 && trip.canUpdate
            ? t('settle_not_saved', 'The report counts what you chose, but it is not saved yet')
            : t('settle_counts_choices', 'What you choose counts in the report right away')}
        </Text>
        <Button size="xs" variant="default" onClick={() => setOpened(false)}>
          {t('close', 'Close')}
        </Button>
        {count > 0 && trip.canUpdate && (
          <Button size="xs" loading={saving} onClick={onSave}>
            {t('settle_save_payers', 'Save {{count}} payers', { count })}
          </Button>
        )}
      </Group>
    </section>
  );
};
