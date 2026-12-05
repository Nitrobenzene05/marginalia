// Marginalia desktop shell: runs the local server inside the app and shows it in a native window.
import { app, BrowserWindow, Menu, dialog, ipcMain, safeStorage, shell } from 'electron';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from '../server.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 5178);
const ORIGIN = `http://127.0.0.1:${PORT}`;
let win = null;
let server = null;

if (!app.requestSingleInstanceLock()) app.quit();
function focusWindow() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}
app.on('second-instance', focusWindow);

const isWeb = url => /^https?:\/\//i.test(url);
const isLocal = url => url === ORIGIN || url.startsWith(ORIGIN + '/');

function secretStore() {
  if (!safeStorage.isEncryptionAvailable()) return undefined;
  return {
    encrypt: text => safeStorage.encryptString(text),
    decrypt: buf => safeStorage.decryptString(buf),
  };
}

async function isMarginalia() {
  try {
    const res = await fetch(ORIGIN + '/', { signal: AbortSignal.timeout(1500) });
    return res.ok && (await res.text()).includes('Marginalia');
  } catch { return false; }
}

// Optional Google OAuth client bundled at build time (build/google-client.json, a Desktop-app client).
function bundledGoogleClient() {
  try {
    const raw = JSON.parse(readFileSync(path.join(here, '..', 'build', 'google-client.json'), 'utf8'));
    const c = raw.installed || raw;
    return c.client_id ? { clientId: c.client_id, clientSecret: c.client_secret || '' } : undefined;
  } catch { return undefined; }
}

function startServer() {
  return new Promise((resolve, reject) => {
    server = createServer({ dataDir: path.join(app.getPath('userData'), 'data'), secretStore: secretStore(), defaultClient: bundledGoogleClient() });
    server.once('error', async error => {
      server = null;
      // Another Marginalia (e.g. `npm start`) already serves this port: share it.
      if (error.code === 'EADDRINUSE' && await isMarginalia()) return resolve();
      reject(error);
    });
    server.listen(PORT, '127.0.0.1', resolve);
  });
}

function createWindow() {
  win = new BrowserWindow({
    width: 1360, height: 880, minWidth: 960, minHeight: 640,
    title: 'Marginalia · 页边',
    backgroundColor: '#ECE3D0',
    icon: path.join(here, '..', 'build', 'icon.png'),
    autoHideMenuBar: true,
    show: false,
    webPreferences: { preload: path.join(here, 'preload.cjs'), contextIsolation: true, sandbox: true, spellcheck: false },
  });
  win.once('ready-to-show', () => win.show());
  // Links that leave the app open in the system browser; the window never navigates away.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isWeb(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (isLocal(url)) return;
    event.preventDefault();
    if (isWeb(url)) shell.openExternal(url);
  });
  win.on('closed', () => { win = null; });
  // Development check: MARGINALIA_SHOT=<file.png> saves a screenshot of the window once it has loaded.
  if (process.env.MARGINALIA_SHOT) {
    win.webContents.once('did-finish-load', () => setTimeout(async () => {
      const image = await win.webContents.capturePage();
      (await import('node:fs')).writeFileSync(process.env.MARGINALIA_SHOT, image.toPNG());
    }, 2000));
  }
  win.loadURL(ORIGIN + '/');
}

ipcMain.handle('open-external', (_e, url) => {
  if (typeof url === 'string' && isWeb(url)) return shell.openExternal(url);
});
ipcMain.handle('focus-window', focusWindow);
ipcMain.handle('choose-folder', async (_e, defaultPath) => {
  const result = await dialog.showOpenDialog(win, {
    title: '选择同步文件夹（建议在网盘里新建一个 Marginalia 文件夹）',
    defaultPath: typeof defaultPath === 'string' && defaultPath ? defaultPath : undefined,
    properties: ['openDirectory', 'createDirectory', 'promptToCreate'],
    buttonLabel: '用这个文件夹同步',
  });
  return result.canceled ? null : result.filePaths[0] || null;
});
ipcMain.handle('open-web', () => shell.openExternal(ORIGIN + '/'));

Menu.setApplicationMenu(Menu.buildFromTemplate([
  { label: '文件', submenu: [
    { label: '在浏览器中打开网页版', click: () => shell.openExternal(ORIGIN + '/') },
    { type: 'separator' },
    { role: 'quit', label: '退出' },
  ] },
  { label: '编辑', submenu: [
    { role: 'undo', label: '撤销' }, { role: 'redo', label: '重做' }, { type: 'separator' },
    { role: 'cut', label: '剪切' }, { role: 'copy', label: '复制' }, { role: 'paste', label: '粘贴' },
    { role: 'selectAll', label: '全选' },
  ] },
  { label: '视图', submenu: [
    { role: 'reload', label: '重新加载' }, { role: 'toggleDevTools', label: '开发者工具' }, { type: 'separator' },
    { role: 'resetZoom', label: '实际大小' }, { role: 'zoomIn', label: '放大' }, { role: 'zoomOut', label: '缩小' },
    { type: 'separator' }, { role: 'togglefullscreen', label: '全屏' },
  ] },
]));

app.whenReady().then(async () => {
  try {
    await startServer();
  } catch (error) {
    dialog.showErrorBox('Marginalia 无法启动',
      error.code === 'EADDRINUSE'
        ? `端口 ${PORT} 被其他程序占用。关掉占用它的程序后再打开 Marginalia。`
        : `本地服务启动失败：${error.message}。请重新打开 Marginalia，或重启电脑后再试。`);
    app.quit();
    return;
  }
  createWindow();
});

app.on('window-all-closed', () => {
  server?.close();
  app.quit();
});
