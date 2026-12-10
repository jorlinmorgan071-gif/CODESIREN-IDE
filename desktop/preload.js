// desktop/preload.js — Code Siren Electron preload script
// Exposes a safe, minimal API to the renderer (the React app).
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('codeSirenDesktop', {
  version: () => ipcRenderer.invoke('app:version'),
  isDev: () => ipcRenderer.invoke('app:isDev'),
  serverStatus: () => ipcRenderer.invoke('server:status'),
  restartServer: () => ipcRenderer.invoke('server:restart'),
  openEnvFile: () => ipcRenderer.invoke('setup:open-env-file'),
  platform: process.platform,
});
