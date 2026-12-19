import { MantineProvider } from '@mantine/core';
import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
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
    t: (_: string, fallback: string, values?: Record<string, string>) =>
      fallback.replace(/{{(\w+)}}/g, (_match, key) => values?.[key] ?? ''),
  }),
}));

const tokensApi = await import('@src/lib/api/pocketbase/mcpTokens.ts');
const api = await import('@src/lib/api');
const { McpTokens } = await import('@src/components/account/McpTokens.tsx');
const { McpServerSettings } = await import('@src/components/settings/McpServerSettings.tsx');

const renderWithProviders = (ui: ReactElement) =>
  render(
    <MantineProvider>
      <QueryClientProvider client={createTestQueryClient()}>{ui}</QueryClientProvider>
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
      path: '/api/surmai/mcp',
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
      expect(tokensApi.createMcpToken).toHaveBeenCalledWith('Desktop', 90);
    });
    expect((await screen.findByTestId('mcp-token-secret')).textContent).toBe('surmai_mcp_New1-the-whole-secret');
    expect(screen.getByText(/"Authorization": "Bearer surmai_mcp_New1-the-whole-secret"/)).toBeDefined();
    // the list is reloaded to show the new token
    expect(tokensApi.listMcpTokens).toHaveBeenCalledTimes(2);

    // closing the message forgets the secret
    await userEvent.click(within(screen.getByRole('alert')).getByRole('button', { name: 'Close' }));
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
      path: '/api/surmai/mcp',
    });
    vi.mocked(tokensApi.listMcpTokens).mockResolvedValue([]);

    renderWithProviders(<McpTokens />);

    expect(await screen.findByText('MCP server is off')).toBeDefined();
    expect(await screen.findByText('You have no tokens.')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Create token' })).toBeNull();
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

    const writes = await screen.findByRole('switch', { name: 'Allow assistants to make changes' });
    expect(writes).toBeDisabled();

    await userEvent.click(screen.getByRole('switch', { name: 'Allow AI assistants to connect' }));

    await waitFor(() => {
      expect(api.setSettingsForKey).toHaveBeenCalledWith('mcp_server', { enabled: true, writeToolsEnabled: false });
    });
  });

  it('turns write tools on once the server is on', async () => {
    vi.mocked(api.getSettingsForKey).mockResolvedValue({ enabled: true, writeToolsEnabled: false } as never);

    renderWithProviders(<McpServerSettings />);

    await userEvent.click(await screen.findByRole('switch', { name: 'Allow assistants to make changes' }));

    await waitFor(() => {
      expect(api.setSettingsForKey).toHaveBeenCalledWith('mcp_server', { enabled: true, writeToolsEnabled: true });
    });
  });
});
