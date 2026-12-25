import { Card, Stack } from '@mantine/core';
import { IconBell, IconEPassport, IconInfoCircle, IconKey, IconPlugConnected } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';

import { ChangePasswordForm } from '@src/components/account/ChangePasswordForm.tsx';
import { McpTokens } from '@src/components/account/McpTokens.tsx';
import { ShortcutsSetting } from '@src/components/account/ShortcutsSetting.tsx';
import { TextSizeSetting } from '@src/components/account/TextSizeSetting.tsx';
import { UserAvatarForm } from '@src/components/account/UserAvatarForm.tsx';
import { UserSettingsForm } from '@src/components/account/UserSettingsForm.tsx';
import { PushSettings } from '@src/components/notifications/PushSettings.tsx';
import { UserNotifications } from '@src/components/notifications/UserNotifications.tsx';
import { MyTravelProfile } from '@src/components/traveller/MyTravelProfile.tsx';
import { SectionedPage } from '@src/components/util/SectionedPage.tsx';
import { usePageTitle } from '@src/lib/hooks/usePageTitle.ts';

import type { PageSection } from '@src/components/util/SectionedPage.tsx';
import type { ReactNode } from 'react';

const Panel = ({ children }: { children: ReactNode }) => (
  <Card withBorder radius="md" padding="md">
    {children}
  </Card>
);

/** Your profile, laid out like the site settings: its sections listed beside the open one. */
const profileSections: PageSection[] = [
  {
    id: 'basic_info',
    icon: IconInfoCircle,
    label: (t) => t('user_preferences', 'Preferences'),
    description: (t) => t('user_preferences_desc', 'Your name, picture, text size, currency, time zone and language'),
    component: () => (
      <Panel>
        <UserAvatarForm />
        <TextSizeSetting />
        <ShortcutsSetting />
        <UserSettingsForm />
      </Panel>
    ),
  },
  {
    id: 'security',
    icon: IconKey,
    label: (t) => t('user_security_info', 'Security'),
    description: (t) => t('user_security_info_desc', 'Update your security preferences'),
    component: () => (
      <Panel>
        <ChangePasswordForm />
      </Panel>
    ),
  },
  {
    id: 'travel_info',
    icon: IconEPassport,
    label: (t) => t('travel_info', 'Travel Info'),
    description: (t) =>
      t('my_travel_info_desc', 'Store your travel documents and ID numbers for easy access when booking trips.'),
    component: () => (
      <Panel>
        <MyTravelProfile />
      </Panel>
    ),
  },
  {
    id: 'notifications',
    icon: IconBell,
    label: (t) => t('notifications', 'Notifications'),
    description: (t) => t('notifications_section_about', 'Invitations, flight changes, imported bookings and announcements'),
    component: () => (
      <Stack>
        <PushSettings />
        <Panel>
          <UserNotifications />
        </Panel>
      </Stack>
    ),
  },
  {
    id: 'assistants',
    icon: IconPlugConnected,
    label: (t) => t('ai_assistants', 'AI Assistants'),
    description: (t) => t('mcp_tokens', 'Assistant access tokens'),
    component: () => (
      <Panel>
        <McpTokens />
      </Panel>
    ),
  },
];

export const UserProfile = () => {
  const { t } = useTranslation();
  usePageTitle(t('user_profile', 'User Profile'));

  return <SectionedPage title={t('user_profile', 'User Profile')} sections={profileSections} />;
};
