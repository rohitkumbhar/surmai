import { pb } from '@src/lib/api/pocketbase/pocketbase.ts';

import type { CreatedMcpToken, McpStatus, McpToken } from '@src/types/mcp.ts';

// Personal access tokens let an AI assistant read the user's trips through the
// MCP server. Revoking a token deletes it.

export const getMcpStatus = (): Promise<McpStatus> => {
  return pb.send('/api/surmai/mcp-tokens/status', { method: 'GET' });
};

export const listMcpTokens = (): Promise<McpToken[]> => {
  return pb.collection('mcp_tokens').getFullList<McpToken>({ sort: '-created' });
};

export const createMcpToken = (name: string, expiresInDays: number): Promise<CreatedMcpToken> => {
  return pb.send('/api/surmai/mcp-tokens', { method: 'POST', body: { name, expiresInDays } });
};

export const revokeMcpToken = (id: string) => {
  return pb.collection('mcp_tokens').delete(id);
};
