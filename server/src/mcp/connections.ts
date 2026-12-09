// server/src/mcp/connections.ts
// Phase 4 (item 12): persisted MCP server connections.
//
// "User approval is required before a connection is persisted" + "Connected
// libraries persist across sessions." This store records which built-in MCP
// servers the user has approved to connect. It persists to a JSON file
// (MCP_CONNECTIONS_PATH, default <cwd>/.data/mcp-connections.json) so it
// survives server restarts. The API key itself is read from process.env by
// the client (never stored here).

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const DEFAULT_PATH = resolve(process.cwd(), '.data', 'mcp-connections.json');

function storePath(): string {
  return process.env.MCP_CONNECTIONS_PATH || DEFAULT_PATH;
}

const connected = new Set<string>();
let loaded = false;

function ensureLoaded(): void {
  if (loaded) return;
  loaded = true;
  try {
    if (existsSync(storePath())) {
      const ids = JSON.parse(readFileSync(storePath(), 'utf8')) as string[];
      for (const id of ids) if (typeof id === 'string') connected.add(id);
    }
  } catch {
    // corrupt or missing — start empty
  }
}

function persist(): void {
  try {
    mkdirSync(dirname(storePath()), { recursive: true });
    writeFileSync(storePath(), JSON.stringify([...connected], null, 2));
  } catch (e) {
    console.warn(`[mcp] connection persist failed: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/** Whether a server id has been approved to connect. */
export function isConnected(id: string): boolean {
  ensureLoaded();
  return connected.has(id);
}

/** Approve a connection (user approval). Persists immediately. */
export function connect(id: string): void {
  ensureLoaded();
  connected.add(id);
  persist();
}

/** Revoke a connection. Returns true if it was connected. */
export function disconnect(id: string): boolean {
  ensureLoaded();
  const had = connected.delete(id);
  if (had) persist();
  return had;
}

/** All connected server ids. */
export function listConnected(): string[] {
  ensureLoaded();
  return [...connected];
}

/** Test-only: clear the in-memory set + force a reload from the file on the
 * next access (so persistence across reloads can be tested). Does not delete
 * the file. */
export function _resetConnectionsForTest(): void {
  connected.clear();
  loaded = false;
}
