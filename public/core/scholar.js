import { t } from './i18n.js';
// Client for the local /api/scholar/* routes (OpenAlex + arXiv, open-access papers only).
export class ScholarError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

async function call(path, { method = 'GET', body, signal } = {}) {
  let res;
  try {
    res = await fetch(path, {
      method, signal,
      headers: { 'x-marginalia': '1', ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    if (signal?.aborted) throw e;
    throw new ScholarError(t('无法连接到论文检索服务。请检查网络连接，或确认代理设置后重试。'), 0);
  }
  let data = null;
  try { data = await res.json(); } catch {}
  if (!res.ok) throw new ScholarError(data?.error ? t(data.error) : t('论文检索服务暂时不可用（HTTP {0}）。请稍后重试。', res.status), res.status);
  return data;
}

const qs = params => new URLSearchParams(Object.entries(params).filter(([, v]) => v != null && v !== '' && !(Array.isArray(v) && !v.length))
  .map(([k, v]) => [k, Array.isArray(v) ? v.join(',') : String(v)])).toString();

export const getConfig = signal => call('/api/scholar/config', { signal });
export const saveConfig = body => call('/api/scholar/config', { method: 'POST', body });
export const saveKey = openalexKey => saveConfig({ openalexKey });
export const entities = (type, q, signal) => call(`/api/scholar/entities?${qs({ type, q })}`, { signal });
export const search = (params, signal) => call(`/api/scholar/search?${qs({ oaOnly: 1, ...params })}`, { signal });
export const recommend = (params, signal) => call(`/api/scholar/recommend?${qs(params)}`, { signal });
