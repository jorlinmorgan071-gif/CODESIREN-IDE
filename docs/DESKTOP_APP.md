# Code Siren Desktop App (PC version)

Code Siren can run as a native desktop app on Windows, macOS, and Linux. This doc covers the **Tauri** path (recommended — ~10 MB bundle, native performance, full system access including the real PTY terminal).

---

## Why Tauri (not Electron)

| | Tauri | Electron |
|---|-------|----------|
| Bundle size | ~10 MB | ~150 MB |
| Memory | ~80 MB | ~200 MB |
| Startup | <1s | 2-3s |
| Uses system webview | Yes | No (bundles Chromium) |
| Rust backend | Yes | No (Node.js) |
| Terminal PTY | Yes (Rust `portable-pty`) | Yes (node-pty) |

Code Siren's existing `server/` is Node.js + Express. Tauri's Rust backend can spawn the Node server as a sidecar process, giving you the full Code Siren stack locally with zero deployment.

---

## Setup

### Prerequisites

- **Rust** 1.75+ — install via https://rustup.rs
- **Tauri CLI** — `cargo install tauri-cli --version "^2.0"`
- **System webview** — pre-installed on Win11/macOS; on Linux: `sudo apt install libwebkit2gtk-4.1-dev`
- **Node.js 22+** (for the server sidecar)

### Initialize

From the repo root:

```bash
# 1. Build the frontend (Vite static bundle)
cd app && npm ci && npm run build && cd ..

# 2. Initialize Tauri in the repo
cargo tauri init
# - App name: Code Siren
# - Window title: Code Siren IDE
# - Web assets location: ../app/dist
# - Dev server URL: http://localhost:3000
# - Frontend dev command: cd app && npm run dev
# - Frontend build command: cd app && npm run build

# 3. Configure the server sidecar (see src-tauri/tauri.conf.json below)
```

### `src-tauri/tauri.conf.json` (the key config)

```json
{
  "$schema": "https://schema.tauri.app/config/2.0.0",
  "productName": "Code Siren",
  "version": "1.0.0",
  "identifier": "com.codesiren.ide",
  "build": {
    "frontendDist": "../app/dist",
    "devUrl": "http://localhost:3000",
    "beforeDevCommand": "cd ../app && npm run dev",
    "beforeBuildCommand": "cd ../app && npm run build"
  },
  "app": {
    "windows": [
      {
        "title": "Code Siren IDE",
        "width": 1440,
        "height": 900,
        "minWidth": 1024,
        "minHeight": 700,
        "resizable": true,
        "fullscreen": false
      }
    ],
    "security": {
      "csp": "default-src 'self'; img-src 'self' data: https:; media-src 'self' data: blob: https:; connect-src 'self' https: ws: wss:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'"
    }
  },
  "bundle": {
    "active": true,
    "targets": ["msi", "appimage", "dmg", "deb", "rpm"],
    "icon": ["../app/public/logo-icon.png"]
  },
  "sidecar": [
    {
      "command": "node",
      "args": ["../server/dist/src/index.js"],
      "name": "codesiren-server"
    }
  ]
}
```

### Build the desktop app

```bash
# 1. Build the server (so the sidecar has something to run)
cd server && npm ci && npm run build && cd ..

# 2. Build the desktop app
cargo tauri build
```

Output: native installers in `src-tauri/target/release/bundle/`:
- Windows: `bundle/msi/Code Siren_1.0.0_x64.msi`
- macOS: `bundle/dmg/Code Siren_1.0.0_x64.dmg`
- Linux: `bundle/deb/code-siren_1.0.0_amd64.deb` + `bundle/appimage/Code Siren_1.0.0_amd64.AppImage`

### Run in dev

```bash
cargo tauri dev
```

This starts the Vite dev server + opens the native window + hot-reloads on changes.

---

## Environment for desktop

The desktop app runs the server as a sidecar on `http://localhost:3001`. Set these in `src-tauri/.env` (or pass as sidecar args):

```bash
JWT_SECRET=desktop-local-32-chars-min-change-me
NODE_ENV=development
PORT=3001
TERMINAL_ENABLED=true   # Desktop CAN use the real PTY
CORS_ORIGINS=http://localhost:3000,tauri://localhost
# LLM keys — paste the ones you have
OPENROUTER_API_KEY=...
EXPERIENTIAL_LABS_API_KEY=...
APINEX_API_KEY=...
```

The frontend auto-detects desktop mode via `window.__TAURI__` and points `VITE_API_URL` at `http://localhost:3001`.

---

## What the desktop app gives you

- **Real terminal** — PTY works (unlike serverless deployment)
- **Local file system** — open/edit files anywhere on your machine
- **Offline** — runs fully local if you point it at a local LLM (Ollama)
- **No browser tab needed** — dedicated window with native menus
- **Auto-update** — Tauri's updater can push new versions
