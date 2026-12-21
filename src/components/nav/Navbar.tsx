import { Group, rem, Stack, Text, Tooltip, UnstyledButton } from '@mantine/core';
import { useClickOutside } from '@mantine/hooks';
import {
  IconChartBar,
  IconEPassport,
  IconHome2,
  IconLogout,
  IconPinInvoke,
  IconSettings,
  IconUser,
  IconX,
} from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router-dom';

import { FishOne } from '@src/components/logo/FishOne.tsx';
import classes from '@src/components/nav/Navbar.module.css';
import { useSignOut } from '@src/components/offline/useSignOut.tsx';
import { isAdmin } from '@src/lib/api';

interface NavbarLinkProps {
  icon: typeof IconHome2;
  label: string;
  active?: boolean;

  onClick?(): void;
}

function NavbarLink({ icon: Icon, label, active, onClick }: NavbarLinkProps) {
  return (
    <Tooltip label={label} position="right" transitionProps={{ duration: 0 }}>
      <UnstyledButton
        onClick={onClick}
        className={classes.link}
        data-active={active || undefined}
        aria-label={label}
        aria-current={active ? 'page' : undefined}
      >
        <Group>
          <Icon style={{ width: rem(20), height: rem(20) }} stroke={1.5} />
          <Text hiddenFrom={'sm'}>{label}</Text>
        </Group>
      </UnstyledButton>
    </Tooltip>
  );
}

interface NavbarProps {
  close?: () => void;
}

export function Navbar({ close }: NavbarProps) {
  const ref = useClickOutside(() => close && close());
  const isCurrentUserAdmin = isAdmin();
  const { t } = useTranslation();
  const mainNav = [
    { icon: IconHome2, label: t('home', 'Home'), route: '/' },
    { icon: IconChartBar, label: t('travel_board', 'Travel Board'), route: '/travel-board' },
    { icon: IconEPassport, label: t('traveller_profiles', 'Traveler Profiles'), route: '/travellers' },
    { icon: IconPinInvoke, label: t('invitations', 'Invitations'), route: '/invitations' },
    { icon: IconSettings, label: t('settings', 'Settings'), route: '/settings', isAdmin: true },
  ];

  const navigate = useNavigate();
  const signOut = useSignOut();
  const location = useLocation();
  const links = mainNav
    .filter((link) => !link.isAdmin || isCurrentUserAdmin)
    .map((link) => (
      <NavbarLink
        {...link}
        key={link.label}
        active={location.pathname === link.route}
        onClick={() => {
          navigate(link.route);
          close && close();
        }}
      />
    ));

  return (
    <nav className={classes.navbar} ref={ref}>
      <UnstyledButton
        onClick={close}
        className={`${classes.link} ${classes.close}`}
        hiddenFrom={'sm'}
        aria-label={t('close_navigation', 'Close navigation')}
      >
        <IconX style={{ width: rem(20), height: rem(20) }} stroke={1.5} />
      </UnstyledButton>
      <UnstyledButton
        className={classes.logo}
        aria-label={`Surmai · ${t('home', 'Home')}`}
        onClick={() => {
          navigate('/');
          close && close();
        }}
      >
        <FishOne size={26} />
      </UnstyledButton>
      <div className={classes.navbarMain}>
        <Stack justify="center" gap={2}>
          {links}
        </Stack>
      </div>

      <Stack justify="center" gap={2}>
        <Tooltip label={t('profile', 'Profile')} position="right" transitionProps={{ duration: 0 }}>
          <UnstyledButton
            onClick={() => {
              navigate('/profile');
              close && close();
            }}
            className={classes.link}
            data-active={location.pathname === '/profile' || undefined}
            aria-label={t('profile', 'Profile')}
            aria-current={location.pathname === '/profile' ? 'page' : undefined}
          >
            <Group>
              <IconUser style={{ width: rem(20), height: rem(20) }} stroke={1.5} />
              <Text hiddenFrom={'sm'}>{t('profile', 'Profile')}</Text>
            </Group>
          </UnstyledButton>
        </Tooltip>

        <Tooltip label={t('logout', 'Logout')} position="right" transitionProps={{ duration: 0 }}>
          <UnstyledButton
            onClick={() => {
              signOut();
              close && close();
            }}
            className={classes.link}
            aria-label={t('logout', 'Logout')}
          >
            <Group>
              <IconLogout style={{ width: rem(20), height: rem(20) }} stroke={1.5} />
              <Text hiddenFrom={'sm'}>{t('logout', 'Logout')}</Text>
            </Group>
          </UnstyledButton>
        </Tooltip>

        {/*<div className={classes.link}>
          <UserButton />
        </div>*/}
      </Stack>
    </nav>
  );
}
