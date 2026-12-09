// server/src/mcp/registry.ts
// Phase 4 (item 12): the built-in MCP server registry.
//
// Two servers, matching the plan's exit gate ("MCP connects to uilora and
// 21st.dev"):
//   - 21st.dev: streamable HTTP at https://21st.dev/api/mcp (x-api-key header).
//   - uilora: stdio via `npx uilora@latest mcp` (UILORA_API_KEY env).
//
// API keys are NEVER stored here — each server names the env var that holds the
// key (apiKeyEnv). The client reads from process.env at runtime. See
// server/.env.example for the variables to set.

import type { McpServerDef } from './types.js';

export const BUILTIN_MCP_SERVERS: readonly McpServerDef[] = [
  {
    id: '21st',
    name: '21st.dev',
    transport: 'http',
    url: 'https://21st.dev/api/mcp',
    apiKeyHeader: 'x-api-key',
    apiKeyEnv: 'MCP_21ST_API_KEY',
    description: '21st.dev component registry — search + fetch React/Tailwind UI components via MCP.',
  },
  {
    id: 'uilora',
    name: 'Uilora',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', 'uilora@latest', 'mcp'],
    apiKeyEnv: 'UILORA_API_KEY',
    description: 'Uilora UI component library + tools, exposed via a stdio MCP server.',
  },
];

/** Look up a built-in server definition by id. */
export function getMcpServerDef(id: string): McpServerDef | undefined {
  return BUILTIN_MCP_SERVERS.find((s) => s.id === id);
}

/** All built-in server ids. */
export function listMcpServerIds(): string[] {
  return BUILTIN_MCP_SERVERS.map((s) => s.id);
}
