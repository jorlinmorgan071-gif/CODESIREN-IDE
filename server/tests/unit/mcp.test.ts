// server/tests/unit/mcp.test.ts
// Phase 4 (item 12): MCP client + registry + connections store.
//
// Tests the HTTP + stdio transports with injected mock transports (no network,
// no process spawn), the built-in registry (21st + uilora, no hardcoded keys),
// + the persisted connections store. The route layer is tested separately.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  listToolsHttp, invokeToolHttp, listToolsStdio, invokeToolStdio,
  resolveApiKey, serverStatus,
  type HttpTransport, type StdioSpawn,
} from '../../src/mcp/client.js';
import { BUILTIN_MCP_SERVERS, getMcpServerDef } from '../../src/mcp/registry.js';
import { connect, disconnect, isConnected, listConnected, _resetConnectionsForTest } from '../../src/mcp/connections.js';
import type { McpServerDef, JsonRpcResponse } from '../../src/mcp/types.js';

const httpDef: McpServerDef = { id: 'test-http', name: 'Test HTTP', description: 'test http server', transport: 'http', url: 'https://example.test/mcp', apiKeyHeader: 'x-api-key', apiKeyEnv: 'TEST_MCP_KEY' };
const stdioDef: McpServerDef = { id: 'test-stdio', name: 'Test Stdio', description: 'test stdio server', transport: 'stdio', command: 'echo', args: [], apiKeyEnv: 'TEST_STDIO_KEY' };

/** Mock HTTP transport: returns a canned JSON-RPC response per method, echoing
 * the request's id so the client can match responses. */
function mockHttp(responsesByMethod: Record<string, JsonRpcResponse>): HttpTransport {
  return async (_url, _headers, body) => {
    const req = body as { method: string; id?: number };
    const resp = responsesByMethod[req.method];
    return { status: 200, headers: {}, text: JSON.stringify({ ...resp, id: req.id }) };
  };
}

/** Mock stdio spawn: responds to each request (by method) with a canned
 * JSON-RPC response, echoing the request's id. */
function mockStdio(responsesByMethod: Record<string, JsonRpcResponse>): StdioSpawn {
  return () => {
    const cbs: Array<(line: string) => void> = [];
    return {
      write: (line) => {
        try {
          const req = JSON.parse(line);
          if (req.id != null && responsesByMethod[req.method]) {
            const respLine = JSON.stringify({ ...responsesByMethod[req.method], id: req.id });
            for (const cb of cbs) cb(respLine);
          }
        } catch { /* ignore */ }
      },
      onLine: (cb) => { cbs.push(cb); },
      close: () => Promise.resolve(),
    };
  };
}

describe('Phase 4 (item 12): MCP client — HTTP transport', () => {
  beforeEach(() => { process.env.TEST_MCP_KEY = 'test-key-123'; });
  afterEach(() => { delete process.env.TEST_MCP_KEY; });

  it('listToolsHttp returns the tools from tools/list', async () => {
    const transport = mockHttp({
      initialize: { jsonrpc: '2.0', result: {} },
      'tools/list': { jsonrpc: '2.0', result: { tools: [{ name: 'search', description: 'search components' }, { name: 'get_component' }] } },
    });
    const tools = await listToolsHttp(httpDef, transport);
    expect(tools).toHaveLength(2);
    expect(tools[0].name).toBe('search');
  });

  it('listToolsHttp parses an SSE (text/event-stream) response', async () => {
    const sse: HttpTransport = async (_url, _h, body) => {
      const req = body as { method: string; id?: number };
      const result = req.method === 'tools/list' ? { tools: [{ name: 'sse-tool' }] } : {};
      const payload = JSON.stringify({ jsonrpc: '2.0', id: req.id, result });
      return { status: 200, headers: {}, text: `event: message\ndata: ${payload}\n\n` };
    };
    const tools = await listToolsHttp(httpDef, sse);
    expect(tools[0].name).toBe('sse-tool');
  });

  it('invokeToolHttp returns the content from tools/call', async () => {
    const transport = mockHttp({
      initialize: { jsonrpc: '2.0', result: {} },
      'tools/call': { jsonrpc: '2.0', result: { content: [{ type: 'text', text: '<button>Click</button>' }] } },
    });
    const result = await invokeToolHttp(httpDef, 'search', { query: 'button' }, transport);
    expect(result.content).toContain('<button>');
    expect(result.isError).toBe(false);
  });

  it('listToolsHttp surfaces a server error response', async () => {
    const transport = mockHttp({
      initialize: { jsonrpc: '2.0', result: {} },
      'tools/list': { jsonrpc: '2.0', error: { code: -32601, message: 'method not found' } },
    });
    await expect(listToolsHttp(httpDef, transport)).rejects.toThrow(/method not found/);
  });

  it('resolveApiKey reads from process.env (never hardcoded)', () => {
    expect(resolveApiKey(httpDef)).toBe('test-key-123');
    delete process.env.TEST_MCP_KEY;
    expect(resolveApiKey(httpDef)).toBeUndefined();
  });

  it('serverStatus reports hasKey from env', () => {
    expect(serverStatus(httpDef).hasKey).toBe(true);
    delete process.env.TEST_MCP_KEY;
    expect(serverStatus(httpDef).hasKey).toBe(false);
  });
});

describe('Phase 4 (item 12): MCP client — stdio transport', () => {
  it('listToolsStdio returns tools (after the init handshake)', async () => {
    const spawn = mockStdio({
      initialize: { jsonrpc: '2.0', result: {} },
      'tools/list': { jsonrpc: '2.0', result: { tools: [{ name: 'uilora-search' }] } },
    });
    const tools = await listToolsStdio(stdioDef, spawn);
    expect(tools[0].name).toBe('uilora-search');
  });

  it('invokeToolStdio returns the content from tools/call', async () => {
    const spawn = mockStdio({
      initialize: { jsonrpc: '2.0', result: {} },
      'tools/call': { jsonrpc: '2.0', result: { content: [{ type: 'text', text: 'component source' }] } },
    });
    const result = await invokeToolStdio(stdioDef, 'get', { name: 'button' }, spawn);
    expect(result.content).toBe('component source');
  });
});

describe('Phase 4 (item 12): MCP registry — exit-gate servers + no hardcoded keys', () => {
  it('BUILTIN_MCP_SERVERS includes 21st + uilora', () => {
    const ids = BUILTIN_MCP_SERVERS.map((s) => s.id);
    expect(ids).toContain('21st');
    expect(ids).toContain('uilora');
  });

  it('21st is HTTP with x-api-key header; uilora is stdio via npx', () => {
    const s = getMcpServerDef('21st')!;
    expect(s.transport).toBe('http');
    expect(s.apiKeyHeader).toBe('x-api-key');
    expect(s.url).toBe('https://21st.dev/api/mcp');
    const u = getMcpServerDef('uilora')!;
    expect(u.transport).toBe('stdio');
    expect(u.command).toBe('npx');
  });

  it('no built-in server definition contains an API key value (only env-var NAMES)', () => {
    for (const s of BUILTIN_MCP_SERVERS) {
      const serialized = JSON.stringify(s);
      expect(serialized).not.toMatch(/sk-[a-z0-9_-]{10,}/i);
      expect(serialized).not.toMatch(/21st_sk_/);
      // apiKeyEnv must be a NAME (uppercase identifier), not a value.
      if (s.apiKeyEnv) expect(s.apiKeyEnv).toMatch(/^[A-Z][A-Z0-9_]*$/);
    }
  });
});

describe('Phase 4 (item 12): MCP connections store (persisted)', () => {
  beforeEach(() => {
    process.env.MCP_CONNECTIONS_PATH = `/tmp/mcp-conn-test-${Date.now()}-${Math.random().toString(36).slice(2)}.json`;
    _resetConnectionsForTest();
  });
  afterEach(() => { delete process.env.MCP_CONNECTIONS_PATH; });

  it('connect persists + isConnected reflects it', () => {
    expect(isConnected('21st')).toBe(false);
    connect('21st');
    expect(isConnected('21st')).toBe(true);
    expect(listConnected()).toContain('21st');
  });

  it('disconnect removes the connection', () => {
    connect('uilora');
    expect(disconnect('uilora')).toBe(true);
    expect(isConnected('uilora')).toBe(false);
  });

  it('disconnect returns false for a server that was never connected', () => {
    expect(disconnect('21st')).toBe(false);
  });

  it('connections persist across a store reload (file persistence — exit gate)', () => {
    connect('21st');
    // Simulate a server restart: clear the in-memory set + force a reload.
    _resetConnectionsForTest();
    // isConnected triggers ensureLoaded, which reloads from the file.
    expect(isConnected('21st')).toBe(true);
  });
});
