// server/src/mcp/types.ts
// Phase 4 (item 12): MCP (Model Context Protocol) client types.
//
// A real MCP client connects to external MCP servers (uilora + 21st.dev) to
// search + retrieve UI components. API keys are NEVER hardcoded — each server
// declares the env var that holds its key (apiKeyEnv), and the client reads
// from process.env at runtime.

export type McpTransport = 'http' | 'stdio';

/** A built-in or connected MCP server definition. */
export interface McpServerDef {
  /** Stable id, e.g. '21st', 'uilora'. */
  id: string;
  /** Display name, e.g. '21st.dev'. */
  name: string;
  transport: McpTransport;
  description: string;
  // ── HTTP transport ──
  /** The MCP streamable-HTTP endpoint, e.g. 'https://21st.dev/api/mcp'. */
  url?: string;
  /** The header name for the API key, e.g. 'x-api-key'. */
  apiKeyHeader?: string;
  /** The env var holding the API key, e.g. 'MCP_21ST_API_KEY'. NOT the key itself. */
  apiKeyEnv?: string;
  // ── stdio transport ──
  /** The command to spawn, e.g. 'npx'. */
  command?: string;
  /** Args for the spawned command, e.g. ['-y', 'uilora@latest', 'mcp']. */
  args?: string[];
}

/** A tool an MCP server exposes (from tools/list). */
export interface McpTool {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
}

/** The result of invoking a tool (from tools/call). */
export interface McpInvokeResult {
  /** The concatenated text content from the tool's response. */
  content: string;
  /** True if the server reported the call as an error. */
  isError: boolean;
  /** The raw structured content (if any), beyond the text. */
  structured?: unknown;
}

/** Whether a server has its API key set in the environment. */
export interface McpServerStatus {
  def: McpServerDef;
  connected: boolean;   // key present (for servers that need one)
  hasKey: boolean;
}

/** JSON-RPC 2.0 request shape (what we send). */
export interface JsonRpcRequest {
  jsonrpc: '2.0';
  id: number;
  method: string;
  params?: Record<string, unknown>;
}

/** JSON-RPC 2.0 response shape (what we receive). */
export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id?: number;
  result?: {
    tools?: McpTool[];
    content?: { type: string; text?: string }[];
    isError?: boolean;
    [k: string]: unknown;
  };
  error?: { code: number; message: string };
}
