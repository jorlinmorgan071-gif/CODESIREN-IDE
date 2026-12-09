"use client";

// app/src/components/settings/McpConnectPanel.tsx
// Phase 4 follow-up (item 12): the MCP connect-prompt UI.
//
// Lists the built-in MCP servers (21st.dev, Uilora) + their connection/key
// status, and prompts the user to approve each connection using the Kokonut
// `ai-connect` component. Once connected, the server's tools are listed as the
// granted scopes. A Disconnect button revokes the connection.
//
// Wired to the real REST surface in server/src/routes/mcp.ts:
//   GET    /api/mcp/servers
//   POST   /api/mcp/servers/:id/connect   — approve (user approval; persisted)
//   DELETE /api/mcp/servers/:id/connect   — revoke
//   GET    /api/mcp/servers/:id/tools     — list tools a connected server exposes

import { useCallback, useEffect, useState } from 'react';
import { Plug, RefreshCw, Loader2 } from 'lucide-react';
import { api, type McpServerSummary } from '@/lib/api';
import AIConnect from '@/components/kokonutui/ai-connect';

// A distinct brand colour per server so the AIConnect tiles are distinguishable.
const SERVER_COLORS: Record<string, string> = {
  '21st': '#6366f1',   // indigo
  'uilora': '#0ea5e9', // sky
};

export function McpConnectPanel() {
  const [servers, setServers] = useState<McpServerSummary[]>([]);
  const [tools, setTools] = useState<Record<string, { name: string; description?: string }[]>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const { servers: list } = await api.listMcpServers();
    setServers(list);
    // For each connected server with a key, fetch its tools (best-effort — a
    // server may be approved + keyed but currently unreachable).
    const entries = await Promise.all(
      list.filter(s => s.connected && s.hasKey).map(async s => {
        try {
          const { tools } = await api.listMcpTools(s.def.id);
          return [s.def.id, tools] as const;
        } catch {
          return [s.def.id, []] as const;
        }
      }),
    );
    setTools(Object.fromEntries(entries));
  }, []);

  useEffect(() => {
    refresh()
      .catch(e => setError(e instanceof Error ? e.message : String(e)))
      .finally(() => setLoading(false));
  }, [refresh]);

  // onConnect for the AIConnect card. Propagates errors (e.g. a 409 "no key"
  // if the key was removed after load) so the card shows them.
  const handleConnect = async (id: string) => {
    setBusyId(id);
    try {
      await api.connectMcpServer(id);
      await refresh();
    } finally {
      setBusyId(null);
    }
  };

  const handleDisconnect = async (id: string) => {
    setBusyId(id);
    try {
      await api.disconnectMcpServer(id);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyId(null);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-[12px]" style={{ color: 'var(--steel-silver)' }}>
        <Loader2 className="size-4 animate-spin" /> Loading MCP servers…
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-3 rounded-lg text-[12px]" style={{ backgroundColor: 'var(--surface-dark)', border: '1px solid var(--border-subtle)', color: 'var(--bright-silver)' }}>
        <p style={{ color: 'var(--siren-red)' }}>{error}</p>
        <button
          onClick={() => { setError(null); setLoading(true); refresh().finally(() => setLoading(false)); }}
          className="mt-2 underline"
          style={{ color: 'var(--steel-silver)' }}
        >
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-[13px] font-medium flex items-center gap-1.5" style={{ color: 'var(--bright-silver)' }}>
            <Plug className="size-3.5" /> MCP Connections
          </h3>
          <p className="text-[11px] mt-0.5" style={{ color: 'var(--steel-silver)' }}>
            Approve a connection to let the agent use an MCP server's tools. API keys stay on the server.
          </p>
        </div>
        <button onClick={() => refresh()} className="text-[11px] flex items-center gap-1" style={{ color: 'var(--steel-silver)' }}>
          <RefreshCw className="size-3" /> Refresh
        </button>
      </div>

      {servers.map(s => {
        const color = SERVER_COLORS[s.def.id] ?? '#6366f1';
        // Driven status: done = connected; needs-access = ready to approve;
        // error = no key (the user must add it to server/.env).
        const status: 'needs-access' | 'done' | 'error' =
          s.connected ? 'done' : (s.hasKey ? 'needs-access' : 'error');
        const serverTools = tools[s.def.id] ?? [];
        const scopes = serverTools.length
          ? serverTools.slice(0, 4).map(t => ({ label: t.name }))
          : [{ label: `Access ${s.def.name} tools` }];
        return (
          <div key={s.def.id} className="space-y-2">
            <AIConnect
              app={s.def.name}
              appColor={color}
              reason={`to let Code Siren's agent use ${s.def.name} — ${s.def.description}`}
              status={status}
              error={!s.hasKey ? `No API key in env (${s.def.apiKeyEnv ?? 'none'}). Add it to server/.env to enable.` : undefined}
              scopes={scopes}
              running={`Connecting to ${s.def.name}`}
              done={`Connected to ${s.def.name}`}
              onConnect={async () => { await handleConnect(s.def.id); }}
            />
            {s.connected && (
              <button
                onClick={() => handleDisconnect(s.def.id)}
                disabled={busyId === s.def.id}
                className="text-[11px] px-2 py-1 rounded disabled:opacity-50"
                style={{ border: '1px solid var(--border-subtle)', color: 'var(--steel-silver)' }}
              >
                {busyId === s.def.id ? 'Disconnecting…' : 'Disconnect'}
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
