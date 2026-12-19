import { expect, test } from '@tests/e2e/fixtures/test';

import type { APIRequestContext } from '@playwright/test';

// Calls a tool on the MCP endpoint the way an assistant would.
const callTool = (request: APIRequestContext, token: string, name: string, args: Record<string, unknown> = {}) =>
  request.post('/api/surmai/mcp', {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json, text/event-stream',
      'Content-Type': 'application/json',
      'MCP-Protocol-Version': '2025-11-25',
    },
    data: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
  });

test.describe('Assistant access tokens', () => {
  test.beforeEach(async ({ api }) => {
    // The setting is shared by the whole instance and other workers may be in
    // this spec too, so it is only ever turned on here, never off.
    await api.writeSetting('mcp_server', { enabled: true, writeToolsEnabled: false });
  });

  test('creates a token that reads the trips, and revokes it', async ({ page, user, signIn, createTrip, request }) => {
    const trip = await createTrip();

    await signIn(page, user);
    await page.goto('/profile#assistants');

    await page.getByRole('textbox', { name: 'Token name' }).fill('Claude on my laptop');
    await page.getByRole('button', { name: 'Create token' }).click();

    const secret = page.getByTestId('mcp-token-secret');
    await expect(secret).toContainText('surmai_mcp_');
    const token = (await secret.textContent()) as string;
    await expect(page.getByRole('row', { name: /Claude on my laptop/ })).toBeVisible();

    // the token reads the user's trips
    const listed = await callTool(request, token, 'list_trips');
    expect(listed.status()).toBe(200);
    expect(await listed.text()).toContain(trip.name);

    await page.getByRole('button', { name: 'Revoke Claude on my laptop' }).click();
    const revoked = page.waitForResponse(
      (response) =>
        response.url().includes('/api/collections/mcp_tokens/records/') &&
        response.request().method() === 'DELETE' &&
        response.ok()
    );
    await page.getByRole('dialog').getByRole('button', { name: 'Revoke token' }).click();
    await revoked;

    await expect(page.getByRole('row', { name: /Claude on my laptop/ })).toBeHidden();
    const rejected = await callTool(request, token, 'list_trips');
    expect(rejected.status()).toBe(401);
    // the refusal comes from the MCP server, and the user stays signed in to the app
    expect(rejected.headers()['www-authenticate']).toContain('invalid_token');
    await page.reload();
    await expect(page.getByRole('textbox', { name: 'Token name' })).toBeVisible();
  });
});
