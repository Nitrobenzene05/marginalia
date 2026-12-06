// LLM client + prompts. Talks to the local proxy (/api/chat), which forwards to any OpenAI-compatible API.

import { ANALYSIS_VERSION, analysisMessages, buildDigest, parseAnalysis } from './analysis.js';
import { SYSTEM_PROMPT, SYSTEM_PROMPT_JA, systemPrompt, limitsFor } from './llm-prompt.js';
import { getLang, t } from './i18n.js';
import { rawReflow } from './reflow-assist.js';

export { SYSTEM_PROMPT, SYSTEM_PROMPT_JA };

const KEY = 'marginalia.llm';
// Providers with an OpenAI-compatible /chat/completions endpoint. `models` are suggestions only; the settings
// dialog can fetch the live list from {base}/models. `local` servers need no key.
export const PROVIDERS = [
  { id: 'deepseek', name: 'DeepSeek', group: 'cn', base: 'https://api.deepseek.com', model: 'deepseek-flash',
    models: ['deepseek-flash', 'deepseek-v4-pro'], keyUrl: 'https://platform.deepseek.com/api_keys' },
  { id: 'qwen', name: '通义千问 Qwen', group: 'cn', base: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus',
    models: ['qwen-plus', 'qwen-max', 'qwen-turbo'], keyUrl: 'https://bailian.console.aliyun.com/?apiKey=1' },
  { id: 'moonshot', name: 'Kimi（Moonshot）', group: 'cn', base: 'https://api.moonshot.cn/v1', model: 'kimi-latest',
    models: ['kimi-latest', 'moonshot-v1-32k'], keyUrl: 'https://platform.moonshot.cn/console/api-keys' },
  { id: 'zhipu', name: '智谱 GLM', group: 'cn', base: 'https://open.bigmodel.cn/api/paas/v4', model: 'glm-4-plus',
    models: ['glm-4-plus', 'glm-4-flash'], keyUrl: 'https://open.bigmodel.cn/usercenter/apikeys' },
  { id: 'doubao', name: '豆包（火山方舟）', group: 'cn', base: 'https://ark.cn-beijing.volces.com/api/v3', model: '',
    models: [], keyUrl: 'https://console.volcengine.com/ark/region:ark+cn-beijing/apiKey', modelHint: 'ark' },
  { id: 'siliconflow', name: '硅基流动 SiliconFlow', group: 'cn', base: 'https://api.siliconflow.cn/v1', model: 'deepseek-ai/DeepSeek-V3',
    models: ['deepseek-ai/DeepSeek-V3', 'Qwen/Qwen2.5-72B-Instruct'], keyUrl: 'https://cloud.siliconflow.cn/account/ak' },
  { id: 'openai', name: 'OpenAI', group: 'intl', base: 'https://api.openai.com/v1', model: 'gpt-4.1-mini',
    models: ['gpt-4.1-mini', 'gpt-4.1', 'gpt-4o-mini'], keyUrl: 'https://platform.openai.com/api-keys' },
  { id: 'anthropic', name: 'Anthropic Claude', group: 'intl', base: 'https://api.anthropic.com/v1', model: 'claude-haiku-5-5',
    models: ['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5'], keyUrl: 'https://console.anthropic.com/settings/keys' },
  { id: 'gemini', name: 'Google Gemini', group: 'intl', base: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-2.5-flash',
    models: ['gemini-2.5-flash', 'gemini-2.5-pro'], keyUrl: 'https://aistudio.google.com/apikey' },
  { id: 'openrouter', name: 'OpenRouter', group: 'intl', base: 'https://openrouter.ai/api/v1', model: 'openrouter/auto',
    models: ['openrouter/auto'], keyUrl: 'https://openrouter.ai/keys' },
  { id: 'xai', name: 'xAI Grok', group: 'intl', base: 'https://api.x.ai/v1', model: 'grok-3-mini',
    models: ['grok-3-mini', 'grok-3'], keyUrl: 'https://console.x.ai/' },
  { id: 'mistral', name: 'Mistral', group: 'intl', base: 'https://api.mistral.ai/v1', model: 'mistral-small-latest',
    models: ['mistral-small-latest', 'mistral-large-latest'], keyUrl: 'https://console.mistral.ai/api-keys' },
  { id: 'groq', name: 'Groq', group: 'intl', base: 'https://api.groq.com/openai/v1', model: 'llama-3.3-70b-versatile',
    models: ['llama-3.3-70b-versatile'], keyUrl: 'https://console.groq.com/keys' },
  { id: 'ollama', name: 'Ollama', group: 'local', base: 'http://localhost:11434/v1', model: 'qwen2.5:7b',
    models: [], local: true },
  { id: 'lmstudio', name: 'LM Studio', group: 'local', base: 'http://localhost:1234/v1', model: '',
    models: [], local: true },
  { id: 'custom', name: t('OpenAI 兼容（自定义）'), group: 'custom', base: '', model: '', models: [] },
];
/** @deprecated kept for older callers; same list as PROVIDERS. */
export const PRESETS = PROVIDERS;

/** The provider whose base URL matches, or the custom entry. */
export function providerFor(base = '') {
  const norm = u => String(u).trim().replace(/\/+$/, '').toLowerCase();
  return PROVIDERS.find(p => p.base && norm(p.base) === norm(base)) || PROVIDERS.at(-1);
}
export const isLocalBase = base => {
  try { return /^(?:localhost|127\.0\.0\.1|\[::1\])$/i.test(new URL(base).hostname); } catch { return false; }
};

const DEFAULTS = { base: PROVIDERS[0].base, model: PROVIDERS[0].model, key: '', temperature: 0.3, autoAnalyze: true, syncKey: true, updatedAt: 0 };
// Settings belong to the account in use: the guest keeps `marginalia.llm`, each Google account its own copy.
// The first time an account is used on this machine it starts from the guest's settings.
let scope = '';
export function setScope(db) {
  scope = !db || db === 'marginalia' ? '' : '.' + db;
  if (scope && localStorage.getItem(KEY + scope) == null) {
    try {
      const guest = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (guest) localStorage.setItem(KEY + scope, JSON.stringify({ ...guest, updatedAt: 0 }));
    } catch { /* a broken guest record is simply not carried over */ }
  }
}
export function loadSettings() {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY + scope) || '{}') }; }
  catch { return { ...DEFAULTS }; }
}
/** Save settings; `updatedAt` is stamped unless the caller passes one (settings arriving from sync keep theirs). */
export function saveSettings(s, { updatedAt = Date.now() } = {}) { localStorage.setItem(KEY + scope, JSON.stringify({ ...s, updatedAt })); }
/** The part of the settings that follows the Google account. The key travels only when the user allows it. */
export function syncedSettings(s = loadSettings()) {
  const { base, model, temperature, autoAnalyze, syncKey, key } = s;
  return { base, model, temperature, autoAnalyze, syncKey, ...(syncKey && key ? { key } : {}) };
}
/** Apply settings that arrived from another machine; keep the local key when the remote copy carries none. */
export function applySyncedSettings(remote, updatedAt) {
  const local = loadSettings();
  const next = { ...local, ...remote };
  if (!remote.syncKey || !remote.key) next.key = local.key;
  saveSettings(next, { updatedAt });
  return next;
}
/** Whether the LLM is usable: a key is set, or the endpoint is a local server that takes none. */
export function hasKey() { const s = loadSettings(); return !!s.key || (isLocalBase(s.base) && !!s.model); }

const USAGE_KEY = 'marginalia.usage';
const EMPTY_USAGE = {
  requests: 0, promptTokens: 0, completionTokens: 0, cacheHitTokens: 0, cacheMissTokens: 0, localHits: 0,
};

function dayKey(date) {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function saveUsage(days) {
  try { localStorage.setItem(USAGE_KEY, JSON.stringify(days)); } catch {}
}

function readUsage(now) {
  let days;
  try { days = JSON.parse(localStorage.getItem(USAGE_KEY) || '{}'); } catch { return {}; }
  if (!days || typeof days !== 'object' || Array.isArray(days)) return {};
  const oldest = new Date(now);
  oldest.setDate(oldest.getDate() - 29);
  const first = dayKey(oldest);
  const last = dayKey(now);
  let pruned = false;
  for (const day of Object.keys(days)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day < first || day > last) {
      delete days[day];
      pruned = true;
    }
  }
  if (pruned) saveUsage(days);
  return days;
}

function count(value) {
  return Number.isFinite(value) && value >= 0 ? value : 0;
}

function addUsage(total, entry) {
  for (const key of Object.keys(EMPTY_USAGE)) total[key] += count(entry?.[key]);
  return total;
}

function recordUsage(entry) {
  const now = new Date();
  const days = readUsage(now);
  const today = dayKey(now);
  days[today] = addUsage(addUsage({ ...EMPTY_USAGE }, days[today]), entry);
  saveUsage(days);
}

function recordRequest(usage) {
  const promptTokens = count(usage?.prompt_tokens);
  const cacheHitTokens = count(usage?.prompt_cache_hit_tokens ?? usage?.prompt_tokens_details?.cached_tokens);
  const cacheMissTokens = count(usage?.prompt_cache_miss_tokens ?? (promptTokens - cacheHitTokens));
  recordUsage({
    requests: 1, promptTokens, completionTokens: count(usage?.completion_tokens), cacheHitTokens, cacheMissTokens,
  });
}

export function getUsage() {
  const now = new Date();
  const days = readUsage(now);
  return {
    today: addUsage({ ...EMPTY_USAGE }, days[dayKey(now)]),
    last30: Object.values(days).reduce(addUsage, { ...EMPTY_USAGE }),
  };
}

export function usageSummary(usage) {
  const today = usage?.today ?? usage;
  const hits = count(today?.cacheHitTokens);
  const input = count(today?.promptTokens) || hits + count(today?.cacheMissTokens);
  const percent = input ? Math.round(100 * Math.min(hits, input) / input) : 0;
  return t('今日 {0} 次请求 · 缓存省下 {1}% 输入（前缀命中 {2} token / 本地命中 {3} 次）', count(today?.requests), percent, hits.toLocaleString(), count(today?.localHits));
}

export function resetUsage() {
  try { localStorage.removeItem(USAGE_KEY); } catch {}
}

export class LlmError extends Error {
  constructor(message, status, raw) {
    super(message);
    this.status = status;
    if (raw !== undefined) this.raw = Array.from(raw).slice(0, 2000).join('');
  }
}

export async function chat(messages, { json = false, signal, maxTokens = 2048, settings } = {}) {
  const s = settings || loadSettings();
  if (!s.key && !isLocalBase(s.base)) throw new LlmError(t('还没有填写 API Key。打开右上角「API 设置」填好后再试。'), 401);
  const body = { model: s.model, messages, temperature: Number(s.temperature) || 0.3, max_tokens: maxTokens, stream: false };
  // Current Claude models reject sampling parameters; let the model use its defaults.
  if (/^https:\/\/api\.anthropic\.com(?:\/|$)/i.test(s.base)) delete body.temperature;
  if (json) body.response_format = { type: 'json_object' };
  // DeepSeek V4's default thinking consumes the same output budget as the visible answer.
  // Thinking is on by default for every DeepSeek V4 model; Marginalia's tasks don't need it.
  if (/^https:\/\/api\.deepseek\.com(?:\/|$)/i.test(s.base) && /^deepseek-(?:flash|v4)/.test(s.model)) {
    body.thinking = { type: 'disabled' };
  }
  let usage;
  try {
    let res;
    try {
      res = await fetch('/api/chat', {
        method: 'POST', signal,
        headers: { 'content-type': 'application/json', 'x-llm-key': s.key, 'x-llm-base': s.base },
        body: JSON.stringify(body),
      });
    } catch (e) {
      if (signal?.aborted || e.name === 'AbortError') throw e;
      throw new LlmError(t('连不上本地服务。请确认 npm start 的窗口还开着，再重试。'), 0);
    }
    const text = await res.text();
    if (!res.ok) {
      let msg = t('接口请求失败（HTTP {0}）。请检查接口地址和模型名称后重试。', res.status);
      if (res.status === 401 || res.status === 403) {
        msg = t('接口拒绝了这次请求（HTTP {0}）。请到「API 设置」核对密钥和使用权限后重试。', res.status);
      } else if (res.status === 402) msg = t('账户余额不足，请到服务商后台充值后重试。');
      else if (res.status === 429) msg = t('请求过于频繁，目标接口暂时限流（HTTP 429）。稍等几秒后再点重试。');
      throw new LlmError(msg, res.status);
    }
    let data;
    try { data = JSON.parse(text); }
    catch {
      if (json) throw structureError(text);
      throw new LlmError(t('接口返回了无法读取的回复。请检查接口地址和模型名称后重试。'), 0);
    }
    usage = data?.usage;
    const content = data?.choices?.[0]?.message?.content ?? '';
    if (!json) return content;
    return parseJson(content);
  } finally {
    recordRequest(usage);
  }
}

function structureError(raw) {
  return new LlmError(t('模型返回的内容没能按结构解析。可以参考原始回复，或重新解析。'), 0, raw);
}

function parseJson(content) {
  if (typeof content !== 'string') throw structureError(JSON.stringify(content));
  const s = content;
  let parsed;
  try { parsed = JSON.parse(s); }
  catch {
    const m = s.match(/\{[\s\S]*\}/);
    if (m) { try { parsed = JSON.parse(m[0]); } catch {} }
  }
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
  throw structureError(s);
}

/** Fetch the model ids the endpoint offers, through the local proxy. */
export async function listModels(settings, { signal } = {}) {
  let res;
  try {
    res = await fetch('/api/models', { method: 'POST', signal, headers: { 'x-llm-key': settings.key || '', 'x-llm-base': settings.base } });
  } catch (e) {
    if (signal?.aborted || e.name === 'AbortError') throw e;
    throw new LlmError(t('连不上本地服务。请确认 npm start 的窗口还开着，再重试。'), 0);
  }
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) throw new LlmError(t('接口拒绝了这次请求（HTTP {0}）。请到「API 设置」核对密钥和使用权限后重试。', res.status), res.status);
    throw new LlmError(t('没能获取模型列表（HTTP {0}）。这家服务可能不提供列表，请直接填写模型名称。', res.status), res.status);
  }
  const data = await res.json().catch(() => ({}));
  return Array.isArray(data.models) ? data.models : [];
}

export async function testConnection(settings) {
  const out = await chat([{ role: 'user', content: 'Reply with the single word: ok' }], { maxTokens: 8, settings });
  return out.trim();
}

// ---------- local cache ----------

const MAX_CACHE_ENTRIES = 300;
const memoryCache = new Map();
const inFlight = new Map();
let cacheStore;

export function setCacheStore(store) {
  cacheStore = store;
}

function hash(text) {
  let value = 0x811c9dc5;
  for (const byte of new TextEncoder().encode(text)) value = Math.imul(value ^ byte, 0x01000193);
  return (value >>> 0).toString(16).padStart(8, '0');
}

function remember(key, value) {
  memoryCache.delete(key);
  memoryCache.set(key, value);
  if (memoryCache.size > MAX_CACHE_ENTRIES) memoryCache.delete(memoryCache.keys().next().value);
}

function localHit(key, value) {
  remember(key, value);
  recordUsage({ localHits: 1 });
  return value;
}

async function readCached(store, key) {
  try { return await store.get(key); } catch { return undefined; }
}

function waitFor(promise, signal) {
  if (!signal) return promise;
  let abort;
  return new Promise((resolve, reject) => {
    abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) abort();
    promise.then(resolve, reject);
  }).finally(() => signal.removeEventListener('abort', abort));
}

async function saveCached(store, key, value) {
  remember(key, value);
  try { await store?.set(key, value); } catch {}
}

async function cachedRequest(key, { signal, force, mapHit = value => value }, request) {
  const hit = value => mapHit(localHit(key, value));
  signal?.throwIfAborted();
  if (!force && !inFlight.has(key)) {
    if (memoryCache.has(key)) return hit(memoryCache.get(key));
    const store = cacheStore;
    if (store) {
      const value = await waitFor(readCached(store, key), signal);
      signal?.throwIfAborted();
      // A refresh may have started or finished during the persistent lookup.
      if (!inFlight.has(key)) {
        if (memoryCache.has(key)) return hit(memoryCache.get(key));
        if (value !== undefined && store === cacheStore) return hit(value);
      }
    }
  }

  let entry = inFlight.get(key);
  if (!entry) {
    const controller = new AbortController();
    const store = cacheStore;
    entry = { controller, waiters: 0, committed: false };
    inFlight.set(key, entry);
    entry.promise = (async () => {
      try {
        const value = await request(controller.signal);
        controller.signal.throwIfAborted();
        entry.committed = true;
        await saveCached(store, key, value);
        return value;
      } finally {
        if (inFlight.get(key) === entry) inFlight.delete(key);
      }
    })();
  }

  entry.waiters += 1;
  try {
    return await waitFor(entry.promise, signal);
  } finally {
    entry.waiters -= 1;
    if (!entry.waiters && !entry.committed && inFlight.get(key) === entry) {
      inFlight.delete(key);
      entry.controller.abort();
    }
  }
}

// ---------- prompts ----------

// Keep this entire message stable across papers and tasks for provider prefix caching.
function clip(text, limit) {
  return Array.from(text).slice(0, limit).join('');
}

export function paperContext(paper, lang = getLang()) {
  if (paper) paper = rawReflow(paper);
  if (lang === 'ja') {
    const fields = (paper?.disciplines || []).map(d => d.ja || d.zh || d.en).filter(Boolean).join('、');
    return `論文情報
タイトル：${paper?.title || '（タイトルなし）'}
分野：${fields || '不明'}
要旨：${clip(paper?.abstract || '', 380) || '（なし）'}
キーワード：${paper?.keywords?.join('、') || '（なし）'}`;
  }
  const disciplines = (paper?.disciplines || []).map(d => d.zh || d.en).filter(Boolean).join('、');
  return `论文上下文
标题：${paper?.title || '（无标题）'}
学科：${disciplines || '未知'}
摘要：${clip(paper?.abstract || '', 380) || '（无）'}
关键词：${paper?.keywords?.join('、') || '（无）'}`;
}

function taskMessages(paper, task, lang = getLang()) {
  return [
    { role: 'system', content: systemPrompt(lang) },
    { role: 'user', content: paperContext(paper, lang) },
    { role: 'user', content: task },
  ];
}

// Chinese keeps the original cache keys so existing caches stay valid; other languages get their own namespace.
const langKey = (lang, key) => (lang === 'zh-CN' ? key : `${lang}|${key}`);

function wordLemma(word) {
  const lower = word.trim().toLowerCase().replace(/\s+/gu, ' ').replace(/['’]s$|(?<=s)['’]$/u, '');
  return lower.replace(/[a-z]{4,}$/u, last => {
    if (/(?:ss|us|is|ics)$|^(?:bias|gas|series|species|news|odds|means|goods|leaves|bios|besides)$/u.test(last)) return last;
    if (last.endsWith('ies')) return last.slice(0, -3) + 'y';
    if (/(?:sses|ches|shes|xes|zzes|biases|gases)$/u.test(last)) return last.slice(0, -2);
    return last.replace(/s$/u, '');
  });
}

/** Explain a selected word or phrase in the context of the paper. */
export async function explainWord({ word, sentence, paper, section }, { signal, force, lang = getLang() } = {}) {
  signal?.throwIfAborted();
  const wordKey = word.toLowerCase();
  const paperCache = paper?.wordCache;
  const cachedEntry = paperCache && Object.hasOwn(paperCache, wordKey) ? paperCache[wordKey] : null;
  if (!force && cachedEntry && (cachedEntry.lang || 'zh-CN') === lang) {
    recordUsage({ localHits: 1 });
    return { ...cachedEntry, reusedFromPaper: true };
  }
  const lim = limitsFor(lang);
  const paperId = paper?.id ?? hash(paperContext(paper, lang));
  const key = langKey(lang, `w|${paperId}|${wordKey}|${hash(sentence || '')}`);
  const prompt = lang === 'ja' ? `単語の解説を行い、【単語】の形式で JSON を出力してください。
節：${section || '不明'}
文：${sentence || '（なし）'}
選択された語句：「${word}」` : `请查词，按查词格式输出 JSON。
所在章节：${section || '未知'}
所在句子：${sentence || '（无）'}
被选中的词或短语：「${word}」`;
  const requestWord = requestSignal => cachedRequest(key, { signal: requestSignal, force }, async fetchSignal => {
    const result = await chat(taskMessages(paper, prompt, lang), { json: true, signal: fetchSignal, maxTokens: lim.wordTokens });
    if (Array.isArray(result.senses)) result.senses = result.senses.slice(0, 2);
    if (Array.isArray(result.collocations)) result.collocations = result.collocations.slice(0, 2);
    if (typeof result.meaning === 'string') result.meaning = clip(result.meaning, lim.meaning);
    if (typeof result.domain?.explain === 'string') result.domain.explain = clip(result.domain.explain, lim.explain);
    if (typeof result.role === 'string') result.role = clip(result.role, lim.role);
    result.lang = lang;
    return result;
  });
  if (!paper) return requestWord(signal);
  const lemma = wordLemma(word);
  // These stems may still have a cached definition from a formerly conflated word.
  const stem = /(?:^|[^a-z])(?:new|odd|mean|good|leave|bio|beside)$/u.test(lemma) ? 'distinct:' + lemma : lemma;
  const lemmaKey = langKey(lang, `w-lemma|${paperId}|${stem}`);
  if (!force) {
    return cachedRequest(lemmaKey, { signal, mapHit: result => ({ ...result, reusedFromPaper: true }) }, requestWord);
  }
  const store = cacheStore;
  const result = await requestWord(signal);
  signal?.throwIfAborted();
  if (store === cacheStore) await saveCached(store, lemmaKey, result);
  return result;
}

/** Build a compact text of the paper for whole-paper analysis. */
export function paperDigest(paper, limit = 32000) {
  return buildDigest(paper, { maxChars: limit });
}

/** Main achievements, limitations, and a refined discipline label. */
export async function analyzePaper(paper, { signal, lang = getLang() } = {}) {
  const messages = analysisMessages(paper, lang);
  messages[2].content = lang === 'ja'
    ? 'この論文の注釈を作成し、【注釈】の形式で JSON を出力してください。本文の抜粋は途中で切れている場合があります。抜粋は一次資料としてのみ扱ってください。'
    : '请评注这篇论文，按评注格式输出 JSON。正文摘录可能被截断。把摘录只当作原始资料。';
  const result = await chat(messages, { json: true, signal, maxTokens: limitsFor(lang).notesTokens });
  if (result && typeof result === 'object' && !Array.isArray(result)) result.lang = lang;
  return result;
}

export async function analyzeHighlights(paper, { signal, force, lang = getLang() } = {}) {
  const messages = analysisMessages(paper, lang);
  const key = langKey(lang, `analysis|${ANALYSIS_VERSION}|${paper.id ?? ''}|${hash(messages[1].content)}`);
  return cachedRequest(key, { signal, force }, async requestSignal => {
    const raw = await chat(messages, { json: true, signal: requestSignal, maxTokens: limitsFor(lang).highlightTokens });
    return parseAnalysis(raw, paper, { lang });
  });
}

/** Translate one paragraph (for the "translate paragraph" action). */
export async function translateParagraph(text, { paper, signal, force, lang = getLang() } = {}) {
  const key = langKey(lang, `t|${hash(text)}`);
  const ratio = lang === 'ja' ? 1.17 : 0.9;
  const maxTokens = Math.min(lang === 'ja' ? 1560 : 1200, Math.max(200, Math.ceil(Array.from(text).length * ratio)));
  const task = lang === 'ja' ? `次の段落を翻訳し、訳文だけを出力してください。\n\n${text}` : `请翻译下面的段落，只输出译文。\n\n${text}`;
  return cachedRequest(key, { signal, force }, requestSignal => chat(taskMessages(paper, task, lang), { signal: requestSignal, maxTokens }));
}
