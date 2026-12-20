// A personal access token for the MCP server, as the collection API lists it.
// The secret itself is never stored, so it is only in CreatedMcpToken.
export type McpTokenScope = 'read' | 'read_write';

export type McpToken = {
  id: string;
  name: string;
  tokenPrefix: string;
  // read tokens never get the write tools; tokens made before scopes are read
  scope?: McpTokenScope;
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
  // the longest a token lasts, in days from its creation; 0 means no limit
  maxTokenDays: number;
  path: string;
  // the time zone the tools give dates and times in, and whether it comes from
  // the user's preferences rather than the UTC fallback
  timezone?: string;
  timezoneFromProfile?: boolean;
};

export type McpServerSettings = {
  enabled: boolean;
  writeToolsEnabled: boolean;
  maxTokenDays?: number;
};
