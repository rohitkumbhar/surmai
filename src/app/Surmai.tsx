import { MantineProvider } from '@mantine/core';
import { DatesProvider } from '@mantine/dates';
import { useMediaQuery } from '@mantine/hooks';
import { ModalsProvider } from '@mantine/modals';
import { Notifications } from '@mantine/notifications';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RouterProvider } from 'react-router-dom';

import { modals } from '@src/app/modals.ts';
import { buildRouter } from '@src/app/routes.tsx';
import { SurmaiContext } from '@src/app/SurmaiContext.tsx';
import { buildTheme, surmaiCssVariables } from '@src/app/theme.ts';
import { useAppUpdates } from '@src/lib/offline/appUpdates.ts';
import { useReachable } from '@src/lib/offline/connectivity.ts';

import type { SiteSettings } from '@src/types/settings.ts';

export const SurmaiApp = ({ settings }: { settings: SiteSettings }) => {
  // Also draws the app again in a newly chosen language, for the theme's labels and the calendars
  const { i18n } = useTranslation();
  const [primaryColor, setPrimaryColor] = useState<string>('blueGray');
  const reachable = useReachable();
  const theme = buildTheme(primaryColor);
  const isMobile = useMediaQuery('(max-width: 50em)');
  // Built once: a dialog opened before a rebuild would keep the old router and
  // navigate nowhere
  const [router] = useState(buildRouter);
  useAppUpdates();

  const value = {
    ...settings,
    offline: !reachable,
    primaryColor,
    isMobile,
    changeColor: (colorName: string | undefined) => {
      if (colorName) {
        setPrimaryColor(colorName);
      }
    },
  };

  return (
    <SurmaiContext value={value}>
      <MantineProvider theme={theme} defaultColorScheme={'auto'} cssVariablesResolver={surmaiCssVariables}>
        <DatesProvider settings={{ locale: i18n.language }}>
          <Notifications position={'top-right'} autoClose={5000} />
          <ModalsProvider modals={modals}>
            <RouterProvider router={router} />
          </ModalsProvider>
        </DatesProvider>
      </MantineProvider>
    </SurmaiContext>
  );
};
