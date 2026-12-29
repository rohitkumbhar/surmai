import {
  ActionIcon,
  Alert,
  Anchor,
  Badge,
  Button,
  Code,
  CopyButton,
  Group,
  Modal,
  Select,
  Stack,
  Table,
  Text,
  TextInput,
  Title,
  Tooltip,
} from '@mantine/core';
import { useForm } from '@mantine/form';
import { IconCheck, IconClock, IconCopy, IconInfoCircle, IconKey, IconTrash } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

import {
  allowedLifetimes,
  DEFAULT_MAX_TOKEN_DAYS,
  effectiveExpiry,
  lifetimeLabel,
} from '@src/components/account/mcpTokenLifetimes.ts';
import classes from '@src/components/account/McpTokens.module.css';
import { createMcpToken, getMcpStatus, listMcpTokens, revokeMcpToken } from '@src/lib/api/pocketbase/mcpTokens.ts';
import { pocketBaseUrl } from '@src/lib/api/pocketbase/pocketbase.ts';
import { showErrorNotification, showSaveSuccessNotification } from '@src/lib/notifications.tsx';

import type { CreatedMcpToken, McpStatus, McpToken, McpTokenScope } from '@src/types/mcp.ts';

const DEFAULT_MCP_PATH = '/api/surmai/mcp';

const CopyValue = ({ value, label, copiedLabel }: { value: string; label: string; copiedLabel: string }) => (
  <CopyButton value={value} timeout={2000}>
    {({ copied, copy }) => (
      <Tooltip label={copied ? copiedLabel : label} withArrow position="right">
        <ActionIcon color={copied ? 'teal' : 'gray'} variant="subtle" onClick={copy} aria-label={label}>
          {copied ? <IconCheck size={16} /> : <IconCopy size={16} />}
        </ActionIcon>
      </Tooltip>
    )}
  </CopyButton>
);

const exampleConfig = (endpoint: string, token: string) =>
  JSON.stringify(
    {
      mcpServers: {
        surmai: {
          type: 'http',
          url: endpoint,
          headers: { Authorization: `Bearer ${token}` },
        },
      },
    },
    null,
    2
  );

// The lifetimes the user can pick depend on the site's limit, so the form is
// only built once the status is known.
const CreateTokenForm = ({
  maxTokenDays,
  writeToolsEnabled,
  onCreated,
}: {
  maxTokenDays: number;
  writeToolsEnabled: boolean;
  onCreated: (token: CreatedMcpToken) => void;
}) => {
  const { t } = useTranslation();
  const [saving, setSaving] = useState(false);
  const lifetimes = allowedLifetimes(maxTokenDays);
  const defaultLifetime = lifetimes.includes(90) ? 90 : lifetimes[lifetimes.length - 1];

  const form = useForm({
    mode: 'uncontrolled',
    initialValues: { name: '', expiresInDays: String(defaultLifetime), scope: 'read' as McpTokenScope },
    validate: {
      name: (value) => (value.trim() ? null : t('mcp_token_name_required', 'Give the token a name')),
    },
  });

  const create = (values: { name: string; expiresInDays: string; scope: McpTokenScope }) => {
    setSaving(true);
    createMcpToken(values.name.trim(), Number(values.expiresInDays), writeToolsEnabled ? values.scope : 'read')
      .then((token) => {
        form.reset();
        onCreated(token);
      })
      .catch((error) => {
        showErrorNotification({
          error,
          title: t('mcp_tokens', 'Assistant access tokens'),
          message: t('mcp_token_create_failed', 'The token could not be created'),
        });
      })
      .finally(() => setSaving(false));
  };

  return (
    <form onSubmit={form.onSubmit(create)}>
      <Stack gap="xs">
        <Group align="flex-end">
          <TextInput
            label={t('mcp_token_name', 'Token name')}
            placeholder={t('mcp_token_name_placeholder', 'For example, Claude on my laptop')}
            maxLength={100}
            key={form.key('name')}
            {...form.getInputProps('name')}
          />
          <Select
            label={t('mcp_token_expires', 'Expires')}
            data={lifetimes.map((days) => ({ value: String(days), label: lifetimeLabel(t, days) }))}
            allowDeselect={false}
            w={140}
            key={form.key('expiresInDays')}
            {...form.getInputProps('expiresInDays')}
          />
          {writeToolsEnabled && (
            <Select
              label={t('mcp_token_scope', 'Access')}
              data={[
                { value: 'read', label: t('mcp_token_scope_read', 'Read only') },
                { value: 'read_write', label: t('mcp_token_scope_read_write', 'Read and make changes') },
              ]}
              allowDeselect={false}
              w={200}
              key={form.key('scope')}
              {...form.getInputProps('scope')}
            />
          )}
          <Button type="submit" leftSection={<IconKey size={16} />} loading={saving}>
            {t('mcp_token_create', 'Create token')}
          </Button>
        </Group>
        {writeToolsEnabled && (
          <Text size="xs" c="dimmed">
            {t(
              'mcp_token_scope_desc',
              'A token that can make changes lets the assistant create trips and, on the trips you can edit, add and change flights, trains, car rentals and stays, add activities, expenses, notes and list entries, and tick list entries. Text that others write in a shared trip could try to steer the assistant, so give it only to assistants you trust.'
            )}
          </Text>
        )}
        {maxTokenDays > 0 && (
          <Text size="xs" c="dimmed">
            {t(
              'mcp_token_lifetime_limit',
              'On this site, tokens stop working at most {{lifetime}} after they are created.',
              {
                lifetime: lifetimeLabel(t, maxTokenDays),
              }
            )}
          </Text>
        )}
      </Stack>
    </form>
  );
};

// Tools give dates and times in the profile's time zone, while the rest of
// Surmai shows the browser's, so say which one an assistant will use.
const TimezoneNotice = ({ status }: { status: McpStatus }) => {
  const { t } = useTranslation();
  const timezone = status.timezone || 'UTC';

  return (
    <Alert icon={<IconClock />} color={status.timezoneFromProfile ? 'blue' : 'yellow'} variant="light">
      <Text size="sm">
        {status.timezoneFromProfile
          ? t(
              'mcp_timezone_profile',
              'Assistants see the times of journeys, stays and activities as local times at each place, as Surmai shows them. Trip start and end dates use the time zone in your preferences, {{timezone}}.',
              { timezone }
            )
          : t(
              'mcp_timezone_unset',
              'Assistants see the times of journeys, stays and activities as local times at each place, as Surmai shows them. You have not set a time zone in your preferences, so trip start and end dates use UTC and can be a day off.'
            )}{' '}
        <Anchor component={Link} to={{ hash: 'basic_info' }} size="sm">
          {t('mcp_timezone_change', 'Change your time zone')}
        </Anchor>
      </Text>
    </Alert>
  );
};

export const McpTokens = () => {
  const { t } = useTranslation();
  const [created, setCreated] = useState<CreatedMcpToken | undefined>();
  const [revoking, setRevoking] = useState<McpToken | undefined>();

  const { data: status } = useQuery({ queryKey: ['getMcpStatus'], queryFn: getMcpStatus });
  const { data: tokens, refetch } = useQuery({ queryKey: ['listMcpTokens'], queryFn: listMcpTokens });

  const endpoint = `${pocketBaseUrl}${status?.path || DEFAULT_MCP_PATH}`;
  const maxTokenDays = status?.maxTokenDays ?? DEFAULT_MAX_TOKEN_DAYS;

  const revoke = (token: McpToken) => {
    revokeMcpToken(token.id)
      .then(() => {
        if (created?.id === token.id) {
          setCreated(undefined);
        }
        showSaveSuccessNotification({
          title: t('mcp_tokens', 'Assistant access tokens'),
          message: t('mcp_token_revoked', 'The token was revoked'),
        });
        return refetch();
      })
      .catch((error) => {
        showErrorNotification({
          error,
          title: t('mcp_tokens', 'Assistant access tokens'),
          message: t('mcp_token_revoke_failed', 'The token could not be revoked'),
        });
      })
      .finally(() => setRevoking(undefined));
  };

  const expiry = (token: McpToken) => {
    const expires = effectiveExpiry(token, maxTokenDays);
    if (!expires) {
      return t('mcp_token_expiry_never', 'Never');
    }
    if (dayjs(expires).isBefore(dayjs())) {
      return (
        <Badge color="red" variant="light">
          {t('mcp_token_expired', 'Expired')}
        </Badge>
      );
    }
    return dayjs(expires).format('LL');
  };

  return (
    <Stack>
      <Text size="sm" c="dimmed">
        {t(
          'mcp_tokens_desc',
          'Connect an AI assistant that supports the Model Context Protocol (MCP) to your trips. The assistant can see every trip you can see in Surmai, as you. Give each assistant its own token so you can revoke it on its own. Changing your password or email ends all your tokens.'
        )}
      </Text>

      {status && !status.enabled && (
        <Alert
          icon={<IconInfoCircle />}
          color="yellow"
          variant="light"
          title={t('mcp_server_off', 'MCP server is off')}
        >
          {t(
            'mcp_server_off_desc',
            'An administrator has to turn on the MCP server in the site settings before you can create tokens. Tokens you already have stop working while it is off.'
          )}
        </Alert>
      )}

      {status?.enabled && (
        <>
          <Group gap="xs" wrap="nowrap" className={classes.endpoint}>
            <Text size="xs" className={classes.endpointLabel}>
              {t('mcp_endpoint', 'Endpoint')}
            </Text>
            <Code className={classes.endpointValue}>{endpoint}</Code>
            <CopyValue value={endpoint} label={t('copy', 'Copy')} copiedLabel={t('copied', 'Copied')} />
          </Group>
          <Text size="sm" c="dimmed">
            {status.writeToolsEnabled
              ? t(
                  'mcp_write_tools_on',
                  'Assistants can read your trips. Tokens you allow to make changes can also create trips and, on the trips you can edit, add and change flights, trains, car rentals and stays, add activities, expenses, notes and list entries, and tick list entries.'
                )
              : t('mcp_write_tools_off', 'Assistants can read your trips but not change them.')}
          </Text>
          <TimezoneNotice status={status} />

          <CreateTokenForm
            maxTokenDays={maxTokenDays}
            writeToolsEnabled={status.writeToolsEnabled}
            onCreated={(token) => {
              setCreated(token);
              refetch();
            }}
          />
        </>
      )}

      {created && (
        <Alert
          color="teal"
          variant="light"
          title={t('mcp_token_created', 'Token created')}
          withCloseButton
          closeButtonLabel={t('close', 'Close')}
          onClose={() => setCreated(undefined)}
          classNames={{ wrapper: classes.createdWrapper, body: classes.createdBody }}
        >
          <Stack gap="xs">
            <Text size="sm">
              {t('mcp_token_created_desc', 'Copy this token now. It is not stored and will not be shown again.')}
            </Text>
            <Group gap="xs" wrap="nowrap">
              <Code data-testid="mcp-token-secret" style={{ wordBreak: 'break-all' }}>
                {created.token}
              </Code>
              <CopyValue value={created.token} label={t('copy', 'Copy')} copiedLabel={t('copied', 'Copied')} />
            </Group>
            <Text size="sm">{t('mcp_example_config', 'Example configuration for an MCP client:')}</Text>
            <Code block className={classes.config}>
              {exampleConfig(endpoint, created.token)}
            </Code>
          </Stack>
        </Alert>
      )}

      <Title order={5} mt="xs">
        {t('mcp_your_tokens', 'Your tokens')}
      </Title>
      {tokens && tokens.length === 0 && (
        <Text size="sm" c="dimmed">
          {t('mcp_no_tokens', 'You have no tokens.')}
        </Text>
      )}
      {tokens && tokens.length > 0 && (
        <Table.ScrollContainer minWidth={600}>
          <Table>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>{t('name', 'Name')}</Table.Th>
                <Table.Th>{t('mcp_token', 'Token')}</Table.Th>
                <Table.Th>{t('mcp_token_scope', 'Access')}</Table.Th>
                <Table.Th>{t('mcp_token_created_on', 'Created')}</Table.Th>
                <Table.Th>{t('mcp_token_last_used', 'Last used')}</Table.Th>
                <Table.Th>{t('mcp_token_expires', 'Expires')}</Table.Th>
                <Table.Th />
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {tokens.map((token) => (
                <Table.Tr key={token.id}>
                  <Table.Td>{token.name}</Table.Td>
                  <Table.Td>
                    <Code>{token.tokenPrefix}…</Code>
                  </Table.Td>
                  <Table.Td>
                    {token.scope === 'read_write' ? (
                      <Badge color="orange" variant="light">
                        {t('mcp_token_scope_read_write', 'Read and make changes')}
                      </Badge>
                    ) : (
                      t('mcp_token_scope_read', 'Read only')
                    )}
                  </Table.Td>
                  <Table.Td>{dayjs(token.created).format('LL')}</Table.Td>
                  <Table.Td>
                    {token.lastUsedAt ? dayjs(token.lastUsedAt).fromNow() : t('mcp_token_never_used', 'Never')}
                  </Table.Td>
                  <Table.Td>{expiry(token)}</Table.Td>
                  <Table.Td>
                    <Button
                      size="xs"
                      color="red"
                      variant="subtle"
                      leftSection={<IconTrash size={14} />}
                      onClick={() => setRevoking(token)}
                      aria-label={`${t('mcp_token_revoke', 'Revoke')} ${token.name}`}
                    >
                      {t('mcp_token_revoke', 'Revoke')}
                    </Button>
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Table.ScrollContainer>
      )}

      <Modal
        opened={!!revoking}
        onClose={() => setRevoking(undefined)}
        title={t('mcp_token_revoke_title', 'Revoke token?')}
      >
        <Text size="sm">
          {t('mcp_token_revoke_desc', 'Assistants using "{{name}}" will lose access to your trips right away.', {
            name: revoking?.name,
          })}
        </Text>
        <Group justify="flex-end" mt="md">
          <Button variant="default" onClick={() => setRevoking(undefined)}>
            {t('cancel', 'Cancel')}
          </Button>
          <Button color="red" onClick={() => revoking && revoke(revoking)}>
            {t('mcp_token_revoke_confirm', 'Revoke token')}
          </Button>
        </Group>
      </Modal>
    </Stack>
  );
};
