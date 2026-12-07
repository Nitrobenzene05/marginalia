// Marginalia desktop shell: runs the local server inside the app and shows it in a native window.
import { app, BrowserWindow, Menu, dialog, ipcMain, nativeTheme, safeStorage, shell } from 'electron';
import path from 'node:path';
import { readFileSync, writeFileSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createServer } from '../server.mjs';
import { menuTemplate, translator } from './menu.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 5178);
const ORIGIN = `http://127.0.0.1:${PORT}`;
const REPO = 'https://github.com/Nitrobenzene05/marginalia';
const isMac = process.platform === 'darwin';
const MAX_PDF_BYTES = 60 * 1024 * 1024;
const backgroundPattern = /^#[0-9a-f]{6}$/i;
let win = null;
let server = null;
let serverReady = false;
let quitting = false;
let windowReadyToShow = false;
let rendererReady = false;
let readingPdf = Promise.resolve();
const pendingFiles = [];
const pendingMenuActions = [];

// Native menu and dialogs follow the page's interface language (the page sends it on load).
let lang = /^ja/i.test(Intl.DateTimeFormat().resolvedOptions().locale) ? 'ja' : 'zh-CN';
let L = translator(lang);

const hasInstanceLock = app.requestSingleInstanceLock();
if (!hasInstanceLock) app.quit();
function focusWindow() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}
function showMacWindow() {
  if (!serverReady || quitting) return;
  if (!win) createWindow();
  else if (windowReadyToShow) focusWindow();
}
app.on('second-instance', isMac ? showMacWindow : focusWindow);

const isWeb = url => /^https?:\/\//i.test(url);
const isLocal = url => url === ORIGIN || url.startsWith(ORIGIN + '/');

function fromMainWindow(event) {
  const frame = event.senderFrame;
  return win && frame && event.sender === win.webContents &&
    frame === win.webContents.mainFrame && isLocal(frame.url);
}

function windowConfigPath() {
  return path.join(app.getPath('userData'), 'window.json');
}

function startupBackground() {
  try {
    const { background } = JSON.parse(readFileSync(windowConfigPath(), 'utf8'));
    if (typeof background === 'string' && backgroundPattern.test(background)) return background;
  } catch { /* The first launch has no saved background. */ }
  return isMac && nativeTheme.shouldUseDarkColors ? '#0B0D11' : '#ECE3D0';
}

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
  const window = new BrowserWindow({
    width: 1360, height: 880, minWidth: 960, minHeight: 640,
    title: L('Marginalia · 页边'),
    backgroundColor: startupBackground(),
    icon: path.join(here, '..', 'build', 'icon.png'),
    ...(isMac
      ? { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 20, y: 22 } }
      : { autoHideMenuBar: true }),
    show: false,
    webPreferences: { preload: path.join(here, 'preload.cjs'), contextIsolation: true, sandbox: true, spellcheck: false },
  });
  win = window;
  window.once('ready-to-show', () => {
    windowReadyToShow = true;
    window.show();
  });
  const { webContents } = window;
  if (isMac) {
    webContents.on('did-start-navigation', ({ isMainFrame, isSameDocument }) => {
      if (isMainFrame && !isSameDocument) rendererReady = false;
    });
    webContents.on('render-process-gone', () => { rendererReady = false; });
    webContents.on('did-finish-load', () => webContents.setVisualZoomLevelLimits(1, 1));
    window.on('enter-full-screen', () => webContents.send('fullscreen', true));
    window.on('leave-full-screen', () => webContents.send('fullscreen', false));
  }
  // Links that leave the app open in the system browser; the window never navigates away.
  webContents.setWindowOpenHandler(({ url }) => {
    if (isWeb(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  webContents.on('will-navigate', (event, url) => {
    if (isLocal(url)) return;
    event.preventDefault();
    if (isWeb(url)) shell.openExternal(url);
  });
  window.on('closed', () => {
    win = null;
    windowReadyToShow = false;
    rendererReady = false;
    pendingMenuActions.length = 0;
  });
  // Development check: MARGINALIA_SHOT=<file.png> saves a screenshot of the window once it has loaded.
  if (process.env.MARGINALIA_SHOT) {
    webContents.once('did-finish-load', () => setTimeout(async () => {
      const image = await webContents.capturePage();
      (await import('node:fs')).writeFileSync(process.env.MARGINALIA_SHOT, image.toPNG());
    }, 2000));
  }
  window.loadURL(ORIGIN + '/');
}

function flushOpenFiles() {
  if (!rendererReady || quitting) return;
  for (const file of pendingFiles) win.webContents.send('open-pdf', file);
  pendingFiles.length = 0;
}

async function queuePdf(filePath) {
  let bytes;
  try {
    const info = await stat(filePath);
    if (!info.isFile() || info.size > MAX_PDF_BYTES) return;
    bytes = await readFile(filePath);
    if (bytes.length > MAX_PDF_BYTES) return;
  } catch { return; }

  if (quitting) return;
  pendingFiles.push({
    name: path.basename(filePath),
    bytes: new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength),
  });
  showMacWindow();
  flushOpenFiles();
}

function sendMenuAction(action) {
  if (action === 'open-import' || action === 'open-settings') showMacWindow();
  else if (!win) return;
  if (rendererReady) win.webContents.send('menu-action', action);
  else pendingMenuActions.push(action);
}

if (isMac) {
  // Finder can send this before Electron is ready. Serialize reads to keep Finder's order.
  app.on('open-file', (event, filePath) => {
    event.preventDefault();
    if (path.extname(filePath).toLowerCase() === '.pdf') {
      readingPdf = readingPdf.then(() => queuePdf(filePath)).catch(error => {
        console.warn('Could not queue a PDF from Finder:', error.message);
      });
    }
  });
  app.on('activate', showMacWindow);
  app.on('before-quit', () => {
    quitting = true;
    server?.close();
  });
  ipcMain.on('ready-for-files', event => {
    if (!fromMainWindow(event) || quitting) return;
    rendererReady = true;
    if (win.isFullScreen()) win.webContents.send('fullscreen', true);
    for (const action of pendingMenuActions) win.webContents.send('menu-action', action);
    pendingMenuActions.length = 0;
    flushOpenFiles();
  });
}

ipcMain.handle('open-external', (_e, url) => {
  if (typeof url === 'string' && isWeb(url)) return shell.openExternal(url);
});
ipcMain.handle('focus-window', focusWindow);
ipcMain.handle('choose-folder', async (_e, defaultPath) => {
  const result = await dialog.showOpenDialog(win, {
    title: L('选择同步文件夹（建议在网盘里新建一个 Marginalia 文件夹）'),
    defaultPath: typeof defaultPath === 'string' && defaultPath ? defaultPath : undefined,
    properties: ['openDirectory', 'createDirectory', 'promptToCreate'],
    buttonLabel: L('用这个文件夹同步'),
  });
  return result.canceled ? null : result.filePaths[0] || null;
});
ipcMain.handle('open-web', () => shell.openExternal(ORIGIN + '/'));
ipcMain.on('set-theme', (event, info) => {
  if (!fromMainWindow(event) || typeof info?.dark !== 'boolean' ||
      typeof info.background !== 'string' || !backgroundPattern.test(info.background)) return;
  const { dark, background } = info;
  win.setBackgroundColor(background);
  if (isMac) nativeTheme.themeSource = dark ? 'dark' : 'light';
  try {
    writeFileSync(windowConfigPath(), JSON.stringify({ background }), 'utf8');
  } catch (error) { console.warn('Could not save the window background:', error.message); }
});

function buildMenu() {
  const actions = {
    menu: sendMenuAction,
    openWeb: () => shell.openExternal(ORIGIN + '/'),
    openRepo: () => shell.openExternal(REPO),
    openIssues: () => shell.openExternal(REPO + '/issues'),
    openDataDir: () => shell.openPath(app.getPath('userData')),
  };
  Menu.setApplicationMenu(Menu.buildFromTemplate(menuTemplate({ platform: process.platform, lang, actions })));
  if (isMac) {
    app.setAboutPanelOptions({
      applicationName: 'Marginalia',
      applicationVersion: app.getVersion(),
      copyright: 'MIT License',
      credits: L('阅读英文论文，顺手学英文单词。'),
    });
  }
}
if (!isMac) buildMenu();
// The page tells us its interface language; the native menu and dialogs follow it.
ipcMain.on('set-lang', (_e, code) => {
  if ((code === 'ja' || code === 'zh-CN') && code !== lang) {
    lang = code;
    L = translator(lang);
    buildMenu();
  }
});

app.whenReady().then(async () => {
  if (!hasInstanceLock) return;
  if (isMac) buildMenu();
  try {
    await startServer();
  } catch (error) {
    dialog.showErrorBox(L('Marginalia 无法启动'),
      error.code === 'EADDRINUSE'
        ? L('端口 {0} 被其他程序占用。关掉占用它的程序后再打开 Marginalia。', PORT)
        : L('本地服务启动失败：{0}。请重新打开 Marginalia，或重启电脑后再试。', error.message));
    app.quit();
    return;
  }
  if (quitting) return;
  serverReady = true;
  createWindow();
});

app.on('window-all-closed', () => {
  if (isMac) return;
  server?.close();
  app.quit();
});
