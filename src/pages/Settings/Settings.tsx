import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { SectionedPage } from '@src/components/util/SectionedPage.tsx';
import { adminAuthRefresh, logoutCurrentUser } from '@src/lib/api';
import { usePageTitle } from '@src/lib/hooks/usePageTitle.ts';
import { settingsGroups, settingsSections } from '@src/pages/Settings/settingsSections.tsx';

/** The site settings, one section at a time, listed beside the open one. */
const Settings = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { placesExplorerEnabled } = useSurmaiContext();
  usePageTitle(t('site_settings', 'Site Settings'));

  useEffect(() => {
    adminAuthRefresh().catch(() => {
      logoutCurrentUser().then(() => {
        navigate(0);
      });
    });
  }, [navigate]);

  // The explorer is not offered to more servers until it has become one with the trip map: see the tabs in
  // ViewTrip.tsx. Where it is on already, it stays, and can be turned off.
  const sections = settingsSections.filter((section) => section.id !== 'explorer' || placesExplorerEnabled);

  return <SectionedPage title={t('site_settings', 'Site Settings')} groups={settingsGroups} sections={sections} />;
};

export default Settings;
