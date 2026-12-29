import {
  IconBell,
  IconDatabase,
  IconEPassport,
  IconKey,
  IconLogin2,
  IconMail,
  IconMailDown,
  IconMap,
  IconPhoto,
  IconPlane,
  IconRobot,
  IconSparkles,
  IconSpeakerphone,
  IconUsers,
} from '@tabler/icons-react';

import { Announcements } from '@src/components/settings/Announcements.tsx';
import { AiProviderSection, EmailImportSection } from '@src/components/settings/AssistantConfiguration.tsx';
import { Datasets } from '@src/components/settings/Datasets.tsx';
import { ImmichSettingsCard } from '@src/components/settings/ImmichSettings.tsx';
import { McpServerSettings } from '@src/components/settings/McpServerSettings.tsx';
import { PushNotificationSettings } from '@src/components/settings/PushNotificationSettings.tsx';
import { SignInSection, SsoSection } from '@src/components/settings/SignInConfiguration.tsx';
import { SmtpSettingsForm } from '@src/components/settings/SmtpSettingsForm.tsx';
import { FlightIntegration, MapIntegration } from '@src/components/settings/ThirdPartyIntegrations.tsx';
import { TravellerAdmin } from '@src/components/settings/TravellerAdmin.tsx';
import { UserList } from '@src/components/settings/UserList.tsx';

import type { PageSection, PageSectionGroup } from '@src/components/util/SectionedPage.tsx';

export type SettingsGroup = 'people' | 'data' | 'integrations' | 'assistant';

export type SettingsSection = PageSection<SettingsGroup>;

export const settingsGroups: PageSectionGroup<SettingsGroup>[] = [
  { id: 'people', label: (t) => t('settings_group_people', 'People') },
  { id: 'data', label: (t) => t('settings_group_data', 'Data & services') },
  { id: 'integrations', label: (t) => t('integrations_section', 'Integrations') },
  { id: 'assistant', label: (t) => t('assistant', 'Assistant') },
];

/**
 * The sections of the site settings, in the order they are listed. A new
 * section is one more entry here; its id becomes the link to it.
 */
export const settingsSections: SettingsSection[] = [
  {
    id: 'users',
    group: 'people',
    icon: IconUsers,
    label: (t) => t('users_section', 'Users'),
    description: (t) => t('users_section_desc', 'Invite, manage and remove accounts'),
    component: UserList,
  },
  {
    id: 'travellers',
    group: 'people',
    icon: IconEPassport,
    label: (t) => t('travellers', 'Travelers'),
    description: (t) => t('travellers_section_desc', 'Every traveler profile, to merge duplicates or delete'),
    component: TravellerAdmin,
  },
  {
    // The id it had when this, single sign-on and the mail server were one section
    id: 'configuration',
    group: 'people',
    icon: IconLogin2,
    label: (t) => t('signin_section', 'Sign-in'),
    description: (t) => t('signin_section_desc', 'Who can create an account, verified email and password'),
    component: SignInSection,
  },
  {
    id: 'sso',
    group: 'people',
    icon: IconKey,
    label: (t) => t('sso_section', 'Single sign-on'),
    description: (t) => t('sso_section_desc', 'Sign in with Google, Apple, Microsoft or your own provider'),
    component: SsoSection,
  },
  {
    id: 'announcements',
    group: 'people',
    icon: IconSpeakerphone,
    label: (t) => t('announcements', 'Announcements'),
    description: (t) => t('announcements_section_desc', 'Messages to every user'),
    component: Announcements,
  },
  {
    id: 'datasets',
    group: 'data',
    icon: IconDatabase,
    label: (t) => t('dataset_section', 'Datasets'),
    description: (t) =>
      t(
        'dataset_section_desc',
        'Places, airports and airlines to search. Once loaded, new versions of Surmai keep them up to date.'
      ),
    component: Datasets,
  },
  {
    id: 'notifications',
    group: 'data',
    icon: IconBell,
    label: (t) => t('notifications', 'Notifications'),
    description: (t) => t('push_section_desc', 'Whether they also reach phones and computers'),
    component: PushNotificationSettings,
  },
  {
    id: 'mail-server',
    group: 'data',
    icon: IconMail,
    label: (t) => t('mail_server_section', 'Mail server'),
    description: (t) => t('mail_server_section_desc', 'Sends invitations, verification links and password resets'),
    component: SmtpSettingsForm,
  },
  {
    id: 'flights',
    formerly: ['integrations'],
    group: 'integrations',
    icon: IconPlane,
    label: (t) => t('flights_section', 'Flights'),
    description: (t) => t('flights_section_desc', 'Where routes and flight status come from'),
    component: FlightIntegration,
  },
  {
    id: 'maps',
    formerly: ['explorer'],
    group: 'integrations',
    icon: IconMap,
    label: (t) => t('maps_explorer_section', 'Maps & explorer'),
    description: (t) =>
      t('maps_explorer_section_desc', 'Where map images and the things to do around a destination come from'),
    component: MapIntegration,
  },
  {
    id: 'photos',
    group: 'integrations',
    icon: IconPhoto,
    label: (t) => t('photos_section', 'Photos'),
    description: (t) => t('photos_section_desc', 'Albums on an Immich server, shown on trips'),
    component: ImmichSettingsCard,
  },
  {
    // The id it had when this and the email import were one section
    id: 'assistant',
    group: 'assistant',
    icon: IconSparkles,
    label: (t) => t('ai_provider_section', 'AI provider'),
    description: (t) => t('ai_provider_section_desc', 'The language model that Surmai asks'),
    component: AiProviderSection,
  },
  {
    id: 'email-import',
    group: 'assistant',
    icon: IconMailDown,
    label: (t) => t('email_import_section', 'Email import'),
    description: (t) => t('email_import_section_desc', 'Bookings from a mailbox, read by the AI provider'),
    component: EmailImportSection,
  },
  {
    id: 'mcp',
    group: 'assistant',
    icon: IconRobot,
    label: (t) => t('mcp_server', 'MCP Server'),
    description: (t) => t('mcp_server_section_desc', 'Let assistants that users choose read their trips'),
    component: McpServerSettings,
  },
];
