import { expect, it, vi } from 'vitest';

import { createMockPocketBase } from '@tests/unit/helpers/pocketbase';

import type { UserModel } from '@src/types/auth.ts';

const client = createMockPocketBase();
vi.mock('@src/lib/api/pocketbase/pocketbase', () => ({
  pb: client.pb,
  pbAdmin: client.pbAdmin,
  pocketBaseUrl: 'http://localhost',
  pocketBaseClients: { user: client.pb, admin: client.pbAdmin },
}));

const { setWhoCanSignUp, whoCanSignUp } = await import('@src/lib/api/pocketbase/settings');

it.each([
  [null, 'administrators'],
  [undefined, 'administrators'],
  ['', 'everyone'],
  // The rules tested in backend/hooks/sso_signup_test.go
  ['@request.context = "oauth2"', 'oidc'],
  ['@request.context != "oauth2"', 'public'],
  ['email ~ "@example.com"', 'custom'],
])('reads the rule %j as %s', (createRule, who) => {
  expect(whoCanSignUp({ createRule, oauth2: { enabled: true, providers: [{ name: 'oidc' }] } } as UserModel)).toBe(who);
});

it('reads letting in everyone as public signup while OIDC is off', () => {
  expect(whoCanSignUp({ createRule: '' })).toBe('public');
});

it.each([
  ['administrators', null, true],
  ['oidc', '@request.context = "oauth2"', false],
  ['public', '@request.context != "oauth2"', true],
  ['everyone', '', true],
] as const)('saves %s with its password login', (who, createRule, enabled) => {
  const update = vi.fn();
  Object.assign(client.pbAdmin, { collections: { update } });

  setWhoCanSignUp(who);

  expect(update).toHaveBeenCalledWith('users', { createRule, passwordAuth: { enabled } });
});
