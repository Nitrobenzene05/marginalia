// Exposes the few native abilities the page needs. The page itself stays a normal web page.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('marginaliaApp', {
  isApp: true,
  openExternal: url => ipcRenderer.invoke('open-external', String(url)),
  focusWindow: () => ipcRenderer.invoke('focus-window'),
  openWebVersion: () => ipcRenderer.invoke('open-web'),
  chooseFolder: defaultPath => ipcRenderer.invoke('choose-folder', defaultPath ? String(defaultPath) : ''),
  setLang: code => ipcRenderer.send('set-lang', String(code)),
});
