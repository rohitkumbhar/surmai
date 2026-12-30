import { MantineProvider } from '@mantine/core';
import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createTestQueryClient } from '@tests/unit/helpers/queryClient.tsx';

import type { McpToken } from '@src/types/mcp.ts';
import type { ReactElement } from 'react';

vi.mock('@src/lib/api/pocketbase/mcpTokens.ts', () => ({
  getMcpStatus: vi.fn(),
  listMcpTokens: vi.fn(),
  createMcpToken: vi.fn(),
  revokeMcpToken: vi.fn(),
}));

vi.mock('@src/lib/api', () => ({
  getSettingsForKey: vi.fn(),
  setSettingsForKey: vi.fn(),
}));

vi.mock('@src/lib/notifications.tsx', () => ({
  showErrorNotification: vi.fn(),
  showSaveSuccessNotification: vi.fn(),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_: string, fallback: string, values?: Record<string, string | number>) =>
      fallback.replace(/{{(\w+)}}/g, (_match, key) => String(values?.[key] ?? '')),
  }),
}));

const tokensApi = await import('@src/lib/api/pocketbase/mcpTokens.ts');
const api = await import('@src/lib/api');
const { McpTokens } = await import('@src/components/account/McpTokens.tsx');
const { McpServerSettings } = await import('@src/components/settings/McpServerSettings.tsx');

const renderWithProviders = (ui: ReactElement) =>
  render(
    <MantineProvider>
      <QueryClientProvider client={createTestQueryClient()}>
        <MemoryRouter>{ui}</MemoryRouter>
      </QueryClientProvider>
    </MantineProvider>
  );

const laptopToken: McpToken = {
  id: 'token1',
  name: 'Claude on my laptop',
  tokenPrefix: 'surmai_mcp_AbCd',
  created: '2026-12-01 10:00:00.000Z',
  lastUsedAt: '2026-12-17 10:00:00.000Z',
};
const expiredToken: McpToken = {
  id: 'token2',
  name: 'Old phone',
  tokenPrefix: 'surmai_mcp_WxYz',
  created: '2025-01-01 10:00:00.000Z',
  expiresAt: '2025-04-01 10:00:00.000Z',
};

describe('McpTokens', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(tokensApi.getMcpStatus).mockResolvedValue({
      enabled: true,
      writeToolsEnabled: false,
      maxTokenDays: 0,
      path: '/api/surmai/mcp',
      timezone: 'Europe/Paris',
      timezoneFromProfile: true,
    });
    vi.mocked(tokensApi.listMcpTokens).mockResolvedValue([laptopToken, expiredToken]);
  });

  it('lists the tokens without their secrets', async () => {
    renderWithProviders(<McpTokens />);

    const row = (await screen.findByText('Claude on my laptop')).closest('tr') as HTMLElement;
    expect(within(row).getByText('surmai_mcp_AbCd…')).toBeDefined();

    const expiredRow = screen.getByText('Old phone').closest('tr') as HTMLElement;
    expect(within(expiredRow).getByText('Expired')).toBeDefined();
    expect(within(expiredRow).getAllByText('Never')).toHaveLength(1);

    expect(screen.getByText(`${window.location.origin}/api/surmai/mcp`)).toBeDefined();
    expect(screen.getByText('Assistants can read your trips but not change them.')).toBeDefined();
  });

  it('creates a token and shows its secret once, with a client configuration', async () => {
    vi.mocked(tokensApi.createMcpToken).mockResolvedValue({
      id: 'token3',
      name: 'Desktop',
      tokenPrefix: 'surmai_mcp_New1',
      created: '2026-12-18 10:00:00.000Z',
      token: 'surmai_mcp_New1-the-whole-secret',
    });

    renderWithProviders(<McpTokens />);

    await userEvent.type(await screen.findByLabelText('Token name'), '  Desktop ');
    await userEvent.click(screen.getByRole('button', { name: 'Create token' }));

    await waitFor(() => {
      expect(tokensApi.createMcpToken).toHaveBeenCalledWith('Desktop', 90, 'read');
    });
    expect((await screen.findByTestId('mcp-token-secret')).textContent).toBe('surmai_mcp_New1-the-whole-secret');
    expect(screen.getByText(/"Authorization": "Bearer surmai_mcp_New1-the-whole-secret"/)).toBeDefined();
    // the list is reloaded to show the new token
    expect(tokensApi.listMcpTokens).toHaveBeenCalledTimes(2);

    // closing the message forgets the secret
    const createdAlert = screen.getByText('Token created').closest('[role="alert"]') as HTMLElement;
    await userEvent.click(within(createdAlert).getByRole('button', { name: 'Close' }));
    expect(screen.queryByTestId('mcp-token-secret')).toBeNull();
  });

  it('asks for a name before creating a token', async () => {
    renderWithProviders(<McpTokens />);

    await userEvent.click(await screen.findByRole('button', { name: 'Create token' }));

    expect(await screen.findByText('Give the token a name')).toBeDefined();
    expect(tokensApi.createMcpToken).not.toHaveBeenCalled();
  });

  it('revokes a token after confirmation', async () => {
    vi.mocked(tokensApi.revokeMcpToken).mockResolvedValue(true);
    renderWithProviders(<McpTokens />);

    await userEvent.click(await screen.findByRole('button', { name: 'Revoke Claude on my laptop' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/"Claude on my laptop" will lose access/)).toBeDefined();
    expect(tokensApi.revokeMcpToken).not.toHaveBeenCalled();

    await userEvent.click(within(dialog).getByRole('button', { name: 'Revoke token' }));

    await waitFor(() => {
      expect(tokensApi.revokeMcpToken).toHaveBeenCalledWith('token1');
    });
  });

  it('explains that the server is off, and offers no new tokens', async () => {
    vi.mocked(tokensApi.getMcpStatus).mockResolvedValue({
      enabled: false,
      writeToolsEnabled: false,
      maxTokenDays: 365,
      path: '/api/surmai/mcp',
    });
    vi.mocked(tokensApi.listMcpTokens).mockResolvedValue([]);

    renderWithProviders(<McpTokens />);

    expect(await screen.findByText('MCP server is off')).toBeDefined();
    expect(await screen.findByText('You have no tokens.')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Create token' })).toBeNull();
  });

  it('offers no access choice while the admin allows no changes', async () => {
    renderWithProviders(<McpTokens />);

    await screen.findByRole('button', { name: 'Create token' });
    expect(screen.queryByRole('combobox', { name: 'Access' })).toBeNull();
    // tokens are listed as read only
    const row = screen.getByText('Claude on my laptop').closest('tr') as HTMLElement;
    expect(within(row).getByText('Read only')).toBeDefined();
  });

  it('creates a token that can make changes when the admin allows it and the user asks', async () => {
    vi.mocked(tokensApi.getMcpStatus).mockResolvedValue({
      enabled: true,
      writeToolsEnabled: true,
      maxTokenDays: 0,
      path: '/api/surmai/mcp',
      timezone: 'Europe/Paris',
      timezoneFromProfile: true,
    });
    vi.mocked(tokensApi.listMcpTokens).mockResolvedValue([{ ...laptopToken, scope: 'read_write' }]);
    vi.mocked(tokensApi.createMcpToken).mockResolvedValue({
      id: 'token3',
      name: 'Trusted',
      tokenPrefix: 'surmai_mcp_New1',
      scope: 'read_write',
      created: '2026-12-18 10:00:00.000Z',
      token: 'surmai_mcp_New1-the-whole-secret',
    });

    renderWithProviders(<McpTokens />);

    const row = (await screen.findByText('Claude on my laptop')).closest('tr') as HTMLElement;
    expect(within(row).getByText('Read and make changes')).toBeDefined();
    expect(screen.getByText(/Text that others write in a shared trip could try to steer the assistant/)).toBeDefined();

    await userEvent.click(screen.getByRole('combobox', { name: 'Access' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Read and make changes', hidden: true }));
    await userEvent.type(screen.getByLabelText('Token name'), 'Trusted');
    await userEvent.click(screen.getByRole('button', { name: 'Create token' }));

    await waitFor(() => {
      expect(tokensApi.createMcpToken).toHaveBeenCalledWith('Trusted', 90, 'read_write');
    });
  });

  it('says which time zone assistants get times in', async () => {
    renderWithProviders(<McpTokens />);

    expect(
      await screen.findByText(/Trip start and end dates use the time zone in your preferences, Europe\/Paris/)
    ).toBeDefined();
    expect(screen.getByRole('link', { name: 'Change your time zone' }).getAttribute('href')).toBe('/#basic_info');
  });

  it('warns when assistants fall back to UTC', async () => {
    vi.mocked(tokensApi.getMcpStatus).mockResolvedValue({
      enabled: true,
      writeToolsEnabled: false,
      maxTokenDays: 0,
      path: '/api/surmai/mcp',
      timezone: 'UTC',
      timezoneFromProfile: false,
    });

    renderWithProviders(<McpTokens />);

    expect(await screen.findByText(/You have not set a time zone in your preferences/)).toBeDefined();
  });

  it("keeps new tokens within the site's lifetime limit", async () => {
    vi.mocked(tokensApi.getMcpStatus).mockResolvedValue({
      enabled: true,
      writeToolsEnabled: false,
      maxTokenDays: 30,
      path: '/api/surmai/mcp',
      timezone: 'Europe/Paris',
      timezoneFromProfile: true,
    });
    vi.mocked(tokensApi.createMcpToken).mockResolvedValue({
      id: 'token3',
      name: 'Short',
      tokenPrefix: 'surmai_mcp_New1',
      created: '2026-12-18 10:00:00.000Z',
      token: 'surmai_mcp_New1-the-whole-secret',
    });

    renderWithProviders(<McpTokens />);

    expect(
      await screen.findByText('On this site, tokens stop working at most 30 days after they are created.')
    ).toBeDefined();
    // a token that never expires on its own stops at the limit
    const row = screen.getByText('Claude on my laptop').closest('tr') as HTMLElement;
    expect(within(row).getByText('December 31, 2026')).toBeDefined();

    await userEvent.click(screen.getByRole('combobox', { name: 'Expires' }));
    expect(screen.queryByRole('option', { name: 'Never', hidden: true })).toBeNull();
    expect(screen.queryByRole('option', { name: '90 days', hidden: true })).toBeNull();
    await userEvent.click(await screen.findByRole('option', { name: '30 days', hidden: true }));

    await userEvent.type(screen.getByLabelText('Token name'), 'Short');
    await userEvent.click(screen.getByRole('button', { name: 'Create token' }));

    await waitFor(() => {
      expect(tokensApi.createMcpToken).toHaveBeenCalledWith('Short', 30, 'read');
    });
  });
});

describe('McpServerSettings', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.setSettingsForKey).mockResolvedValue(undefined as never);
  });

  it('turns the server on and keeps write tools off', async () => {
    vi.mocked(api.getSettingsForKey).mockResolvedValue({ enabled: false, writeToolsEnabled: false } as never);

    renderWithProviders(<McpServerSettings />);

    // the server's options only show once it is on, like the other assistant settings
    await userEvent.click(await screen.findByRole('switch', { name: 'Allow AI assistants to connect' }));
    expect(screen.queryByRole('switch', { name: 'Allow assistants to make changes' })).toBeNull();

    await waitFor(() => {
      expect(api.setSettingsForKey).toHaveBeenCalledWith('mcp_server', {
        enabled: true,
        writeToolsEnabled: false,
        maxTokenDays: 365,
      });
    });
  });

  it('turns write tools on once the server is on', async () => {
    vi.mocked(api.getSettingsForKey).mockResolvedValue({ enabled: true, writeToolsEnabled: false } as never);

    renderWithProviders(<McpServerSettings />);

    await userEvent.click(await screen.findByRole('switch', { name: 'Allow assistants to make changes' }));

    await waitFor(() => {
      expect(api.setSettingsForKey).toHaveBeenCalledWith('mcp_server', {
        enabled: true,
        writeToolsEnabled: true,
        maxTokenDays: 365,
      });
    });
  });

  it('says that the write tools need the datasets, and leads to them', async () => {
    vi.mocked(api.getSettingsForKey).mockResolvedValue({ enabled: true, writeToolsEnabled: false } as never);

    renderWithProviders(<McpServerSettings />);

    expect(await screen.findByText(/need the lists of places, airports and airlines/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Load them under Datasets' })).toHaveAttribute('href', '/#datasets');
  });

  it('lets the admin choose how long tokens may last', async () => {
    vi.mocked(api.getSettingsForKey).mockResolvedValue({
      enabled: true,
      writeToolsEnabled: false,
      maxTokenDays: 365,
    } as never);

    renderWithProviders(<McpServerSettings />);

    const lifetime = await screen.findByRole('combobox', { name: 'Longest a token can last' });
    expect(lifetime).toHaveValue('1 year');
    await userEvent.click(lifetime);
    await userEvent.click(await screen.findByRole('option', { name: 'No limit', hidden: true }));

    await waitFor(() => {
      expect(api.setSettingsForKey).toHaveBeenCalledWith('mcp_server', {
        enabled: true,
        writeToolsEnabled: false,
        maxTokenDays: 0,
      });
    });
  });
});
