import {
  IconDatabase,
  IconEPassport,
  IconKey,
  IconPlugConnected,
  IconRobot,
  IconSparkles,
  IconSpeakerphone,
  IconUsers,
} from '@tabler/icons-react';

import { Announcements } from '@src/components/settings/Announcements.tsx';
import { AssistantConfiguration } from '@src/components/settings/AssistantConfiguration.tsx';
import { Configuration } from '@src/components/settings/Configuration.tsx';
import { Datasets } from '@src/components/settings/Datasets.tsx';
import { McpServerSettings } from '@src/components/settings/McpServerSettings.tsx';
import { ThirdPartyIntegrations } from '@src/components/settings/ThirdPartyIntegrations.tsx';
import { TravellerAdmin } from '@src/components/settings/TravellerAdmin.tsx';
import { UserList } from '@src/components/settings/UserList.tsx';

import type { PageSection, PageSectionGroup } from '@src/components/util/SectionedPage.tsx';

export type SettingsGroup = 'people' | 'data';

export type SettingsSection = PageSection<SettingsGroup>;

export const settingsGroups: PageSectionGroup<SettingsGroup>[] = [
  { id: 'people', label: (t) => t('settings_group_people', 'People') },
  { id: 'data', label: (t) => t('settings_group_data', 'Data & services') },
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
    id: 'configuration',
    group: 'people',
    icon: IconKey,
    label: (t) => t('signin_and_email_section', 'Sign-in & email'),
    description: (t) => t('signin_and_email_section_desc', 'Sign-ups, verification, password and OAuth2, mail server'),
    component: Configuration,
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
    description: (t) => t('dataset_section_desc', 'Places, airports and airlines to search'),
    component: Datasets,
  },
  {
    id: 'integrations',
    group: 'data',
    icon: IconPlugConnected,
    label: (t) => t('integrations_section', 'Integrations'),
    description: (t) => t('integrations_section_desc', 'Optional third party services'),
    component: ThirdPartyIntegrations,
  },
  {
    id: 'assistant',
    group: 'data',
    icon: IconSparkles,
    label: (t) => t('assistant', 'Assistant'),
    description: (t) => t('assistant_section_desc', 'Language model endpoint and booking import'),
    component: AssistantConfiguration,
  },
  {
    id: 'mcp',
    group: 'data',
    icon: IconRobot,
    label: (t) => t('mcp_server', 'MCP Server'),
    description: (t) => t('mcp_server_section_desc', 'Let assistants that users choose read their trips'),
    component: McpServerSettings,
  },
];
