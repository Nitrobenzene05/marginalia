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

// Native menu and dialogs follow the page's interface language (the page sends it on load).
let lang = /^ja/i.test(Intl.DateTimeFormat().resolvedOptions().locale) ? 'ja' : 'zh-CN';
const JA = {
  '文件': 'ファイル', '在浏览器中打开网页版': 'ブラウザでWeb版を開く', '退出': '終了',
  '编辑': '編集', '撤销': '元に戻す', '重做': 'やり直し', '剪切': '切り取り', '复制': 'コピー', '粘贴': '貼り付け', '全选': 'すべて選択',
  '视图': '表示', '重新加载': '再読み込み', '开发者工具': '開発者ツール', '实际大小': '実際のサイズ', '放大': '拡大', '缩小': '縮小', '全屏': '全画面表示',
  'Marginalia · 页边': 'Marginalia · 余白',
  '选择同步文件夹（建议在网盘里新建一个 Marginalia 文件夹）': '同期フォルダを選択（クラウドドライブ内に Marginalia フォルダを作成するのがおすすめです）',
  '用这个文件夹同步': 'このフォルダで同期',
  'Marginalia 无法启动': 'Marginalia を起動できません',
  '端口 {0} 被其他程序占用。关掉占用它的程序后再打开 Marginalia。': 'ポート {0} が他のプログラムで使用されています。そのプログラムを終了してから Marginalia を開いてください。',
  '本地服务启动失败：{0}。请重新打开 Marginalia，或重启电脑后再试。': 'ローカルサービスを起動できませんでした：{0}。Marginalia を開き直すか、PC を再起動してからお試しください。',
};
const L = (text, ...args) => (lang === 'ja' ? JA[text] ?? text : text).replace(/\{(\d+)\}/g, (m, i) => (i < args.length ? String(args[i]) : m));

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
    title: L('Marginalia · 页边'),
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
    title: L('选择同步文件夹（建议在网盘里新建一个 Marginalia 文件夹）'),
    defaultPath: typeof defaultPath === 'string' && defaultPath ? defaultPath : undefined,
    properties: ['openDirectory', 'createDirectory', 'promptToCreate'],
    buttonLabel: L('用这个文件夹同步'),
  });
  return result.canceled ? null : result.filePaths[0] || null;
});
ipcMain.handle('open-web', () => shell.openExternal(ORIGIN + '/'));

function buildMenu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: L('文件'), submenu: [
      { label: L('在浏览器中打开网页版'), click: () => shell.openExternal(ORIGIN + '/') },
      { type: 'separator' },
      { role: 'quit', label: L('退出') },
    ] },
    { label: L('编辑'), submenu: [
      { role: 'undo', label: L('撤销') }, { role: 'redo', label: L('重做') }, { type: 'separator' },
      { role: 'cut', label: L('剪切') }, { role: 'copy', label: L('复制') }, { role: 'paste', label: L('粘贴') },
      { role: 'selectAll', label: L('全选') },
    ] },
    { label: L('视图'), submenu: [
      { role: 'reload', label: L('重新加载') }, { role: 'toggleDevTools', label: L('开发者工具') }, { type: 'separator' },
      { role: 'resetZoom', label: L('实际大小') }, { role: 'zoomIn', label: L('放大') }, { role: 'zoomOut', label: L('缩小') },
      { type: 'separator' }, { role: 'togglefullscreen', label: L('全屏') },
    ] },
  ]));
}
buildMenu();
// The page tells us its interface language; the native menu and dialogs follow it.
ipcMain.on('set-lang', (_e, code) => {
  if ((code === 'ja' || code === 'zh-CN') && code !== lang) { lang = code; buildMenu(); }
});

app.whenReady().then(async () => {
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
  createWindow();
});

app.on('window-all-closed', () => {
  server?.close();
  app.quit();
});
