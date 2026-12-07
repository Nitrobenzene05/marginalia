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
  updater: {
    getState: () => ipcRenderer.invoke('updater:get-state'),
    check: () => ipcRenderer.invoke('updater:check'),
    download: () => ipcRenderer.invoke('updater:download'),
    cancel: () => ipcRenderer.invoke('updater:cancel'),
    installNow: resumeState => ipcRenderer.invoke('updater:install-now', resumeState),
    skipVersion: version => ipcRenderer.invoke('updater:skip-version', String(version)),
    clearSkipped: () => ipcRenderer.invoke('updater:clear-skipped'),
    setAutoDownload: on => ipcRenderer.invoke('updater:set-auto-download', Boolean(on)),
    consumeResume: () => ipcRenderer.invoke('updater:consume-resume'),
    onState: cb => { ipcRenderer.on('updater:state', (_e, s) => cb(s)); },
  },
});
