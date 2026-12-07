// Exposes the few native abilities the page needs. The page itself stays a normal web page.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('marginaliaApp', {
  isApp: true,
  platform: process.platform,
  openExternal: url => ipcRenderer.invoke('open-external', String(url)),
  focusWindow: () => ipcRenderer.invoke('focus-window'),
  openWebVersion: () => ipcRenderer.invoke('open-web'),
  chooseFolder: defaultPath => ipcRenderer.invoke('choose-folder', defaultPath ? String(defaultPath) : ''),
  setLang: code => ipcRenderer.send('set-lang', String(code)),
  onMenuAction: cb => { ipcRenderer.on('menu-action', (_event, action) => cb(action)); },
  onFullscreenChange: cb => { ipcRenderer.on('fullscreen', (_event, on) => cb(on)); },
  onOpenPdf: cb => { ipcRenderer.on('open-pdf', (_event, file) => cb(file)); },
  readyForFiles: () => ipcRenderer.send('ready-for-files'),
  setTheme: info => ipcRenderer.send('set-theme', info),
});
