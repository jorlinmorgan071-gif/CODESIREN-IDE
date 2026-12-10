// desktop/main.js — Code Siren Electron main process
//
// Launches the Code Siren IDE as a native desktop app.
// On first run, shows a setup wizard: "Full Setup" (install Node + Ollama +
// dependencies) or "Basic Setup" (cloud APIs only, no local install).
// Then starts the bundled server and loads the app in a BrowserWindow.

const { app, BrowserWindow, dialog, ipcMain, shell } = require('electron');
const path = require('path');
const { spawn } = require('child_process');
const http = require('http');
const fs = require('fs');

const SERVER_PORT = 3001;
const SERVER_HEALTH_URL = `http://127.0.0.1:${SERVER_PORT}/api/health`;
let mainWindow = null;
let serverProcess = null;
let serverReady = false;

// ── Paths ──────────────────────────────────────────────────────────────
const isDev = !app.isPackaged;
const appDir = isDev
  ? path.join(__dirname, '..')
  : path.join(process.resourcesPath, 'app');
const serverDir = path.join(appDir, 'server');
const appBuildDir = path.join(appDir, 'app', 'dist');
const userDataDir = app.getPath('userData');
const setupFlagFile = path.join(userDataDir, '.setup-complete');

// ── Server management ──────────────────────────────────────────────────
function checkServerHealth() {
  return new Promise((resolve) => {
    const req = http.get(SERVER_HEALTH_URL, { timeout: 2000 }, (res) => {
      resolve(res.statusCode === 200);
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
  });
}

function startServer() {
  return new Promise((resolve, reject) => {
    const serverJs = path.join(serverDir, 'dist', 'src', 'index.js');
    if (!fs.existsSync(serverJs)) {
      reject(new Error(`Server build not found at ${serverJs}. Run 'npm run build' in server/ first.`));
      return;
    }
    const envFile = path.join(serverDir, '.env');
    serverProcess = spawn('node', [serverJs], {
      cwd: serverDir,
      env: { ...process.env, NODE_ENV: 'production', PORT: String(SERVER_PORT) },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    serverProcess.stdout.on('data', (d) => {
      const msg = d.toString().trim();
      if (msg) console.log('[server]', msg);
      if (msg.includes('listening') || msg.includes('started') || msg.includes(`:${SERVER_PORT}`)) {
        serverReady = true;
        resolve();
      }
    });
    serverProcess.stderr.on('data', (d) => {
      const msg = d.toString().trim();
      if (msg) console.error('[server]', msg);
    });
    serverProcess.on('error', (err) => reject(err));
    // Resolve after max 15s regardless (server may already be running externally)
    setTimeout(() => resolve(), 15000);
  });
}

async function ensureServer() {
  // If a server is already running (external), use it.
  const healthy = await checkServerHealth();
  if (healthy) {
    serverReady = true;
    return;
  }
  await startServer();
  // Wait up to 20s for health endpoint
  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    if (await checkServerHealth()) {
      serverReady = true;
      return;
    }
  }
}

// ── First-run setup wizard ────────────────────────────────────────────
function showSetupWizard() {
  return new Promise((resolve) => {
    const choice = dialog.showMessageBoxSync({
      type: 'question',
      title: 'Code Siren — Setup',
      message: 'Welcome to Code Siren!',
      detail: 'Choose how you want to set up Code Siren:\n\n' +
              '• Full Setup — installs Node.js, Ollama (local LLM), and all dependencies. Best for offline AI.\n\n' +
              '• Basic Setup — uses cloud AI providers only (Experiential Labs, APInex, OpenRouter, Grok, Gemini). Faster to start.\n\n' +
              'You can change this later in Settings.',
      buttons: ['Full Setup', 'Basic Setup', 'Cancel'],
      defaultId: 1,
      cancelId: 2,
    });
    resolve(choice);
  });
}

// ── Window creation ───────────────────────────────────────────────────
function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 700,
    title: 'Code Siren',
    backgroundColor: '#0a0a18',
    icon: path.join(__dirname, 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  // Load the app — either from the built static files or the dev server.
  if (isDev) {
    mainWindow.loadURL('http://localhost:3000');
    mainWindow.webContents.openDevTools({ mode: 'detach' });
  } else {
    mainWindow.loadFile(path.join(appBuildDir, 'index.html'));
  }

  // Open external links in the default browser (not inside Electron).
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      shell.openExternal(url);
      return { action: 'deny' };
    }
    return { action: 'allow' };
  });

  mainWindow.on('closed', () => { mainWindow = null; });
}

// ── IPC handlers ──────────────────────────────────────────────────────
ipcMain.handle('app:version', () => app.getVersion());
ipcMain.handle('app:isDev', () => isDev);
ipcMain.handle('server:status', () => ({ ready: serverReady, port: SERVER_PORT }));
ipcMain.handle('server:restart', async () => {
  if (serverProcess) { serverProcess.kill(); serverProcess = null; }
  serverReady = false;
  await ensureServer();
  return { ready: serverReady };
});
ipcMain.handle('setup:open-env-file', () => {
  const envFile = path.join(serverDir, '.env');
  if (fs.existsSync(envFile)) {
    shell.showItemInFolder(envFile);
  } else {
    dialog.showErrorBox('File not found', `No .env found at ${envFile}`);
  }
});

// ── App lifecycle ─────────────────────────────────────────────────────
app.whenReady().then(async () => {
  // First-run setup wizard
  if (!fs.existsSync(setupFlagFile)) {
    const choice = await showSetupWizard();
    if (choice === 2) { // Cancel
      app.quit();
      return;
    }
    const setupMode = choice === 0 ? 'full' : 'basic';
    fs.writeFileSync(setupFlagFile, JSON.stringify({ mode: setupMode, date: new Date().toISOString() }));
    // In Basic mode, we just start the server (cloud keys must be in server/.env).
    // In Full mode, the user is directed to install Node + Ollama separately
    // (we can't bundle a 4GB Ollama installer). Show a help dialog.
    if (setupMode === 'full') {
      dialog.showMessageBox({
        type: 'info',
        title: 'Full Setup — Next Steps',
        message: 'To complete Full Setup, install:',
        detail:
          '1. Node.js 22+ — https://nodejs.org\n' +
          '2. Ollama — https://ollama.com\n' +
          '   After install, run: ollama pull llama3.2\n\n' +
          'Code Siren will auto-detect Ollama on next launch.\n' +
          'Add your cloud API keys to server/.env (Settings → Open .env).',
        buttons: ['OK'],
      });
    }
  }

  // Start the server, then load the app.
  await ensureServer();
  createWindow();
});

app.on('window-all-closed', () => {
  if (serverProcess) { serverProcess.kill(); serverProcess = null; }
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (mainWindow === null) createWindow();
});

app.on('before-quit', () => {
  if (serverProcess) { serverProcess.kill(); serverProcess = null; }
});
