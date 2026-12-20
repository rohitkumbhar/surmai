import { Card, Group, Select, Skeleton, Stack, Switch, Text, Title } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import {
  DEFAULT_MAX_TOKEN_DAYS,
  lifetimeLabel,
  MCP_TOKEN_LIFETIMES,
} from '@src/components/account/mcpTokenLifetimes.ts';
import { getSettingsForKey, setSettingsForKey } from '@src/lib/api';
import { showErrorNotification, showSaveSuccessNotification } from '@src/lib/notifications.tsx';
import classes from '@src/pages/Settings/Settings.module.css';

import type { McpServerSettings as Settings } from '@src/types/mcp.ts';

const settingsKey = 'mcp_server';

// Turns the MCP server on for the whole site. Users then create their own
// access tokens in their profile. Write tools are a separate switch, and the
// admin chooses how long tokens may last.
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
      maxTokenDays: settings?.maxTokenDays ?? DEFAULT_MAX_TOKEN_DAYS,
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

  const maxTokenDays = settings.maxTokenDays ?? DEFAULT_MAX_TOKEN_DAYS;
  const lifetimes =
    MCP_TOKEN_LIFETIMES.includes(maxTokenDays) || maxTokenDays === 0
      ? MCP_TOKEN_LIFETIMES
      : [...MCP_TOKEN_LIFETIMES, maxTokenDays].sort((a, b) => a - b);
  const lifetimeOptions = [
    ...lifetimes.map((days) => ({ value: String(days), label: lifetimeLabel(t, days) })),
    { value: '0', label: t('mcp_token_lifetime_unlimited', 'No limit') },
  ];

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
                'Also offer tools that add expenses and notes to trips the user can edit, to tokens their users create to allow changes. Text written by others in a shared trip could try to steer an assistant into changing a trip, so turn this on only if your users understand that. Without this, assistants can only read.'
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
        <Group justify="space-between" className={classes.item} gap="xl" wrap="nowrap">
          <div>
            <Text>{t('mcp_token_lifetime', 'Longest a token can last')}</Text>
            <Text size="sm" c="dimmed">
              {t(
                'mcp_token_lifetime_desc',
                'A token stops working this long after it is created, whatever expiry its user chose. A shorter limit also applies to tokens that already exist. With no limit, users can create tokens that never expire.'
              )}
            </Text>
          </div>
          <Select
            aria-label={t('mcp_token_lifetime', 'Longest a token can last')}
            data={lifetimeOptions}
            value={String(maxTokenDays)}
            allowDeselect={false}
            w={140}
            onChange={(value) => value !== null && save({ maxTokenDays: Number(value) })}
          />
        </Group>
      </Stack>
    </Card>
  );
};
