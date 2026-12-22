import { Kbd, Modal, Text, TextInput, UnstyledButton } from '@mantine/core';
import {
  IconChartBar,
  IconEPassport,
  IconHome2,
  IconLuggage,
  IconPinInvoke,
  IconPlus,
  IconSearch,
  IconSettings,
  IconUser,
} from '@tabler/icons-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import classes from '@src/components/nav/JumpTo.module.css';
import { JUMP_EVENT, openShortcutsHelp } from '@src/components/nav/shortcuts.ts';
import { isAdmin, listAllTrips } from '@src/lib/api';
import { useShortcuts } from '@src/lib/hooks/useShortcuts.ts';
import { formatTripDates } from '@src/lib/tripPhase.ts';

import type { Trip } from '@src/types/trips.ts';
import type { ReactNode } from 'react';

type Target = { id: string; label: string; detail?: string; icon: ReactNode; to: string };

/**
 * Jump to a trip or a page by typing a few letters of its name, and the
 * shortcuts that work on every page. Shortcuts never fire while typing in a
 * field.
 */
export const JumpTo = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { offline } = useSurmaiContext();
  const [opened, setOpened] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);

  const open = () => {
    setQuery('');
    setActive(0);
    setOpened(true);
  };

  useEffect(() => {
    window.addEventListener(JUMP_EVENT, open);
    return () => window.removeEventListener(JUMP_EVENT, open);
  }, []);

  useShortcuts({
    'mod+k': open,
    '/': open,
    '?': openShortcutsHelp,
    n: () => !offline && navigate('/trips/create'),
  });

  const { data: allTrips } = useQuery<Trip[]>({
    queryKey: ['all_trips_meta'],
    queryFn: listAllTrips,
    enabled: opened && !offline,
  });
  // Offline, the trips saved on this device are the ones the home page read
  const trips: Trip[] = allTrips || [
    ...(queryClient.getQueryData<Trip[]>(['upcoming_trips']) || []),
    ...(queryClient.getQueryData<Trip[]>(['past_trips']) || []),
  ];

  const targets: Target[] = (() => {
    const pages: Target[] = [
      { id: 'home', label: t('home', 'Home'), icon: <IconHome2 size={16} />, to: '/' },
      { id: 'new', label: t('start_new_trip', 'New Trip'), icon: <IconPlus size={16} />, to: '/trips/create' },
      { id: 'board', label: t('travel_board', 'Travel Board'), icon: <IconChartBar size={16} />, to: '/travel-board' },
      {
        id: 'travellers',
        label: t('traveller_profiles', 'Traveler Profiles'),
        icon: <IconEPassport size={16} />,
        to: '/travellers',
      },
      {
        id: 'invitations',
        label: t('invitations', 'Invitations'),
        icon: <IconPinInvoke size={16} />,
        to: '/invitations',
      },
      { id: 'profile', label: t('profile', 'Profile'), icon: <IconUser size={16} />, to: '/profile' },
      ...(isAdmin()
        ? [{ id: 'settings', label: t('settings', 'Settings'), icon: <IconSettings size={16} />, to: '/settings' }]
        : []),
    ];
    const tripTargets: Target[] = trips.map((trip) => ({
      id: trip.id,
      label: trip.name,
      detail: [formatTripDates(trip), (trip.destinations || []).map((d) => d.name).join(', ')]
        .filter(Boolean)
        .join(' · '),
      icon: <IconLuggage size={16} />,
      to: `/trips/${trip.id}`,
    }));
    const needle = query.trim().toLowerCase();
    const all = needle ? [...tripTargets, ...pages] : [...pages, ...tripTargets];
    return all.filter((target) => `${target.label} ${target.detail || ''}`.toLowerCase().includes(needle)).slice(0, 12);
  })();

  const go = (target: Target | undefined) => {
    if (!target) return;
    setOpened(false);
    navigate(target.to);
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive((index) => Math.min(index + 1, targets.length - 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((index) => Math.max(index - 1, 0));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      go(targets[active]);
    }
  };

  return (
    <Modal
      opened={opened}
      onClose={() => setOpened(false)}
      title={t('jump_to', 'Jump to')}
      size="lg"
      yOffset="10dvh"
      classNames={{ body: classes.body }}
    >
      <TextInput
        data-autofocus
        value={query}
        onChange={(event) => {
          setQuery(event.currentTarget.value);
          setActive(0);
        }}
        onKeyDown={onKeyDown}
        placeholder={t('jump_placeholder', 'Type a trip or page name')}
        aria-label={t('jump_search', 'Search trips and pages')}
        leftSection={<IconSearch size={16} />}
        role="combobox"
        aria-expanded
        aria-controls="jump-results"
        aria-activedescendant={targets[active] ? `jump-${targets[active].id}` : undefined}
      />
      <div id="jump-results" role="listbox" className={classes.list} aria-label={t('jump_results', 'Results')}>
        {targets.map((target, index) => (
          <UnstyledButton
            key={target.id}
            id={`jump-${target.id}`}
            role="option"
            aria-selected={index === active}
            className={classes.option}
            data-active={index === active || undefined}
            onMouseEnter={() => setActive(index)}
            onClick={() => go(target)}
            tabIndex={-1}
          >
            <span className={classes.icon}>{target.icon}</span>
            <span className={classes.text}>
              <Text size="sm" fw={600} truncate>
                {target.label}
              </Text>
              {target.detail && (
                <Text size="xs" c="dimmed" truncate>
                  {target.detail}
                </Text>
              )}
            </span>
          </UnstyledButton>
        ))}
        {targets.length === 0 && (
          <Text size="sm" c="dimmed" p="sm">
            {t('jump_nothing', 'Nothing matches “{{query}}”', { query })}
          </Text>
        )}
      </div>
      <Text size="xs" c="dimmed" className={classes.hint}>
        <Kbd size="xs">↑</Kbd> <Kbd size="xs">↓</Kbd> {t('jump_hint_move', 'to move')} · <Kbd size="xs">Enter</Kbd>{' '}
        {t('jump_hint_open', 'to open')} · <Kbd size="xs">?</Kbd> {t('jump_hint_all', 'all shortcuts')}
      </Text>
    </Modal>
  );
};
