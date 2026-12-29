import { expect, it, vi } from 'vitest';

import { createMockPocketBase } from '@tests/unit/helpers/pocketbase';

const client = createMockPocketBase();
vi.mock('@src/lib/api/pocketbase/pocketbase', () => ({
  pb: client.pb,
  pbAdmin: client.pbAdmin,
  pocketBaseUrl: 'http://localhost',
  pocketBaseClients: { user: client.pb, admin: client.pbAdmin },
}));

const { whoCanSignUp } = await import('@src/lib/api/pocketbase/settings');

it.each([
  [null, 'administrators'],
  [undefined, 'administrators'],
  ['', 'everyone'],
  // The rule tested in backend/hooks/sso_signup_test.go
  ['@request.context = "oauth2"', 'sso'],
  ['email ~ "@example.com"', 'custom'],
])('reads the rule %j as %s', (createRule, who) => {
  expect(whoCanSignUp({ createRule })).toBe(who);
});
