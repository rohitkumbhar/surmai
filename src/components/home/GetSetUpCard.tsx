import { ActionIcon, Button, Text } from '@mantine/core';
import { useLocalStorage } from '@mantine/hooks';
import { IconCircle, IconCircleCheck, IconX } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

import { useCurrentUser } from '@src/auth/useCurrentUser.ts';
import classes from '@src/components/home/Home.module.css';
import { myTravelInfoLink } from '@src/lib/tripLinks.ts';

import type { ReactNode } from 'react';

/**
 * The few things that make Surmai more useful, worked out from what is
 * already set: a profile of your own and a home currency. The card goes once
 * everything is done, or when it is dismissed on this device.
 */
export const GetSetUpCard = ({ hasOwnProfile }: { hasOwnProfile: boolean | undefined }) => {
  const { t } = useTranslation();
  const { user } = useCurrentUser();
  const [dismissed, setDismissed] = useLocalStorage({
    key: 'surmai-get-set-up-dismissed',
    defaultValue: false,
    getInitialValueInEffect: false,
  });

  const steps: { done: boolean; title: string; detail: string; action?: ReactNode }[] = [
    {
      done: !!hasOwnProfile,
      title: t('setup_profile', 'Your traveler profile'),
      detail: t('setup_profile_detail', 'Legal name and passport, so trips warn before a passport runs out'),
      action: (
        <Button component={Link} to={myTravelInfoLink} size="compact-sm" variant="default">
          {t('add', 'Add')}
        </Button>
      ),
    },
    {
      done: !!user?.currencyCode,
      title: t('setup_currency', 'Home currency'),
      detail: t('setup_currency_detail', 'Totals on trips and the Travel Board are shown in it'),
      action: (
        <Button component={Link} to="/profile" size="compact-sm" variant="default">
          {t('setup_set', 'Set')}
        </Button>
      ),
    },
  ];
  const open = steps.filter((step) => !step.done);
  if (dismissed || hasOwnProfile === undefined || open.length === 0) return null;

  return (
    <section className={classes.panel} aria-labelledby="setup-title">
      <header className={classes.panelHead}>
        <h2 id="setup-title" className={classes.panelTitle}>
          {t('setup_title', 'Get set up')}
        </h2>
        <span className={classes.count}>
          {t('setup_progress', '{{done}} of {{total}}', { done: steps.length - open.length, total: steps.length })}
        </span>
        <span className={classes.grow} />
        <ActionIcon
          variant="subtle"
          color="gray"
          aria-label={t('dismiss', 'Dismiss')}
          onClick={() => setDismissed(true)}
        >
          <IconX size={16} />
        </ActionIcon>
      </header>
      {steps.map((step) => (
        <div key={step.title} className={classes.panelRow}>
          <span className={step.done ? classes.stepDone : classes.stepOpen} aria-hidden>
            {step.done ? <IconCircleCheck size={18} /> : <IconCircle size={18} />}
          </span>
          <div className={classes.rowText}>
            <Text size="sm" fw={600} td={step.done ? 'line-through' : undefined} c={step.done ? 'dimmed' : undefined}>
              {step.title}
            </Text>
            {!step.done && (
              <Text size="xs" c="dimmed">
                {step.detail}
              </Text>
            )}
          </div>
          {!step.done && step.action}
        </div>
      ))}
    </section>
  );
};
