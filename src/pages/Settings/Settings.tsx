import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';

import { SectionedPage } from '@src/components/util/SectionedPage.tsx';
import { adminAuthRefresh, logoutCurrentUser } from '@src/lib/api';
import { usePageTitle } from '@src/lib/hooks/usePageTitle.ts';
import { settingsGroups, settingsSections } from '@src/pages/Settings/settingsSections.tsx';

/** The site settings, one section at a time, listed beside the open one. */
const Settings = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  usePageTitle(t('site_settings', 'Site Settings'));

  useEffect(() => {
    adminAuthRefresh().catch(() => {
      logoutCurrentUser().then(() => {
        navigate(0);
      });
    });
  }, [navigate]);

  return (
    <SectionedPage title={t('site_settings', 'Site Settings')} groups={settingsGroups} sections={settingsSections} />
  );
};

export default Settings;
