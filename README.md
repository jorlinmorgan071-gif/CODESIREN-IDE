<div align="center">

<img src="docs/assets/logo.png" alt="Code Siren" width="160" height="160">

# Code Siren IDE

**The AI coding environment that thinks, builds, and ships with you.**

A multi-agent AI development environment with a real terminal, live AI reasoning panel, VRM talking avatars, 18 LLM providers, 36 built-in skills, and a security sandbox — deployable to Vercel, desktop, or self-hosted.

[![Status](https://img.shields.io/badge/status-production--ready-00f0ff)](https://github.com/jorlinmorgan071-gif/CODESIREN-IDE)
[![Node](https://img.shields.io/badge/node-%3E%3D22-7c3aed)](https://nodejs.org)
[![License](https://img.shields.io/badge/license-private-ff2d92)](#)
[![Desktop](https://img.shields.io/badge/desktop-Win%20%2B%20Linux-00f0ff)](desktop/README.md)

</div>

---

<img src="docs/assets/dashboard.png" alt="Code Siren Dashboard" width="100%">

---

## What Code Siren Can Do

Code Siren is not a chat wrapper. It is a full IDE-class agent platform where **twenty real agents** route through a single AgentManager, call a shared tool registry, run inside a Security Sandbox, persist memory to pgvector, and pass a code-review gate before any file is written. The skeleton is proven by 96 passing tests across the tool registry, agent dispatch, and end-to-end agent→tool calls.

| Capability | What it means |
|---|---|
| **20 Agents** | Architect, DevOps, Research, Site-Builder, Code-Review, Ghost-Remediation + runtime-registered agents — all sharing one unified Jarvis persona. |
| **18 LLM Providers** | OpenRouter, Anthropic, OpenAI, Gemini, Groq, DeepSeek, Moonshot, Qwen, Zhipu (GLM), Mistral, StepFun, BytePlus, MiniMax, Xiaomi, LM Studio, Kilo Code, **Experiential Labs**, **APInex (free models)**, **xAI Grok**. |
| **Real Terminal** | Live shell in the browser. Approval-gated for destructive commands. JWT-secured. WS-backed. |
| **Live AI Thinking** | See the agent's reasoning, tool calls, and command execution in real-time before the response appears. |
| **VRM Avatars** | 3D talking face with lip-sync driven by the TTS audio stream. Upload your own .vrm model. |
| **36 Skills** | Wikipedia, GitHub, NASA, TMDb, weather, news, finance, maps + agent-authored skills created from a description. |
| **Security Sandbox** | Code-review gate on every write. Ghost Mode governance. Egress policy. SSRF protection. |
| **Memory Engine** | pgvector-backed long-term memory with preferences layer and agent consult. |
| **MCP Integration** | Connects to 21st.dev and Uilora component libraries via real MCP client. |
| **Site Builder** | One-line prompt → runnable Next.js site that passes `npm run build`. |
| **Workflow Runner** | Multi-step workflows with scheduled triggers, write-step warnings, and stop-on-failure. |

---

## LLM Providers (18 + 3 new gateways)

Code Siren routes model calls through a single Model Router with a cascade: **Ollama (local) → cloud providers → stub (synthetic)**. All providers are OpenAI-compatible and tested via the "Test & load models" action in the Dock → Model Router panel.

| Provider | Base URL | Notes |
|---|---|---|
| **Experiential Labs** | `https://api.experientiallabs.ai/v1` | Gateway aggregator. Observability at platform.experientiallabs.ai |
| **APInex** | `https://api.apinex.bond/v1` | **Free models** — free/glm-5.3-flash, free/deepseek-v4, free/gpt-6-luna, +20 more |
| **xAI Grok** | `https://api.x.ai/v1` | Grok-beta, Grok-vision |
| OpenRouter | `https://openrouter.ai/api/v1` | 200+ models through one key |
| Anthropic | `https://api.anthropic.com/v1` | Claude Sonnet, Opus |
| OpenAI | `https://api.openai.com/v1` | GPT-4o, o1 |
| Gemini | `https://generativelanguage.googleapis.com/v1beta` | Gemini 2.5 Flash/Pro |
| Groq | `https://api.groq.com/openai/v1` | Fastest inference (LPU) |
| + 12 more | see `server/.env.example` | DeepSeek, Moonshot, Qwen, Zhipu, Mistral, StepFun, BytePlus, MiniMax, Xiaomi, LM Studio, Kilo Code |

**3 routing modes:** One Provider (all agents → same model) · Mixed Provider (per-agent) · Auto Free (route to free models by task type, with a companion provider for shortfalls).

---

## Quick Start (Local)

### 1. Clone & install
```bash
git clone https://github.com/jorlinmorgan071-gif/CODESIREN-IDE.git code-siren
cd code-siren
nvm use        # Node 22+ (pinned via .nvmrc)
npm run ci:all # npm ci in both server/ and app/
```

### 2. Configure
```bash
cd server && cp .env.example .env
# Edit .env — set JWT_SECRET (openssl rand -hex 32) + your API keys
cd ../app && cp .env.example .env
```

### 3. Run
```bash
# Terminal 1 — server (hot reload)
cd server && npm run dev

# Terminal 2 — app (Vite on :3000)
cd app && npm run dev
```
Open http://localhost:3000

> **Pre-filled env files:** Download `server.env` and `app.env` from the releases page — they contain all API keys pre-arranged for easy import.

---

## Deploy to Vercel

Code Siren deploys as **two Vercel projects** from one repo: the server first, then the app. The app's `VITE_API_URL` points to the server's URL.

### Step 1 — Deploy the server
1. Vercel → New Project → import the repo
2. Root Directory: `server/`
3. Build Command: `npm run build`
4. Environment Variables: paste all from `server.env` (or `vercel env import server.env`)
5. Deploy → note the URL (e.g. `codesiren-server.vercel.app`)

### Step 2 — Deploy the app
1. Vercel → New Project → import the same repo
2. Root Directory: `app/`
3. Build Command: `npm run build`
4. Environment Variables:
   - `VITE_API_URL=https://codesiren-server.vercel.app/api`
   - `VITE_WS_URL=wss://codesiren-server.vercel.app/ws`
5. Deploy → open the app URL

> **Full animated setup guide:** See `CodeSiren-Vercel-Setup.pptx` in the releases — 9 slides walking through every step with the env files.

### Why server-first?
The app calls the server API and WebSocket at runtime. The server must be live before the app can find it. Once both are deployed, they communicate over HTTPS/WSS with JWT auth.

---

## Desktop App (Windows .exe + Linux)

Code Siren also ships as a **native desktop application** — no browser, no terminal, no Node.js install required (the runtime is bundled by Electron).

```bash
# Build the server + app first
cd server && npm ci && npm run build && cd ..
cd app && npm ci && npm run build && cd ..

# Build the desktop app
cd desktop && npm ci
npm run build:win    # → desktop/release/CodeSiren-Setup-1.0.0-win-x64.exe
npm run build:linux  # → desktop/release/CodeSiren-1.0.0-x64.AppImage + .deb
```

**First-run setup wizard:** When you launch Code Siren Desktop for the first time, it asks:
- **Full Setup** — install Node.js + Ollama for offline AI (local LLMs, no cloud dependency)
- **Basic Setup** — cloud AI only (Experiential Labs, APInex free models, OpenRouter, Grok, Gemini)

The desktop app and web app share the **exact same server** — both hit `http://127.0.0.1:3001`. Your chats, agents, skills, and settings are identical.

See [`desktop/README.md`](desktop/README.md) for full build instructions.

---

## Features in Detail

### Chat Interface
- **Live Thought Process panel** — see the AI's reasoning, tool calls, and command execution in real-time before responses appear
- **4 chat modes** — Ask (casual Q&A), Debug (analyze + fix), Build (full agent with tools), Investigate (web search + research)
- **Web search toggle** — real Wikipedia/Firecrawl search, injects results as context with URL citations
- **Auto-save + auto-name** — chats persist to localStorage, auto-named from first message
- **`/` command autocomplete** — type `/` to filter all 36 installed skills, click to insert
- **Gap detection + clarifying questions** — the agent asks before acting on a critical gap

### Layout
- **Three-way flexible layout** — full-chat (default), split (chat + view side-by-side), full-view (editor/terminal)
- **Drag-to-split** — drag from chat edges to split, view picker appears
- **Dock navigation** — Chat, Editor, Terminal, Agents, Model Router, Brain, Face, Dashboard, Settings
- **Responsive** — collapses to single-column on mobile/narrow screens

### Agents (20 real, routed through one AgentManager)
Architect · DevOps · Research · Site-Builder · Code-Review · Ghost-Remediation · Explain · Debug · Build · Investigate · + runtime-registered agents (routable without restart).

### Security
- **Code-review gate** — every file write passes through the CodeReviewAgent
- **Ghost Mode** — governance FSM that runs security audits and remediation
- **Egress policy** — SSRF protection, private-IP blocking, destination allowlist
- **Approval dialog** — destructive terminal commands require explicit approval
- **JWT auth** — single token, 7-day expiry, admin plan for production terminal

### Component Libraries
- **Kokonut UI** — registered as `@kokonutui` in `app/components.json`. `npx shadcn add @kokonutui/<name>` to install animated/interactive components.
- **21st.dev** — MCP-connected component registry.
- **Uilora** — MCP-connected UI library + tools.
- **shadcn/ui** — 58 base components in `app/src/components/ui/`.

---

## Architecture

```
┌─────────────────────────────────────────────────┐
│  App (Vite + React)                              │
│  VITE_API_URL → server  ·  VITE_WS_URL → server  │
├─────────────────────────────────────────────────┤
│  Server (Express + WS)                           │
│  ├─ AgentManager (20 agents)                     │
│  ├─ Model Router (18 providers + cascade)        │
│  ├─ Tool Registry (terminal, files, search...)   │
│  ├─ Skills (36 TOML-defined + agent-authored)    │
│  ├─ Security Sandbox (code review + egress)      │
│  ├─ Memory (pgvector + preferences)              │
│  ├─ MCP Client (21st.dev + Uilora)               │
│  └─ Site Builder (prompt → Next.js)              │
└─────────────────────────────────────────────────┘
```

---

## Project Structure
```
├── app/              # Vite + React frontend
│   └── src/components/{ui,kokonutui,chat,editor,...}
├── server/           # Express + WS backend
│   └── src/{agents,orchestration,security,memory,skills,...}
├── desktop/          # Electron desktop app (Win .exe + Linux)
├── docs/assets/      # Logo + dashboard screenshots
├── docker-compose.yml
└── package.json      # Root convenience scripts
```

## Scripts
| Script | What it does |
|---|---|
| `npm run ci:all` | `npm ci` in server/ then app/ |
| `npm run install:all` | `npm install` in both |
| `npm run typecheck` | `tsc --noEmit` in both |
| `npm run test` | server vitest + app vitest |
| `npm run build` | `tsc -p` in server + `tsc -b && vite build` in app |
| `npm run verify:server` | server typecheck + grep-audit + tests |
| `npm run verify:app` | app typecheck + eslint + tests + build |

---

## License
Private. © Code Siren.

<div align="center">

**[Code Siren](https://github.com/jorlinmorgan071-gif/CODESIREN-IDE)** — *the siren song that calls code into being.*

</div>
