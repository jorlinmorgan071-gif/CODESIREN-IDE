// server/src/routes/mcp.ts
// Phase 4 (item 12): MCP REST routes.
//
//   GET    /api/mcp/servers                   — list built-in MCP servers + status (hasKey, connected)
//   POST   /api/mcp/servers/:id/connect       — approve a connection (user approval; persisted)
//   DELETE /api/mcp/servers/:id/connect       — revoke a connection
//   GET    /api/mcp/servers/:id/tools         — list the tools a connected server exposes
//   POST   /api/mcp/servers/:id/invoke        — invoke a tool (body: { tool, args }) — e.g. component search
//
// All routes require auth. API keys are read from process.env by the client
// (never returned to the frontend). The connect route records user approval
// only — it does NOT store the key.

import { Router } from 'express';
import { requireAuth } from '../auth/middleware.js';
import { BUILTIN_MCP_SERVERS, getMcpServerDef } from '../mcp/registry.js';
import { listTools, invokeTool, serverStatus } from '../mcp/client.js';
import { isConnected, connect, disconnect } from '../mcp/connections.js';
import type { McpServerStatus } from '../mcp/types.js';

export const mcpRouter = Router();
mcpRouter.use(requireAuth);

function serialize(def: typeof BUILTIN_MCP_SERVERS[number]): McpServerStatus & { connected: boolean } {
  const status = serverStatus(def);
  return { ...status, connected: isConnected(def.id) };
}

/** GET /api/mcp/servers — list built-in servers + their connection/key status. */
mcpRouter.get('/servers', (_req, res) => {
  res.json({ servers: BUILTIN_MCP_SERVERS.map(serialize) });
});

/** POST /api/mcp/servers/:id/connect — approve a connection (persisted). */
mcpRouter.post('/servers/:id/connect', (req, res) => {
  const def = getMcpServerDef(req.params.id);
  if (!def) {
    res.status(404).json({ error: `Unknown MCP server: ${req.params.id}` });
    return;
  }
  connect(def.id);
  res.json({ ok: true, server: serialize(def) });
});

/** DELETE /api/mcp/servers/:id/connect — revoke a connection. */
mcpRouter.delete('/servers/:id/connect', (req, res) => {
  const def = getMcpServerDef(req.params.id);
  if (!def) {
    res.status(404).json({ error: `Unknown MCP server: ${req.params.id}` });
    return;
  }
  const had = disconnect(def.id);
  res.json({ ok: true, wasConnected: had, server: serialize(def) });
});

/** GET /api/mcp/servers/:id/tools — list tools (requires connection + key). */
mcpRouter.get('/servers/:id/tools', async (req, res) => {
  const def = getMcpServerDef(req.params.id);
  if (!def) {
    res.status(404).json({ error: `Unknown MCP server: ${req.params.id}` });
    return;
  }
  if (!isConnected(def.id)) {
    res.status(409).json({ error: `Server ${def.id} is not connected. Approve the connection first.` });
    return;
  }
  const status = serverStatus(def);
  if (!status.hasKey) {
    res.status(409).json({ error: `Server ${def.id} has no API key in env (${def.apiKeyEnv ?? 'none'}).` });
    return;
  }
  try {
    const tools = await listTools(def);
    res.json({ server: def.id, tools });
  } catch (err: any) {
    res.status(502).json({ error: `MCP tools/list on ${def.id} failed: ${err.message}` });
  }
});

/** POST /api/mcp/servers/:id/invoke — invoke a tool (body: { tool, args }). */
mcpRouter.post('/servers/:id/invoke', async (req, res) => {
  const def = getMcpServerDef(req.params.id);
  if (!def) {
    res.status(404).json({ error: `Unknown MCP server: ${req.params.id}` });
    return;
  }
  if (!isConnected(def.id)) {
    res.status(409).json({ error: `Server ${def.id} is not connected.` });
    return;
  }
  const status = serverStatus(def);
  if (!status.hasKey) {
    res.status(409).json({ error: `Server ${def.id} has no API key in env (${def.apiKeyEnv ?? 'none'}).` });
    return;
  }
  const tool = typeof req.body?.tool === 'string' ? req.body.tool : '';
  const args = (req.body?.args && typeof req.body.args === 'object') ? req.body.args as Record<string, unknown> : {};
  if (!tool) {
    res.status(400).json({ error: 'Body must include { tool, args }.' });
    return;
  }
  try {
    const result = await invokeTool(def, tool, args);
    res.json({ server: def.id, tool, result });
  } catch (err: any) {
    res.status(502).json({ error: `MCP tools/call (${tool}) on ${def.id} failed: ${err.message}` });
  }
});
