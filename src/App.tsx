import {
  Alert,
  Anchor,
  AppShell,
  Box,
  Burger,
  Container,
  Group,
  rem,
  Text,
  useMantineColorScheme,
  useMantineTheme,
} from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { IconInfoCircle, IconWifiOff } from '@tabler/icons-react';
import { useEffect } from 'react';
import { ErrorBoundary } from 'react-error-boundary';
import { useTranslation } from 'react-i18next';
import { Outlet, useLocation } from 'react-router-dom';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { useCurrentUser } from '@src/auth/useCurrentUser.ts';
import { Error } from '@src/components/error/Error.tsx';
import { Navbar } from '@src/components/nav/Navbar.tsx';
import { NotificationIndicator } from '@src/components/notifications/NotificationIndicator.tsx';
import { ConnectionStatus } from '@src/components/offline/ConnectionStatus.tsx';
import { useOfflineSync } from '@src/components/offline/useOfflineSync.ts';
import { UserInfo } from '@src/components/user/UserInfo.tsx';
import { useDefaultPageTitle } from '@src/lib/hooks/usePageTitle.ts';
import { updateDayJsLanguage } from '@src/lib/i18n.ts';

import type { MantineColorScheme } from '@mantine/core';

function App() {
  const [opened, { toggle, close }] = useDisclosure();
  const { demoMode, changeColor, offline } = useSurmaiContext();
  const { pathname } = useLocation();

  useDefaultPageTitle();
  const { i18n, t } = useTranslation();
  const { user, reloadUser } = useCurrentUser();
  useOfflineSync(user?.id);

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
      header={{
        height: { base: rem('60px'), md: rem('60px'), lg: rem('60px') },
      }}
      navbar={{
        width: { base: rem('1vw'), sm: rem('80px') },
        breakpoint: 'sm',
        collapsed: { mobile: !opened },
      }}
      layout={'alt'}
      padding="md"
      bg={'var(--mantine-color-dark-light)'}
    >
      <AppShell.Header>
        <Container size={'xl'} h={'100%'} px={'md'}>
          <Group justify={'space-between'} wrap="nowrap">
            <Group justify={'flex-start'} align={'center'} wrap="nowrap" miw={0} style={{ overflow: 'hidden' }}>
              <Burger mt={'md'} opened={opened} onClick={toggle} hiddenFrom="sm" size="sm" />
              <Box component="div" id={'app-header'} miw={0} />
            </Group>
            <Group gap={'xs'} mt={'sm'} wrap="nowrap" style={{ flexShrink: 0 }}>
              <ConnectionStatus />
              <Group gap={'xs'} visibleFrom={'xs'}>
                <NotificationIndicator />
                <UserInfo />
              </Group>
            </Group>
          </Group>
        </Container>
      </AppShell.Header>
      <AppShell.Navbar>
        <Navbar
          close={() => {
            if (opened) {
              close();
            }
          }}
        />
      </AppShell.Navbar>
      <AppShell.Main>
        <ErrorBoundary FallbackComponent={Error}>
          {demoMode && (
            <Container size={'xl'}>
              <Alert variant="light" title={t('demo_instance', 'Demo Instance')} icon={<IconInfoCircle />} mb="sm">
                <Text>
                  This is a demo instance which gets resets every hour. If you end up creating a trip that you would
                  want to keep, please export it for your record.
                </Text>
              </Alert>
            </Container>
          )}
          {offline && !availableOffline ? (
            <Container size={'xl'}>
              <Alert variant="light" color="orange" icon={<IconWifiOff />} title={t('offline', 'Offline')}>
                {t('offline_page_unavailable', 'This page needs a connection to your server.')}
              </Alert>
            </Container>
          ) : (
            <Outlet />
          )}
        </ErrorBoundary>
      </AppShell.Main>
      <AppShell.Footer visibleFrom={'md'}>
        <Container size={'xl'}>
          <Group h={'xl'} justify={'flex-end'} px={'sm'}>
            <Anchor href={'https://surmai.app/documentation'} target={'_blank'}>
              {t('documentation', 'Documentation')}
            </Anchor>{' '}
            |
            <Anchor href={'https://surmai.app/documentation/about.html'} target={'_blank'}>
              {t('about_surmai', 'About Surmai')}
            </Anchor>
          </Group>
        </Container>
      </AppShell.Footer>
    </AppShell>
  );
}

export default App;
