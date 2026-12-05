import { t } from './i18n.js';
// Folder sync client. The local server reads and writes the folder; sync.js merges exactly as it does for Drive.

export class FolderError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

async function call(url, { method = 'GET', body, bytes, signal } = {}) {
  const headers = { 'X-Marginalia': '1' };
  let payload;
  if (bytes) { headers['Content-Type'] = 'application/octet-stream'; payload = bytes; }
  else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  let res;
  try { res = await fetch(url, { method, headers, body: payload, signal }); }
  catch (error) {
    if (signal?.aborted) throw error;
    throw new FolderError(t('无法连接本地服务'), 0);
  }
  if (!res.ok) {
    let message = t('同步文件夹出错');
    try { const error = (await res.json()).error; if (error) message = t(error); } catch { /* not JSON */ }
    throw new FolderError(message, res.status);
  }
  return res;
}

export const status = () => call('/api/folder/status').then(r => r.json());
export const suggest = () => call('/api/folder/suggest').then(r => r.json()).then(r => r.folders || []);
export const setFolder = (folder, { create = false } = {}) =>
  call('/api/folder/config', { method: 'POST', body: { folder, create } }).then(r => r.json());

const file = name => '/api/folder/file?name=' + encodeURIComponent(name);

/** The api object sync.js expects, plus binary access for PDFs. */
export const syncApi = {
  list: signal => call('/api/folder/list', { signal }).then(r => r.json()),
  async get(name, signal) {
    try { return await call(file(name), { signal }).then(r => r.json()); }
    catch (e) { if (e.status === 404) return null; throw e; }
  },
  async put(name, value, signal) { await call(file(name), { method: 'PUT', body: value, signal }); },
  async getBytes(name, signal) {
    try { return await call(file(name), { signal }).then(r => r.arrayBuffer()); }
    catch (e) { if (e.status === 404) return null; throw e; }
  },
  async putBytes(name, bytes, signal) { await call(file(name), { method: 'PUT', bytes, signal }); },
};

export const pdfName = id => /^[\w.-]{1,90}$/.test(String(id)) ? `pdf-${id}.pdf` : null;

// Papers whose PDF is known to be on both sides during this session; saves re-reading large records.
const settled = new Set();

/**
 * Copies original PDFs both ways: a paper that has its PDF here uploads it once, and a paper that arrived
 * from another computer without its PDF downloads it. PDFs never change after import, so presence is enough.
 */
export async function syncPdfs({ api, store, signal, onProgress }) {
  const { files } = await api.list(signal);
  const remote = new Set(files.map(f => f.name));
  const { papers } = await store.exportSyncState();
  const active = papers.filter(p => p.deletedAt == null && !p.trial && pdfName(p.id));
  let uploaded = 0, downloaded = 0, done = 0;
  for (const meta of active) {
    signal?.throwIfAborted();
    const name = pdfName(meta.id);
    const key = store.currentDatabase() + '|' + meta.id;
    if (!(remote.has(name) && settled.has(key))) {
      const local = await store.getPaper(meta.id);
      const hasLocal = local?.pdf != null && local.pdf.byteLength > 0;
      if (hasLocal && !remote.has(name)) {
        await api.putBytes(name, local.pdf, signal);
        uploaded++;
      } else if (!hasLocal && remote.has(name) && local && !local.stub) {
        const bytes = await api.getBytes(name, signal);
        if (bytes && bytes.byteLength) {
          await store.savePaperFromSync({ id: meta.id, pdf: bytes }, { merge: fresh => fresh ? { ...fresh, hasPdf: true } : undefined });
          downloaded++;
        }
      }
      if (hasLocal || remote.has(name)) settled.add(key);
    }
    onProgress?.({ step: 'pdfs', done: ++done, total: active.length });
  }
  return { uploaded, downloaded };
}

/** Section of account settings safe to write into a shared folder: the API key only when the user allows it. */
export function folderSettings(record, allowKey) {
  if (!record || allowKey) return record;
  const value = record.data?.llm?.value;
  if (!value || !Object.hasOwn(value, 'key')) return record;
  const { key, ...rest } = value;
  return { ...record, data: { ...record.data, llm: { ...record.data.llm, value: rest } } };
}
