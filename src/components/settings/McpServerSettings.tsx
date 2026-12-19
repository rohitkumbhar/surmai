import { Card, Group, Skeleton, Stack, Switch, Text, Title } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { getSettingsForKey, setSettingsForKey } from '@src/lib/api';
import { showErrorNotification, showSaveSuccessNotification } from '@src/lib/notifications.tsx';
import classes from '@src/pages/Settings/Settings.module.css';

import type { McpServerSettings as Settings } from '@src/types/mcp.ts';

const settingsKey = 'mcp_server';

// Turns the MCP server on for the whole site. Users then create their own
// access tokens in their profile. Write tools are a separate switch.
export const McpServerSettings = () => {
  const { t } = useTranslation();
  const { data: settings, refetch } = useQuery({
    queryKey: ['getSettingsForKey', settingsKey],
    queryFn: () => getSettingsForKey<Settings>(settingsKey),
  });
  const title = t('mcp_server', 'MCP Server');

  const save = (changes: Partial<Settings>) => {
    const value: Settings = {
      enabled: !!settings?.enabled,
      writeToolsEnabled: !!settings?.writeToolsEnabled,
      ...changes,
    };
    setSettingsForKey(settingsKey, value)
      .then(() => refetch())
      .then(() => {
        showSaveSuccessNotification({ title, message: t('mcp_server_saved', 'MCP server settings saved') });
      })
      .catch((error) => {
        showErrorNotification({
          error,
          title,
          message: t('mcp_server_save_failed', 'The setting could not be changed'),
        });
      });
  };

  if (!settings) {
    return <Skeleton height={120} />;
  }

  return (
    <Card withBorder w={'100%'}>
      <Title order={3} fw={500}>
        {title}
      </Title>
      <Stack mt="md">
        <Group justify="space-between" className={classes.item} gap="xl" wrap="nowrap">
          <div>
            <Text>{t('mcp_server_enable', 'Allow AI assistants to connect')}</Text>
            <Text size="sm" c="dimmed">
              {t(
                'mcp_server_enable_desc',
                'Users can create access tokens that let an assistant read their trips through the Model Context Protocol. Whatever a user asks, the assistant sends trip details to the AI service that user has chosen.'
              )}
            </Text>
          </div>
          <Switch
            aria-label={t('mcp_server_enable', 'Allow AI assistants to connect')}
            onLabel="ON"
            offLabel="OFF"
            className={classes.switch}
            size="lg"
            checked={settings.enabled}
            onChange={(event) => save({ enabled: event.currentTarget.checked })}
          />
        </Group>
        <Group justify="space-between" className={classes.item} gap="xl" wrap="nowrap">
          <div>
            <Text>{t('mcp_write_tools_enable', 'Allow assistants to make changes')}</Text>
            <Text size="sm" c="dimmed">
              {t(
                'mcp_write_tools_enable_desc',
                'Also offer tools that add expenses and notes to trips the user can edit. Without this, assistants can only read.'
              )}
            </Text>
          </div>
          <Switch
            aria-label={t('mcp_write_tools_enable', 'Allow assistants to make changes')}
            onLabel="ON"
            offLabel="OFF"
            className={classes.switch}
            size="lg"
            checked={settings.writeToolsEnabled}
            disabled={!settings.enabled}
            onChange={(event) => save({ writeToolsEnabled: event.currentTarget.checked })}
          />
        </Group>
      </Stack>
    </Card>
  );
};
