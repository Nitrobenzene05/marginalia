import { t } from './i18n.js';
// Client for the local server's Google routes. Tokens never reach the page; the server holds them.

export class GoogleError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

async function call(path, { method = 'GET', body, signal } = {}) {
  const headers = { 'x-marginalia': '1' };
  if (body !== undefined) headers['content-type'] = 'application/json';
  let res;
  try {
    res = await fetch(path, { method, headers, signal, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch (e) {
    if (signal?.aborted) throw e;
    throw new GoogleError(t('连不上本地服务。请确认 Marginalia 还开着，再重试。'), 0);
  }
  if (!res.ok) {
    let msg = '';
    try { msg = t((await res.json()).error || ''); } catch {}
    throw new GoogleError(msg || t('请求失败（HTTP {0}）', res.status), res.status);
  }
  return res;
}

export const status = () => call('/api/google/status').then(r => r.json());
export const getConfig = () => call('/api/google/config').then(r => r.json());
export function saveConfig(clientId, clientSecret) {
  const body = { clientId };
  if (clientSecret !== undefined) body.clientSecret = clientSecret;
  return call('/api/google/config', { method: 'POST', body }).then(r => r.json());
}
export const login = () => call('/api/google/login', { method: 'POST' }).then(r => r.json());
export const logout = () => call('/api/google/logout', { method: 'POST' }).then(r => r.json());

export function driveList(q = '', pageToken = '', signal) {
  const qs = new URLSearchParams();
  if (q) qs.set('q', q);
  if (pageToken) qs.set('pageToken', pageToken);
  return call('/api/google/drive/list?' + qs, { signal }).then(r => r.json());
}
export async function driveFile(id, signal) {
  const r = await call('/api/google/drive/file?id=' + encodeURIComponent(id), { signal });
  return new Uint8Array(await r.arrayBuffer());
}

/** The api object sync.js expects. */
export const syncApi = {
  list: signal => call('/api/google/sync/list', { signal }).then(r => r.json()),
  async get(name, signal) {
    try { return await call('/api/google/sync/file?name=' + encodeURIComponent(name), { signal }).then(r => r.json()); }
    catch (e) { if (e.status === 404) return null; throw e; }
  },
  async put(name, obj, signal) { await call('/api/google/sync/file?name=' + encodeURIComponent(name), { method: 'PUT', body: obj, signal }); },
};

/** Opens a URL outside the app window (system browser in the desktop app, a new tab on the web). */
export function openOutside(url) {
  if (window.marginaliaApp?.openExternal) return window.marginaliaApp.openExternal(url);
  window.open(url, '_blank', 'noopener');
}
