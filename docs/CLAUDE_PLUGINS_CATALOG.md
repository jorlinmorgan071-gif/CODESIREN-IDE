# 34 Free Claude Code Plugins — Code Siren Integration Catalog

> **Purpose:** Maps each of the 34 free Claude Code plugins (from the user-supplied PDF) to Code Siren's existing capabilities. Where a plugin maps to a feature Code Siren already has, the mapping is noted. Where it doesn't, the plugin is listed as "MCP-integrable" — Code Siren's MCP client (`server/src/mcp/client.ts`) can connect to it the same way it connects to uilora and 21st.dev.
>
> **Rule:** No decorative stubs. A plugin is only wired if it adds real capability Code Siren doesn't have. The catalog is the source of truth for which plugins are integrated and which are available to add on demand.

---

## Integrated (Code Siren already does this)

| # | Plugin | Category | Code Siren Equivalent | Status |
|---|--------|----------|-----------------------|--------|
| 1 | Ponytail | Code Quality | Architect + CodeReview agents (only write what's needed) | INTEGRATED |
| 3 | Elephant Goldfish Model | Code Review | CodeReviewAgent + Plan Review panel (`PlanReviewPanel.tsx`) | INTEGRATED |
| 5 | Claude Code Setup | Setup | `server/scripts/doctor.ts` (12+ checks) + `preflight.ts` | INTEGRATED |
| 9 | Playwright MCP | Browser Testing | `playwright-client.ts` — real Playwright, press-and-hold approval | INTEGRATED |
| 10 | Karpathy Skills | Coding Rules | `AGENTS.md` + `UNIFIED_PERSONA` prepended to every agent | INTEGRATED |
| 11 | Security Audit (Cloudflare) | Security | Ghost Mode — 3 real scanners (perf anti-patterns, secrets, dep vulns) | INTEGRATED |
| 12 | Graphify | Codebase Map | `server/src/changes/impact.ts` — real TS compiler API graph traversal | INTEGRATED |
| 16 | Everything Claude Code | Skill Pack | 81 skills (35 TOML + 46 vendored) + 11 TTS + 5 image/video providers | INTEGRATED |
| 21 | Superpowers | Workflow | Workflow Runner (`workflow-runner.ts`) — plan → test → check → write | INTEGRATED |
| 24 | Claude-Mem | Memory | pgvector Memory Engine (`memory/engine.ts`, 441 LOC) + per-user recall | INTEGRATED |
| 27 | Supabase MCP | Database | PostgreSQL + 12 migrations + RLS + pgvector | INTEGRATED |

**11 of 34 are already core Code Siren capabilities** — no duplication needed.

---

## Available via MCP (Code Siren's MCP client can connect)

These plugins are MCP servers or skill packs that Code Siren's MCP client (`server/src/mcp/client.ts`, 255 LOC, real JSON-RPC over HTTP + stdio) can connect to on demand. Adding one is a single entry in `server/src/mcp/registry.ts` — the same pattern as uilora and 21st.dev.

| # | Plugin | Category | Integration Path | Notes |
|---|--------|----------|------------------|-------|
| 2 | Unslop | AI UI Designer | MCP server (HTTP) | Cleans generic AI-looking UI — useful for site-builder polish pass |
| 4 | Agent Reach | Web Research | MCP server (HTTP) | Read/search X, Reddit, YouTube, GitHub from one tool — no API fees |
| 6 | Higgsfield MCP | AI Video | MCP server (HTTP, no key) | 35+ AI models for images/videos — extends Code Siren's 5 image/video providers |
| 7 | HyperFrames | Video Editing | MCP server (HTTP) | Write HTML → render to MP4 — complements Remotion path |
| 8 | Blender MCP | 3D | MCP server (stdio) | Control Blender from prompts — extends Fabrication agent beyond 3D printing |
| 13 | Lemo Opuscar | AI Video | MCP server (HTTP) | 99 ready film styles for animated videos in code |
| 14 | Last 30 Days | Research | MCP server (HTTP) | Research across Reddit/X/YouTube/web from past month |
| 15 | OmniRoute | Model Router | MCP server (HTTP) | One endpoint → hundreds of AI model providers (many free) — complements APInex + ExperientialLabs gateways already wired |
| 17 | Matt Pocock Skills | Coding Skills | Skill pack (vendored import) | Everyday coding skills — import via `skills/importer.ts` |
| 18 | REA | Reverse Engineering | MCP server (HTTP) | Reverse-engineer any app from behavior to native code |
| 19 | Claude SEO | SEO | MCP server (HTTP) | Full SEO audit (technical, schema, backlinks, local) |
| 20 | Free LLM API | Free API | Gateway (OpenAI-compatible) | Dozens of free AI model providers behind one endpoint — wire as another LLM provider in `providers/llm.ts` (same pattern as APInex) |
| 22 | Remotion Skills | Video Editing | Skill pack (vendored import) | Make videos in React with Remotion |
| 23 | Craft Anything | App Builder | MCP server (HTTP) | Understand how any software works so you can build your own |
| 25 | Caveman | Token Saver | System-prompt directive | Add a "be concise" toggle to chat modes — persona-level, no MCP needed |
| 26 | Agency Agents | Agents | Skill pack (vendored import) | Specialist AI agents (frontend, marketing, etc.) — import as vendored skills |
| 28 | Replica | App Cloning | Skill pack (vendored import) | Clone any app, test for bugs, fix complaints — 11 skills |
| 29 | Instagram Agent Skill | Instagram | Skill pack (vendored import) | 13 skills to run an Instagram account |
| 30 | Founder Skill | Business | MCP server (HTTP) | Test business idea on virtual board + CFO + 100 sample buyers |
| 31 | Career Ops | Job Search | MCP server (HTTP) | Find jobs, score against CV, tailor resume |
| 32 | CLI-Anything | Automation | MCP server (HTTP) | Turn any software into a CLI tool Code Siren can control |
| 33 | Earshot | Sound Effects | Skill (code-based) | Make sound effects in code from a description |
| 34 | Reanimate | Animation | Skill (code-based) | Copy any animation frame-by-frame, verify the copy moves the same |

**22 of 34 are available to integrate on demand** via Code Siren's existing MCP client or skill importer. No architectural changes needed — each is a single registry entry or vendored import.

---

## How to add an MCP plugin (one-line change)

To wire any "Available via MCP" plugin, add an entry to `server/src/mcp/registry.ts`:

```typescript
{
  id: 'higgsfield',
  name: 'Higgsfield',
  transport: 'http',
  url: 'https://mcp.higgsfield.ai/mcp',
  apiKeyEnv: 'HIGGSFIELD_API_KEY',  // or null if no key needed
  description: '35+ AI models for image/video generation.',
},
```

Then set the env var (if any) in `server/.env`. The MCP client auto-connects on first tool call from an agent. The connect-prompt UI (`app/src/components/kokonutui/ai-connect.tsx`) shows the user the scopes and asks for approval before the call runs.

---

## How to add a skill-pack plugin (vendored import)

For skill packs (Matt Pocock, Agency Agents, Replica, Instagram Agent, Remotion, Everything Claude Code), use the existing importer:

```bash
# From the server directory
npx tsx src/skills/importer.ts --repo=<github-owner>/<github-repo>
```

This fetches `SKILL.md` files, converts them to TOML, and installs them at boot. The 46 vendored skills in `server/src/skills/vendored/` were added this way.

---

## Summary

| Category | Count |
|----------|-------|
| Already integrated (no action needed) | 11 |
| Available via MCP (one-line registry entry) | 14 |
| Available via skill import (vendored) | 8 |
| Available via persona/system-prompt directive | 1 |
| **Total** | **34** |

**Code Siren can use every one of the 34 plugins.** 11 are already core capabilities. The remaining 23 are each a single, well-documented integration step away — and the integration path (MCP client + skill importer) is already production-built and tested.
