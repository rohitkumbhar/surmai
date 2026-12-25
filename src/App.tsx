import {
  ActionIcon,
  Alert,
  AppShell,
  Box,
  Burger,
  Group,
  Kbd,
  Loader,
  rem,
  Text,
  UnstyledButton,
  useMantineColorScheme,
  useMantineTheme,
} from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { IconInfoCircle, IconSearch, IconWifiOff } from '@tabler/icons-react';
import { Suspense, useEffect } from 'react';
import { ErrorBoundary } from 'react-error-boundary';
import { useTranslation } from 'react-i18next';
import { Outlet, useLocation } from 'react-router-dom';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import classes from '@src/App.module.css';
import { useCurrentUser } from '@src/auth/useCurrentUser.ts';
import { Error } from '@src/components/error/Error.tsx';
import { JumpTo } from '@src/components/nav/JumpTo.tsx';
import { Navbar } from '@src/components/nav/Navbar.tsx';
import { PageChange, SkipLink } from '@src/components/nav/PageChange.tsx';
import { openJumpTo } from '@src/components/nav/shortcuts.ts';
import { NotificationIndicator } from '@src/components/notifications/NotificationIndicator.tsx';
import { ConnectionStatus } from '@src/components/offline/ConnectionStatus.tsx';
import { useOfflineSync } from '@src/components/offline/useOfflineSync.ts';
import { UserInfo } from '@src/components/user/UserInfo.tsx';
import { useDeviceNotifications } from '@src/lib/hooks/useDeviceNotifications.ts';
import { useDefaultPageTitle } from '@src/lib/hooks/usePageTitle.ts';
import { updateDayJsLanguage } from '@src/lib/i18n.ts';

import type { MantineColorScheme } from '@mantine/core';

function App() {
  const [opened, { toggle, close }] = useDisclosure();
  const { demoMode, changeColor, offline } = useSurmaiContext();
  const { pathname, key: locationKey } = useLocation();

  useDefaultPageTitle();
  const { i18n, t } = useTranslation();
  const { user, reloadUser } = useCurrentUser();
  useOfflineSync(user?.id);
  useDeviceNotifications();

  // Only the trip list and the trips themselves are saved on the device
  const availableOffline = pathname === '/' || (/^\/trips(\/[^/]+)?\/?$/.test(pathname) && pathname !== '/trips/create');

  // this is the website appearance (light, dark, auto)
  const { colorScheme: currentAppearance, setColorScheme: setAppearance } = useMantineColorScheme();
  const { primaryColor } = useMantineTheme();

  useEffect(() => {
    let renderRequired = false;
    if (user?.preferredLanguage !== i18n.language && i18n.changeLanguage) {
      i18n.changeLanguage(user?.preferredLanguage).then(() => {
        updateDayJsLanguage(user?.preferredLanguage as string);
      });

      renderRequired = true;
    }

    if (user?.websiteAppearance && user?.websiteAppearance !== currentAppearance) {
      setAppearance(user?.websiteAppearance as MantineColorScheme);
      renderRequired = true;
    }
    if (changeColor && primaryColor && user?.colorScheme && primaryColor !== user?.colorScheme) {
      // this is the theme color
      changeColor(user.colorScheme);
      renderRequired = true;
    }

    if (renderRequired) {
      reloadUser?.(false);
    }
    // This reacts to the signed-in user's preferences changing. The context
    // setters are not stable between renders, so depending on them would run
    // this on every render and reload the user in a loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  return (
    <AppShell
      header={{ height: rem('48px') }}
      navbar={{
        width: { base: rem('260px'), sm: rem('64px') },
        breakpoint: 'sm',
        collapsed: { mobile: !opened },
      }}
      layout={'alt'}
      padding={0}
      className={classes.shell}
    >
      <SkipLink />
      <AppShell.Header className={classes.header}>
        <Group h={'100%'} px={{ base: 'sm', sm: 'md' }} justify={'space-between'} wrap="nowrap">
          <Group gap={'xs'} align={'center'} wrap="nowrap" miw={0} h={'100%'} style={{ overflow: 'hidden' }}>
            <Burger
              opened={opened}
              onClick={toggle}
              hiddenFrom="sm"
              size="sm"
              aria-label={t('navigation_menu', 'Navigation menu')}
            />
            <Box component="div" id={'app-header'} className={classes.headerTitle} miw={0} />
          </Group>
          <Group gap={'xs'} wrap="nowrap" style={{ flexShrink: 0 }}>
            <UnstyledButton className={classes.jump} onClick={openJumpTo} visibleFrom="md">
              <IconSearch size={15} aria-hidden />
              <span>{t('jump_to_trip_or_page', 'Jump to a trip or page')}</span>
              <Kbd size="xs" aria-hidden>
                Ctrl K
              </Kbd>
            </UnstyledButton>
            <ActionIcon
              variant="subtle"
              color="gray"
              size="lg"
              hiddenFrom="md"
              onClick={openJumpTo}
              aria-label={t('jump_search', 'Search trips and pages')}
            >
              <IconSearch size={18} />
            </ActionIcon>
            <ConnectionStatus />
            <NotificationIndicator />
            <Group gap={'xs'} visibleFrom={'xs'} wrap="nowrap">
              <UserInfo />
            </Group>
          </Group>
        </Group>
      </AppShell.Header>
      <AppShell.Navbar className={classes.navbar}>
        <Navbar
          close={() => {
            if (opened) {
              close();
            }
          }}
        />
      </AppShell.Navbar>
      <AppShell.Main id="main" tabIndex={-1} className={classes.main}>
        <div className={classes.page}>
          {/* Going anywhere, also to the same page again, leaves the error page */}
          <ErrorBoundary FallbackComponent={Error} resetKeys={[locationKey]}>
            {demoMode && (
              <Alert variant="light" title={t('demo_instance', 'Demo Instance')} icon={<IconInfoCircle />} mb="sm">
                <Text>
                  This is a demo instance which gets resets every hour. If you end up creating a trip that you would
                  want to keep, please export it for your record.
                </Text>
              </Alert>
            )}
            {offline && !availableOffline ? (
              <Alert variant="light" color="orange" icon={<IconWifiOff />} title={t('offline', 'Offline')}>
                {t('offline_page_unavailable', 'This page needs a connection to your server.')}
              </Alert>
            ) : (
              <Suspense fallback={<Loader type="dots" m="md" aria-label={t('loading', 'Loading')} />}>
                <Outlet />
              </Suspense>
            )}
          </ErrorBoundary>
        </div>
      </AppShell.Main>
      <JumpTo />
      <PageChange />
    </AppShell>
  );
}

export default App;
