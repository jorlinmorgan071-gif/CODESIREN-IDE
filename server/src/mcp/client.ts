// server/src/mcp/client.ts
// Phase 4 (item 12): a real MCP (Model Context Protocol) client.
//
// Connects to external MCP servers over two transports:
//   - streamable HTTP (21st.dev): JSON-RPC 2.0 POSTed to the server URL, with
//     the API key in a header. Handles both JSON + SSE (text/event-stream)
//     responses, and captures the Mcp-Session-Id for the init handshake.
//   - stdio (uilora): spawns `npx uilora@latest mcp` and exchanges newline-
//     delimited JSON-RPC over stdin/stdout, including the initialize ->
//     notifications/initialized -> tools/list handshake.
//
// API keys are NEVER hardcoded — resolveApiKey() reads them from process.env
// at runtime, using the env-var name declared on each server definition.
//
// Both transports are dependency-injected (HttpTransport / StdioSpawn) so the
// client is fully testable without network or process spawns: the tests pass a
// mock transport/spawn that returns canned JSON-RPC responses.

import { spawn as cpSpawn } from 'node:child_process';
import type {
  McpServerDef, McpTool, McpInvokeResult, McpServerStatus,
  JsonRpcRequest, JsonRpcResponse,
} from './types.js';

let rpcId = 0;

/** Resolve the API key for a server from process.env (never hardcoded). */
export function resolveApiKey(def: McpServerDef): string | undefined {
  return def.apiKeyEnv ? process.env[def.apiKeyEnv] : undefined;
}

/** Whether a server has its API key configured in the environment. */
export function serverStatus(def: McpServerDef): McpServerStatus {
  const hasKey = !def.apiKeyEnv || !!process.env[def.apiKeyEnv];
  return { def, connected: hasKey, hasKey };
}

// ── HTTP transport ───────────────────────────────────────────────────────

/** An injectable HTTP transport. Returns status, response headers (lowercased),
 * and the response body text. The default uses global fetch. */
export type HttpTransport = (
  url: string,
  headers: Record<string, string>,
  body: unknown,
) => Promise<{ status: number; headers: Record<string, string>; text: string }>;

export const defaultHttp: HttpTransport = async (url, headers, body) => {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...headers },
    body: JSON.stringify(body),
  });
  const h: Record<string, string> = {};
  res.headers.forEach((v, k) => { h[k.toLowerCase()] = v; });
  return { status: res.status, headers: h, text: await res.text() };
};

/** Parse a JSON-RPC response that may be plain JSON OR an SSE event stream
 * (text/event-stream with `data:` lines). For SSE, take the last data line. */
function parseResponse(text: string): JsonRpcResponse {
  const trimmed = text.trim();
  if (trimmed.startsWith('data:') || trimmed.includes('\ndata:')) {
    const lines = trimmed.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim());
    const last = lines[lines.length - 1];
    if (last) return JSON.parse(last) as JsonRpcResponse;
  }
  return JSON.parse(trimmed) as JsonRpcResponse;
}

function initRequest(id: number): JsonRpcRequest {
  return {
    jsonrpc: '2.0', id,
    method: 'initialize',
    params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'code-siren', version: '1.0' } },
  };
}

/** Send a sequence of JSON-RPC requests over HTTP, capturing the session id. */
async function httpRpc(
  def: McpServerDef,
  requests: JsonRpcRequest[],
  transport: HttpTransport,
): Promise<JsonRpcResponse[]> {
  if (!def.url) throw new Error(`MCP server ${def.id} (${def.name}) has no URL`);
  const baseHeaders: Record<string, string> = {};
  const key = resolveApiKey(def);
  if (key && def.apiKeyHeader) baseHeaders[def.apiKeyHeader] = key;
  let sessionId: string | undefined;
  const responses: JsonRpcResponse[] = [];
  for (const req of requests) {
    const headers = { ...baseHeaders };
    if (sessionId) headers['mcp-session-id'] = sessionId;
    const { status, headers: respHeaders, text } = await transport(def.url, headers, req);
    if (status >= 400) throw new Error(`MCP ${req.method} on ${def.id} failed: HTTP ${status}`);
    if (respHeaders['mcp-session-id']) sessionId = respHeaders['mcp-session-id'];
    responses.push(parseResponse(text));
  }
  return responses;
}

/** List tools from an HTTP MCP server (initialize + tools/list). */
export async function listToolsHttp(def: McpServerDef, transport: HttpTransport = defaultHttp): Promise<McpTool[]> {
  const initId = ++rpcId;
  const listId = ++rpcId;
  const responses = await httpRpc(def, [initRequest(initId), { jsonrpc: '2.0', id: listId, method: 'tools/list', params: {} }], transport);
  const listResp = responses.find((r) => r.id === listId);
  if (listResp?.error) throw new Error(`MCP tools/list on ${def.id} error: ${listResp.error.message}`);
  return listResp?.result?.tools ?? [];
}

/** Invoke a tool on an HTTP MCP server (initialize + tools/call). */
export async function invokeToolHttp(
  def: McpServerDef,
  toolName: string,
  args: Record<string, unknown>,
  transport: HttpTransport = defaultHttp,
): Promise<McpInvokeResult> {
  const initId = ++rpcId;
  const callId = ++rpcId;
  const responses = await httpRpc(def, [
    initRequest(initId),
    { jsonrpc: '2.0', id: callId, method: 'tools/call', params: { name: toolName, arguments: args } },
  ], transport);
  const callResp = responses.find((r) => r.id === callId);
  if (callResp?.error) throw new Error(`MCP tools/call (${toolName}) on ${def.id} error: ${callResp.error.message}`);
  const content = callResp?.result?.content?.map((c) => c.text ?? '').join('') ?? '';
  return { content, isError: callResp?.result?.isError ?? false, structured: callResp?.result };
}

// ── stdio transport ──────────────────────────────────────────────────────

/** A handle to a spawned stdio MCP server. Injectable for testing. */
export interface StdioHandle {
  /** Write a line (newline-delimited JSON-RPC) to the server's stdin. */
  write(line: string): void;
  /** Register a callback for each line emitted on stdout. */
  onLine(cb: (line: string) => void): void;
  /** Kill the process + resolve when it exits. */
  close(): Promise<void>;
}
export type StdioSpawn = (def: McpServerDef) => StdioHandle;

/** Default stdio spawn: uses child_process.spawn, line-buffers stdout. */
export const defaultStdioSpawn: StdioSpawn = (def) => {
  const env = { ...process.env };
  const proc = cpSpawn(def.command ?? 'npx', def.args ?? [], { env, stdio: ['pipe', 'pipe', 'pipe'] });
  const lineListeners: Array<(line: string) => void> = [];
  let buffer = '';
  proc.stdout.on('data', (chunk: Buffer) => {
    buffer += chunk.toString();
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) for (const cb of lineListeners) cb(line);
  });
  return {
    write: (line) => { proc.stdin.write(line + '\n'); },
    onLine: (cb) => { lineListeners.push(cb); },
    close: () => new Promise<void>((resolve) => {
      proc.on('exit', () => resolve());
      proc.kill();
    }),
  };
};

/** A message that may be a request (with id, await a response) or a
 * notification (no id, fire-and-forget). */
type StdioMessage = JsonRpcRequest | { jsonrpc: '2.0'; method: string; params?: Record<string, unknown> };

/** Exchange a sequence of JSON-RPC messages over stdio. Requests (with id)
 * await their matching response; notifications are sent without waiting. */
async function stdioRpc(def: McpServerDef, messages: StdioMessage[], spawn: StdioSpawn): Promise<JsonRpcResponse[]> {
  const handle = spawn(def);
  const pending = new Map<number, (r: JsonRpcResponse) => void>();
  const responses: JsonRpcResponse[] = [];
  handle.onLine((line) => {
    if (!line.trim()) return;
    try {
      const msg = JSON.parse(line) as JsonRpcResponse;
      if (msg.id != null && pending.has(msg.id)) pending.get(msg.id)!(msg);
    } catch { /* ignore non-JSON lines (server logs, etc.) */ }
  });
  for (const msg of messages) {
    if ('id' in msg && msg.id != null) {
      const promise = new Promise<JsonRpcResponse>((resolve) => pending.set(msg.id, resolve));
      handle.write(JSON.stringify(msg));
      responses.push(await promise);
    } else {
      handle.write(JSON.stringify(msg));
    }
  }
  await handle.close();
  return responses;
}

/** List tools from a stdio MCP server (initialize -> initialized -> tools/list). */
export async function listToolsStdio(def: McpServerDef, spawn: StdioSpawn = defaultStdioSpawn): Promise<McpTool[]> {
  const initId = ++rpcId;
  const listId = ++rpcId;
  const responses = await stdioRpc(def, [
    initRequest(initId),
    { jsonrpc: '2.0', method: 'notifications/initialized', params: {} },
    { jsonrpc: '2.0', id: listId, method: 'tools/list', params: {} },
  ], spawn);
  const listResp = responses.find((r) => r.id === listId);
  if (listResp?.error) throw new Error(`MCP tools/list on ${def.id} error: ${listResp.error.message}`);
  return listResp?.result?.tools ?? [];
}

/** Invoke a tool on a stdio MCP server (initialize -> initialized -> tools/call). */
export async function invokeToolStdio(
  def: McpServerDef,
  toolName: string,
  args: Record<string, unknown>,
  spawn: StdioSpawn = defaultStdioSpawn,
): Promise<McpInvokeResult> {
  const initId = ++rpcId;
  const callId = ++rpcId;
  const responses = await stdioRpc(def, [
    initRequest(initId),
    { jsonrpc: '2.0', method: 'notifications/initialized', params: {} },
    { jsonrpc: '2.0', id: callId, method: 'tools/call', params: { name: toolName, arguments: args } },
  ], spawn);
  const callResp = responses.find((r) => r.id === callId);
  if (callResp?.error) throw new Error(`MCP tools/call (${toolName}) on ${def.id} error: ${callResp.error.message}`);
  const content = callResp?.result?.content?.map((c) => c.text ?? '').join('') ?? '';
  return { content, isError: callResp?.result?.isError ?? false, structured: callResp?.result };
}

// ── unified dispatch ─────────────────────────────────────────────────────

export interface McpClientOpts {
  http?: HttpTransport;
  stdio?: StdioSpawn;
}

/** List tools from any MCP server, dispatching on its transport. */
export async function listTools(def: McpServerDef, opts: McpClientOpts = {}): Promise<McpTool[]> {
  if (def.transport === 'http') return listToolsHttp(def, opts.http);
  if (def.transport === 'stdio') return listToolsStdio(def, opts.stdio);
  throw new Error(`MCP server ${def.id}: unknown transport ${String(def.transport)}`);
}

/** Invoke a tool on any MCP server, dispatching on its transport. */
export async function invokeTool(
  def: McpServerDef,
  toolName: string,
  args: Record<string, unknown>,
  opts: McpClientOpts = {},
): Promise<McpInvokeResult> {
  if (def.transport === 'http') return invokeToolHttp(def, toolName, args, opts.http);
  if (def.transport === 'stdio') return invokeToolStdio(def, toolName, args, opts.stdio);
  throw new Error(`MCP server ${def.id}: unknown transport ${String(def.transport)}`);
}
