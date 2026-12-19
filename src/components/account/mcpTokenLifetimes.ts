import type { TFunction } from 'i18next';

// How long an MCP access token may last, in days. The admin picks the longest
// one for the site, and users pick from those up to it. 0 means no limit, or,
// for a token, that it never expires.
export const MCP_TOKEN_LIFETIMES = [30, 90, 180, 365];

// The site's limit when the admin has not chosen one. It matches the backend.
export const DEFAULT_MAX_TOKEN_DAYS = 365;

export const lifetimeLabel = (t: TFunction, days: number) => {
  switch (days) {
    case 0:
      return t('mcp_token_expiry_never', 'Never');
    case 30:
      return t('mcp_token_expiry_30', '30 days');
    case 90:
      return t('mcp_token_expiry_90', '90 days');
    case 180:
      return t('mcp_token_expiry_180', '180 days');
    case 365:
      return t('mcp_token_expiry_365', '1 year');
    default:
      return t('mcp_token_expiry_days', '{{count}} days', { count: days });
  }
};

// The lifetimes a user can choose under the site's limit, longest last.
export const allowedLifetimes = (maxTokenDays: number) => {
  if (maxTokenDays <= 0) {
    return [...MCP_TOKEN_LIFETIMES, 0];
  }
  const allowed = MCP_TOKEN_LIFETIMES.filter((days) => days <= maxTokenDays);
  return allowed.includes(maxTokenDays) ? allowed : [...allowed, maxTokenDays];
};

// When a token stops working: its own expiry, or the site's limit counted from
// its creation, whichever is sooner. Undefined means never.
export const effectiveExpiry = (token: { created: string; expiresAt?: string }, maxTokenDays: number) => {
  const own = token.expiresAt ? new Date(token.expiresAt.replace(' ', 'T')) : undefined;
  if (maxTokenDays <= 0) {
    return own;
  }
  const limit = new Date(token.created.replace(' ', 'T'));
  limit.setUTCDate(limit.getUTCDate() + maxTokenDays);
  return own && own < limit ? own : limit;
};
