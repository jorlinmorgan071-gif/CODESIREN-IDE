# Code Siren — Desktop App (Windows .exe + Linux)

Code Siren can run as a **native desktop application** alongside the web IDE.
The desktop app bundles the server and the built frontend into a single
executable that runs standalone — no browser, no terminal, no Node.js install
required (the Node runtime is bundled by Electron).

## Build the desktop app

### Prerequisites
- Node.js 22+ and npm
- The server and app must be built first (see below)

### 1. Build the server and app
```bash
# From the repo root
cd server && npm ci && npm run build && cd ..
cd app && npm ci && npm run build && cd ..
```

### 2. Install desktop dependencies
```bash
cd desktop
npm ci
```

### 3. Build for your platform

**Windows (.exe installer):**
```bash
npm run build:win
# → desktop/release/CodeSiren-Setup-1.0.0-win-x64.exe
```

**Linux (AppImage + .deb):**
```bash
npm run build:linux
# → desktop/release/CodeSiren-1.0.0-x64.AppImage
# → desktop/release/CodeSiren-1.0.0-x64.deb
```

**All platforms (Windows + Linux):**
```bash
npm run build:all
```

### 4. Run the built app
- **Windows:** Double-click `CodeSiren-Setup-1.0.0-win-x64.exe` — the installer
  will prompt for an install location, create desktop + Start Menu shortcuts,
  and install the app.
- **Linux AppImage:** `chmod +x CodeSiren-1.0.0-x64.AppImage && ./CodeSiren-1.0.0-x64.AppImage`
- **Linux .deb:** `sudo dpkg -i CodeSiren-1.0.0-x64.deb` then launch from the app menu.

## First-run setup wizard

When you launch Code Siren Desktop for the first time, you'll see a setup
wizard with two options:

1. **Full Setup** — for offline AI. Installs Node.js + Ollama, then Code Siren
   auto-detects Ollama on next launch. Best when you want local LLMs with no
   cloud dependency.

2. **Basic Setup** — for cloud AI only. Uses the API keys in `server/.env`
   (Experiential Labs, APInex free models, OpenRouter, Grok, Gemini). No local
   install needed. Add keys via Settings → Open .env.

The setup choice is saved to the user data directory and can be changed later
in Settings.

## How the desktop app works

```
┌─────────────────────────────────────────────┐
│  Electron Main Process (main.js)            │
│  ├─ Spawns server: node server/dist/index.js │
│  ├─ Health-checks http://127.0.0.1:3001      │
│  └─ Loads app/dist/index.html in BrowserWin  │
├─────────────────────────────────────────────┤
│  BrowserWindow (the IDE)                    │
│  └─ React app talks to localhost:3001        │
└─────────────────────────────────────────────┘
```

The desktop app and the web app share the **exact same server** — they both
hit `http://127.0.0.1:3001/api` and `ws://127.0.0.1:3001/ws`. So your chats,
agents, skills, and settings are identical whether you use the web IDE or the
desktop app.

## Files
- `main.js` — Electron main process (server lifecycle, window, setup wizard)
- `preload.js` — safe IPC bridge (`window.codeSirenDesktop`)
- `package.json` — electron-builder config (Windows nsis + Linux AppImage/deb)
