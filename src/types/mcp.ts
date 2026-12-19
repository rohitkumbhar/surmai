// A personal access token for the MCP server, as the collection API lists it.
// The secret itself is never stored, so it is only in CreatedMcpToken.
export type McpToken = {
  id: string;
  name: string;
  tokenPrefix: string;
  expiresAt?: string;
  lastUsedAt?: string;
  created: string;
};

export type CreatedMcpToken = McpToken & {
  token: string;
};

export type McpStatus = {
  enabled: boolean;
  writeToolsEnabled: boolean;
  path: string;
};

export type McpServerSettings = {
  enabled: boolean;
  writeToolsEnabled: boolean;
};
