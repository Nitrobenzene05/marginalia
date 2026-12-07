// Folder sync: Marginalia writes its sync files into a folder the user picks, usually one that a cloud
// drive client (Google Drive for desktop, OneDrive, Dropbox, iCloud) already keeps in sync between computers.
// No account, no OAuth: the drive client does the transport, sync.js does the merging.
import fs from 'node:fs';
import path from 'node:path';
import { homedir } from 'node:os';
import { randomBytes } from 'node:crypto';

const NAME = /^[\w.-]{1,100}\.(?:json|pdf)$/;
const JSON_LIMIT = 20 * 1024 * 1024;
const PDF_LIMIT = 60 * 1024 * 1024;
const SUBFOLDER = 'Marginalia';

class FolderError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function sendJson(response, status, value) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(value));
}

async function collect(request, limit, tooLarge) {
  if (Number(request.headers['content-length']) > limit) throw new FolderError(413, tooLarge);
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > limit) throw new FolderError(413, tooLarge);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function isDirectory(dir) {
  try { return (await fs.promises.stat(dir)).isDirectory(); } catch { return false; }
}

/** Cloud-drive folders that exist on this computer, most specific first. */
export async function cloudFolders({ env = process.env, home = homedir(), platform = process.platform } = {}) {
  const found = [];
  const add = async (label, dir) => {
    if (!dir || found.some(item => item.root.toLowerCase() === dir.toLowerCase())) return;
    if (await isDirectory(dir)) found.push({ label, root: dir, folder: path.join(dir, SUBFOLDER) });
  };
  if (platform === 'win32') {
    // Google Drive for desktop mounts a virtual drive (G: by default) with a localized "My Drive" folder.
    for (const letter of 'GHIJKLMNOPQRSTUVWXYZDEF') {
      for (const name of ['我的云端硬盘', 'My Drive', '我的雲端硬碟', 'マイドライブ', '내 드라이브']) {
        await add('Google 云端硬盘', `${letter}:\\${name}`);
      }
    }
  }
  for (const name of ['Google Drive', 'GoogleDrive', 'Google 云端硬盘']) await add('Google 云端硬盘', path.join(home, name));
  if (platform === 'darwin') {
    try {
      const cloud = path.join(home, 'Library', 'CloudStorage');
      for (const entry of await fs.promises.readdir(cloud)) {
        if (entry.startsWith('GoogleDrive-')) {
          for (const name of ['My Drive', '我的云端硬盘', 'マイドライブ', '我的雲端硬碟']) {
            await add('Google 云端硬盘', path.join(cloud, entry, name));
          }
        } else if (entry.startsWith('OneDrive-')) {
          await add('OneDrive', path.join(cloud, entry));
        } else if (entry === 'Dropbox') {
          await add('Dropbox', path.join(cloud, entry));
        }
      }
    } catch { /* no CloudStorage folder */ }
  }
  await add('OneDrive', env.OneDriveConsumer || env.OneDrive);
  await add('OneDrive（工作或学校）', env.OneDriveCommercial);
  await add('Dropbox', path.join(home, 'Dropbox'));
  await add('iCloud 云盘', path.join(home, 'iCloudDrive'));
  await add('iCloud 云盘', path.join(home, 'Library', 'Mobile Documents', 'com~apple~CloudDocs'));
  return found;
}

export function createFolderSyncHandler({ dataDir = process.env.MARGINALIA_DATA || path.join(homedir(), '.marginalia'), suggest = cloudFolders } = {}) {
  const configPath = path.join(path.resolve(dataDir), 'folder-sync.json');
  let folder = null;
  try { folder = JSON.parse(fs.readFileSync(configPath, 'utf8')).folder || null; } catch { /* not configured */ }

  async function saveConfig(next) {
    await fs.promises.mkdir(path.dirname(configPath), { recursive: true });
    const tmp = configPath + '.' + randomBytes(4).toString('hex') + '.tmp';
    await fs.promises.writeFile(tmp, JSON.stringify({ folder: next }));
    await fs.promises.rename(tmp, configPath);
    folder = next;
  }

  async function status() {
    return { folder, available: folder ? await isDirectory(folder) : false };
  }

  function target(query) {
    if (!folder) throw new FolderError(409, '还没有选择同步文件夹');
    const name = query.get('name') ?? '';
    if (!NAME.test(name)) throw new FolderError(400, '同步文件名格式不正确');
    return path.join(folder, name);
  }

  async function ensureAvailable() {
    if (!folder) throw new FolderError(409, '还没有选择同步文件夹');
    if (!(await isDirectory(folder))) throw new FolderError(503, '找不到同步文件夹，请确认网盘客户端已启动');
  }

  async function setFolder(request) {
    let value;
    try { value = JSON.parse((await collect(request, 64 * 1024, '请求过大')).toString('utf8')); }
    catch (error) { if (error instanceof FolderError) throw error; throw new FolderError(400, '请求体不是有效的 JSON'); }
    const next = typeof value?.folder === 'string' ? value.folder.trim() : '';
    if (!next) { await saveConfig(null); return status(); }
    if (!path.isAbsolute(next)) {
      const example = process.platform === 'darwin' ? '/Users/你的名字/Dropbox/Marginalia' : 'G:\\我的云端硬盘\\Marginalia';
      throw new FolderError(400, `请填写完整的文件夹路径，例如 ${example}`);
    }
    const dir = path.resolve(next);
    if (value.create) {
      try { await fs.promises.mkdir(dir, { recursive: true }); }
      catch { throw new FolderError(400, '无法创建这个文件夹，请换一个位置'); }
    }
    if (!(await isDirectory(dir))) throw new FolderError(400, '找不到这个文件夹');
    // Probe that the folder is writable before trusting it with the library.
    const probe = path.join(dir, '.marginalia-probe-' + randomBytes(4).toString('hex'));
    try {
      await fs.promises.writeFile(probe, 'ok');
      await fs.promises.rm(probe, { force: true });
    } catch { throw new FolderError(400, '这个文件夹不能写入，请换一个位置'); }
    await saveConfig(dir);
    return status();
  }

  async function list() {
    await ensureAvailable();
    const files = [];
    for (const entry of await fs.promises.readdir(folder, { withFileTypes: true })) {
      if (!entry.isFile() || !NAME.test(entry.name)) continue;
      try {
        const info = await fs.promises.stat(path.join(folder, entry.name));
        files.push({ name: entry.name, modifiedTime: info.mtime.toISOString(), size: info.size });
      } catch { /* removed while listing */ }
    }
    return { files };
  }

  async function getFile(query, response) {
    await ensureAvailable();
    const file = target(query);
    let bytes;
    try { bytes = await fs.promises.readFile(file); }
    catch (error) {
      if (error.code === 'ENOENT') throw new FolderError(404, '同步文件不存在');
      throw new FolderError(503, '暂时无法读取同步文件，请确认网盘客户端已启动');
    }
    const pdf = file.endsWith('.pdf');
    response.writeHead(200, {
      'Content-Type': pdf ? 'application/pdf' : 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    response.end(bytes);
  }

  async function putFile(query, request) {
    await ensureAvailable();
    const file = target(query);
    const pdf = file.endsWith('.pdf');
    const bytes = await collect(request, pdf ? PDF_LIMIT : JSON_LIMIT, pdf ? 'PDF 超过 60 MB' : '同步文件超过 20 MB');
    if (pdf ? bytes.subarray(0, 4).toString('latin1') !== '%PDF' : !isJson(bytes)) {
      throw new FolderError(400, pdf ? '不是有效的 PDF' : '请求体不是有效的 JSON');
    }
    // Write next to the target and rename, so the drive client never uploads half a file.
    const tmp = path.join(folder, '.' + path.basename(file) + '.' + randomBytes(4).toString('hex') + '.tmp');
    try {
      await fs.promises.writeFile(tmp, bytes);
      await fs.promises.rename(tmp, file);
    } catch {
      await fs.promises.rm(tmp, { force: true }).catch(() => {});
      throw new FolderError(503, '无法写入同步文件夹，请检查空间和权限');
    }
    const info = await fs.promises.stat(file);
    return { modifiedTime: info.mtime.toISOString() };
  }

  return async function handleFolder(request, response, pathname) {
    if (request.headers['x-marginalia'] !== '1') return sendJson(response, 403, { error: '缺少 Marginalia 请求标记' });
    const query = new URLSearchParams(request.url.slice(pathname.length + 1));
    const routes = {
      '/api/folder/status': { GET: status },
      '/api/folder/suggest': { GET: async () => ({ folders: await suggest() }) },
      '/api/folder/config': { POST: () => setFolder(request) },
      '/api/folder/list': { GET: list },
      '/api/folder/file': { GET: () => getFile(query, response), PUT: () => putFile(query, request) },
    };
    const route = routes[pathname];
    if (!route) return sendJson(response, 404, { error: '找不到此接口，请检查请求地址' });
    if (!Object.hasOwn(route, request.method)) {
      response.setHeader('Allow', Object.keys(route).join(', '));
      return sendJson(response, 405, { error: '请求方法不正确，请检查后重试' });
    }
    try {
      const result = await route[request.method]();
      if (result !== undefined && !response.headersSent) sendJson(response, 200, result);
    } catch (error) {
      if (response.headersSent) return response.destroy();
      sendJson(response, error instanceof FolderError ? error.status : 500,
        { error: error instanceof FolderError ? error.message : '同步文件夹出错，请稍后重试' });
    }
  };
}

function isJson(bytes) {
  try { JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)); return true; }
  catch { return false; }
}
