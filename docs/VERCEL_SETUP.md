# Deploying Code Siren on Vercel

> **Architecture:** Code Siren is a monorepo with two deployable parts:
> 1. **`app/`** — React + Vite static frontend → deploy on **Vercel**
> 2. **`server/`** — Express + WebSocket backend → deploy on **Render / Railway / Fly.io** (Vercel serverless functions don't support long-lived WebSocket connections, which Code Siren needs for chat streaming, terminal, and voice)
>
> **Why split?** Vercel serverless functions have a 10–60 second timeout and don't hold WebSocket connections. Code Siren's chat streaming, real-time terminal, and voice channels need a persistent process. Render/Railway/Fly.io give you that.
>
> **TL;DR:** Server first → App second → Wire `VITE_API_URL` → Done.

---

## Phase 1 — Deploy the Server (Render, Railway, or Fly.io)

The server is a standard Node.js + Express app with optional Postgres. Pick one of:

### Option A: Render (recommended, free tier available)

1. Push your Code Siren repo to GitHub.
2. Go to https://render.com → New → Web Service → connect your repo.
3. Settings:
   - **Root Directory:** `server`
   - **Build Command:** `npm ci && npm run build`
   - **Start Command:** `npm run start`
   - **Environment:** Node 22+ (set in Environment tab)
4. Add a Postgres database: New → PostgreSQL → connect it to the web service.
5. Environment variables (see `server/.env.example` for the full list). **Required:**
   - `JWT_SECRET` — generate with `openssl rand -hex 32`
   - `DATABASE_URL` — auto-injected by Render Postgres
   - `PG_HOST`, `PG_PORT`, `PG_DB`, `PG_USER`, `PG_PASSWORD` — from Render Postgres
   - `NODE_ENV=production`
   - `TERMINAL_ENABLED=false` (terminal needs a real PTY — disable on serverless)
   - `CORS_ORIGINS=https://your-app.vercel.app` (your Vercel URL from Phase 2)
   - At least one LLM key: `OPENROUTER_API_KEY` or `EXPERIENTIAL_LABS_API_KEY` or `APINEX_API_KEY`
6. Deploy. Note the URL (e.g. `https://codesiren-server.onrender.com`).

### Option B: Railway

1. Go to https://railway.app → New Project → Deploy from GitHub repo.
2. Settings → Root Directory: `server`.
3. Add a Postgres database from Railway's catalog.
4. Set the same env vars as Option A.
5. Deploy. Note the URL.

### Option C: Fly.io

1. Install `flyctl`: `brew install flyctl` (macOS) or see https://fly.io/docs/hands-on/install-flyctl/
2. From the repo root: `fly launch --dockerfile server/Dockerfile`
3. `fly secrets set JWT_SECRET=$(openssl rand -hex 32) NODE_ENV=production`
4. Add a Postgres: `fly postgres create`
5. `fly deploy`
6. Note the URL.

---

## Phase 2 — Deploy the App on Vercel

1. Go to https://vercel.com → New Project → import your GitHub repo.
2. Vercel auto-detects the `vercel.json` at the repo root.
3. Configure:
   - **Framework Preset:** Vite
   - **Root Directory:** `./` (repo root — `vercel.json` handles the `app/` build)
   - **Build Command:** (auto from `vercel.json`: `cd app && npm ci && npm run build`)
   - **Output Directory:** (auto: `app/dist`)
4. Environment variables (Project → Settings → Environment Variables):
   - `VITE_API_URL` = `https://codesiren-server.onrender.com` (your server URL from Phase 1)
   - `VITE_WS_URL` = `wss://codesiren-server.onrender.com` (same host, wss:// scheme)
5. Deploy. Vercel gives you `https://codesiren-ide.vercel.app` (or similar).

---

## Phase 3 — Wire CORS + Verify

1. Back on your server host (Render/Railway/Fly), set:
   - `CORS_ORIGINS=https://codesiren-ide.vercel.app` (your Vercel URL from Phase 2)
2. Restart the server.
3. Visit your Vercel app URL. You should see the Code Siren login screen.
4. Register an account, log in, and verify:
   - Chat works (messages stream back)
   - Dashboard loads (9 views)
   - Model Router lets you paste API keys and Test & Load
   - Terminal shows "disabled in production" (expected — PTY needs a real host)

---

## Environment Variables — Full Reference

### Server (set on Render/Railway/Fly)

| Var | Required | Example | Purpose |
|-----|----------|---------|---------|
| `JWT_SECRET` | YES | (32+ random chars) | Signs auth tokens |
| `NODE_ENV` | YES | `production` | Enables production guards |
| `PG_HOST` `PG_PORT` `PG_DB` `PG_USER` `PG_PASSWORD` | YES* | (from your Postgres host) | Postgres connection (*or use `DATABASE_URL`) |
| `CORS_ORIGINS` | YES | `https://codesiren-ide.vercel.app` | Allowed frontend origins |
| `TERMINAL_ENABLED` | NO | `false` | Terminal needs a real PTY — leave off on serverless |
| `OPENROUTER_API_KEY` | ONE+ | `sk-or-v1-...` | LLM provider (cheapest, most models) |
| `EXPERIENTIAL_LABS_API_KEY` | ONE+ | `xpl_...` | LLM gateway (observability dashboard) |
| `APINEX_API_KEY` | ONE+ | `sk-apx...` | Free-models gateway (free/glm-5.3-flash, etc.) |
| `ANTHROPIC_API_KEY` | NO | `sk-ant-...` | Direct Anthropic (Claude) |
| `OPENAI_API_KEY` | NO | `sk-...` | Direct OpenAI |
| `XAI_API_KEY` | NO | `xai-...` | xAI Grok |
| `GEMINI_API_KEY` | NO | `AIza...` | Google Gemini |
| `GROQ_API_KEY` | NO | `gsk_...` | Groq (fast inference) |
| `ELEVENLABS_API_KEY` | NO | `...` | TTS voice |
| `TAVILY_API_KEY` | NO | `tvly-...` | Web search for Investigate mode |
| `FIRECRAWL_API_KEY` | NO | `fc-...` | Web scrape/search skill |
| `MCP_21ST_API_KEY` | NO | `...` | 21st.dev MCP components |
| `UILORA_API_KEY` | NO | `...` | Uilora MCP components |

### App (set on Vercel)

| Var | Required | Example | Purpose |
|-----|----------|---------|---------|
| `VITE_API_URL` | YES | `https://codesiren-server.onrender.com` | Backend REST API URL |
| `VITE_WS_URL` | NO | `wss://codesiren-server.onrender.com` | Backend WebSocket URL (falls back to `VITE_API_URL` upgraded to wss://) |

---

## Desktop App (PC version)

Code Siren can also run as a desktop app via Tauri or Electron. The simplest path:

### Tauri (recommended — smaller bundle, native performance)

1. Install Rust + Tauri CLI: `cargo install tauri-cli`
2. From `app/`: `cargo tauri init` (point it at `../app/dist` for the frontend)
3. `cargo tauri build` → produces native installers for Windows/macOS/Linux
4. The desktop app runs the Vite build locally + connects to your deployed server (or a local server).

### Electron (alternative)

1. `npm install --save-dev electron electron-builder`
2. Create `electron/main.js` that loads `app/dist/index.html`
3. `electron-builder` produces installers.

See `docs/DESKTOP_APP.md` for the full Tauri setup.

---

## Troubleshooting

| Symptom | Cause | Fix |
|---------|-------|-----|
| Blank screen on Vercel | `VITE_API_URL` not set or wrong | Set it to your server URL in Vercel → Settings → Environment Variables |
| CORS error in console | Server `CORS_ORIGINS` doesn't include your Vercel URL | Add your Vercel URL to `CORS_ORIGINS` on the server, restart |
| Chat doesn't stream | WebSocket blocked by proxy | Use `wss://` (not `ws://`); set `VITE_WS_URL` explicitly |
| "JWT_SECRET must be 32 chars" | Server started with the dev default | Set `JWT_SECRET` to a 32+ char random string |
| Login works but terminal shows error | Terminal needs PTY (not available serverless) | Set `TERMINAL_ENABLED=false` on the server (default in production) |
| Models don't load | No LLM API key set | Set at least one LLM key (`OPENROUTER_API_KEY`, `EXPERIENTIAL_LABS_API_KEY`, or `APINEX_API_KEY`) on the server |
