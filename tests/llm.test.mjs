import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import {
  SYSTEM_PROMPT, LlmError, analyzePaper, analyzeHighlights, chat, explainWord, getUsage, paperContext, paperDigest,
  resetUsage, saveSettings, setCacheStore, testConnection, translateParagraph, usageSummary,
} from '../public/core/llm.js';

const USAGE_KEY = 'marginalia.usage';
const paper = {
  id: 'prefix-paper',
  title: 'Optimization in practice',
  disciplines: [{ zh: '计算机科学 · 优化', en: 'Computer Science · Optimization' }],
  abstract: 'A'.repeat(600) + 'ABSTRACT_TAIL',
  keywords: ['optimization', 'bias'],
  outline: [{ number: '1', title: 'Results' }],
  sections: [{
    number: '1', title: 'Results',
    blocks: [{ type: 'paragraph', text: 'Our method reduces bias.' }, { type: 'equation', text: 'x = y' }],
  }],
};
const wordResult = {
  word: 'bias', lemma: 'bias', phonetic: '/ˈbaɪəs/', pos: 'n.',
  meaning: '偏差', senses: ['偏向', '误差'],
  domain: { field: '统计学', explain: '估计值的期望与真值的差。' },
  role: '本句用它衡量估计的系统性误差。',
  collocations: ['reduce bias', 'estimation bias'],
  level: '学科术语',
};
const analysisResult = {
  oneLine: '提出减少偏差的方法。', problem: '估计存在偏差。', method: '对估计值进行校正。',
  achievements: [{ title: '减少偏差', detail: '实验中的偏差下降。' }],
  limitations: [{ title: '适用范围', detail: '其他样本尚待检验（推断）。' }],
  disciplines: [{ zh: '统计学 · 估计', en: 'Statistics · Estimation' }],
  readingTips: ['对照结果里的偏差指标。'],
};
const emptyUsage = {
  requests: 0, promptTokens: 0, completionTokens: 0, cacheHitTokens: 0, cacheMissTokens: 0, localHits: 0,
};
const storageDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');

beforeEach(() => {
  const values = new Map();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: key => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, String(value)),
      removeItem: key => values.delete(key),
    },
  });
  saveSettings({ key: 'mock-credential' });
});

afterEach(() => {
  setCacheStore(undefined);
  if (storageDescriptor) Object.defineProperty(globalThis, 'localStorage', storageDescriptor);
  else delete globalThis.localStorage;
});

function reply(content, usage) {
  return {
    ok: true,
    text: async () => JSON.stringify({
      choices: [{ message: { content: typeof content === 'string' ? content : JSON.stringify(content) } }],
      usage,
    }),
  };
}

function mockFetch(t, respond) {
  const calls = [];
  t.mock.method(globalThis, 'fetch', (url, { body, signal }) => {
    assert.equal(url, '/api/chat');
    const request = JSON.parse(body);
    calls.push(request);
    return respond(request, calls.length, signal);
  });
  return calls;
}

test('word and translation tasks share a stable context, retain their response fields and keep legacy calls working', async t => {
  const calls = mockFetch(t, request => {
    const task = request.messages.at(-1).content;
    if (task.startsWith('请查词')) return reply(wordResult);
    if (task.startsWith('请评注')) return reply(analysisResult);
    return reply('译文。');
  });
  const first = await explainWord({ word: 'bias', sentence: 'We reduce bias.', paper, section: 'Results' });
  await explainWord({ word: 'variance', sentence: 'Variance is bounded.', paper, section: 'Method' });
  assert.equal(await translateParagraph('Translate this paragraph.', { paper }), '译文。');
  assert.deepEqual(await analyzePaper(paper), { ...analysisResult, lang: 'zh-CN' });
  assert.deepEqual(await analyzePaper(paper), { ...analysisResult, lang: 'zh-CN' });
  assert.equal(await translateParagraph('Legacy translation.', { signal: new AbortController().signal }), '译文。');

  assert.deepEqual(first, { ...wordResult, lang: 'zh-CN' });
  assert.equal(calls.length, 6);
  const prefix = calls[0].messages.slice(0, 2);
  assert.deepEqual(prefix, [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: paperContext(paper) },
  ]);
  for (const call of calls.slice(0, 3)) {
    assert.equal(call.messages.length, 3);
    assert.equal(JSON.stringify(call.messages.slice(0, 2)), JSON.stringify(prefix));
  }
  assert.deepEqual(calls[5].messages[0], prefix[0]);
  assert.equal(calls[5].messages[1].content, paperContext());
  assert.notEqual(calls[0].messages[2].content, calls[1].messages[2].content);
  assert.match(prefix[1].content, /Optimization in practice[\s\S]*计算机科学[\s\S]*A{380}[\s\S]*optimization、bias/);
  assert.doesNotMatch(prefix[1].content, /ABSTRACT_TAIL/);
  assert.equal(paperContext({ ...paper, disciplinesLLM: analysisResult.disciplines }), paperContext(paper));
  assert.match(calls[3].messages[1].content, /Our method reduces bias\./);
  assert.match(calls[3].messages[2].content, /^请评注/);
  assert.doesNotMatch(calls[3].messages[2].content, /Optimization in practice|x = y/);
  assert.equal(paperDigest(paper, 20), 'Title: Optimization ');
  assert.ok(Array.from(SYSTEM_PROMPT).length >= 2550, 'keep the fixed prompt near or above 1200 tokens');
  assert.match(SYSTEM_PROMPT, /【查词】[\s\S]*【翻译】[\s\S]*【评注】/);
  assert.deepEqual(calls.map(call => call.max_tokens), [450, 450, 200, 1600, 1600, 200]);
  assert.deepEqual(calls[0].response_format, { type: 'json_object' });
  assert.equal(calls[2].response_format, undefined);
  assert.deepEqual(calls[3].response_format, { type: 'json_object' });
  assert.ok(calls.every(call => call.thinking?.type === 'disabled'));
});

test('word limits use Unicode characters and translation budgets round up and clamp', async t => {
  const oversized = {
    ...wordResult,
    meaning: '偏'.repeat(40),
    senses: [...wordResult.senses, '第三个义项'],
    domain: { ...wordResult.domain, explain: '𠮷'.repeat(85) },
    role: '据'.repeat(65),
    collocations: [...wordResult.collocations, 'another collocation'],
  };
  const calls = mockFetch(t, request => reply(request.response_format ? oversized : '译文'));
  const result = await explainWord({ word: 'oversized', sentence: 'The reply exceeded its limits.', paper });
  assert.deepEqual(Object.keys(result).sort(), [...Object.keys(wordResult), 'lang'].sort());
  assert.deepEqual(Object.keys(result.domain).sort(), Object.keys(wordResult.domain).sort());
  assert.equal(result.meaning, '偏'.repeat(30));
  assert.deepEqual(result.senses, wordResult.senses);
  assert.deepEqual(result.collocations, wordResult.collocations);
  assert.equal(result.domain.explain, '𠮷'.repeat(80));
  assert.equal(result.role, '据'.repeat(60));

  for (const text of ['Short', '𠮷'.repeat(401), 'z'.repeat(2000)]) await translateParagraph(text);
  assert.deepEqual(calls.map(call => call.max_tokens), [450, 200, 361, 1200]);
});

test('word cache keys depend on paper, lowercase word and sentence, and force refreshes both stores', async t => {
  const records = new Map();
  const reads = [];
  const writes = [];
  const key = 'w|word-cache-paper|bias|4f9f2cab';
  const lemma = 'w-lemma|word-cache-paper|bias';
  records.set(key, wordResult);
  setCacheStore({
    get: async key => { reads.push(key); return records.get(key); },
    set: async (key, value) => { writes.push(key); records.set(key, value); },
  });
  const calls = mockFetch(t, (_, call) => reply({ ...wordResult, meaning: `偏差 ${call}` }));
  const args = { word: 'BIAS', sentence: 'hello', paper: { ...paper, id: 'word-cache-paper' } };
  assert.deepEqual(await explainWord(args), wordResult);
  assert.deepEqual(await explainWord({ ...args, word: 'bias' }), { ...wordResult, reusedFromPaper: true });
  assert.deepEqual(reads, [lemma, key]);
  assert.equal(calls.length, 0);

  const refreshed = await explainWord(args, { force: true });
  assert.equal(refreshed.meaning, '偏差 1');
  assert.deepEqual(reads, [lemma, key]);
  assert.deepEqual(writes, [lemma, key, lemma]);
  assert.deepEqual(records.get(key), refreshed);
  assert.deepEqual(await explainWord(args), { ...refreshed, reusedFromPaper: true });
  assert.deepEqual(await explainWord({ ...args, sentence: 'world' }), { ...refreshed, reusedFromPaper: true });
  await explainWord({ ...args, paper: { ...args.paper, id: 'other-word-cache-paper' } });
  assert.deepEqual(writes, [lemma, key, lemma, 'w|other-word-cache-paper|bias|4f9f2cab', 'w-lemma|other-word-cache-paper|bias']);
  assert.equal(calls.length, 2);
  assert.equal(getUsage().today.localHits, 4);
});

test('same translation shares one in-flight call and one cache entry across papers', async t => {
  const calls = mockFetch(t, (_, index) => reply(`译文 ${index}`));
  const text = 'Shared translation.';
  const other = { ...paper, id: 'other-translation-paper', title: 'Different paper' };
  assert.deepEqual(await Promise.all([
    translateParagraph(text, { paper }),
    translateParagraph(text, { paper: other }),
    translateParagraph(text, { paper, force: true }),
  ]), ['译文 1', '译文 1', '译文 1']);
  assert.equal(getUsage().today.localHits, 0);
  assert.equal(await translateParagraph(text, { paper: other }), '译文 1');
  assert.equal(await translateParagraph(text, { force: true }), '译文 2');
  assert.equal(await translateParagraph(text), '译文 2');
  assert.equal(calls.length, 2);
  assert.equal(getUsage().today.localHits, 2);
});

test('translation persistence uses only the text hash and force skips its stored value', async t => {
  const key = 't|4f9f2cab';
  const reads = [];
  const records = new Map([[key, '已有译文']]);
  setCacheStore({
    get: async key => { reads.push(key); return records.get(key); },
    set: async (key, value) => { records.set(key, value); },
  });
  const calls = mockFetch(t, () => reply('新译文'));
  assert.equal(await translateParagraph('hello', { paper, force: true }), '新译文');
  assert.deepEqual(reads, []);
  assert.deepEqual([...records], [[key, '新译文']]);
  assert.equal(await translateParagraph('hello', { paper: { ...paper, id: 'unrelated-paper' } }), '新译文');
  assert.equal(calls.length, 1);
});

test('a canceled waiter does not cancel a shared fetch, and a fully canceled request can be retried', async t => {
  const upstream = [];
  const calls = mockFetch(t, (_, index, signal) => new Promise((resolve, reject) => {
    upstream.push({ signal, resolve: () => resolve(reply(`译文 ${index}`)) });
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  }));
  const controller = new AbortController();
  const text = 'Shared cancel.';
  const first = translateParagraph(text, { signal: controller.signal });
  const second = translateParagraph(text);
  controller.abort();
  await assert.rejects(first, { name: 'AbortError' });
  assert.equal(upstream[0].signal.aborted, false);
  upstream[0].resolve();
  assert.equal(await second, '译文 1');
  assert.equal(calls.length, 1);

  const last = new AbortController();
  const textToRetry = 'Cancel all, then retry.';
  const canceled = translateParagraph(textToRetry, { signal: last.signal });
  last.abort();
  await assert.rejects(canceled, { name: 'AbortError' });
  assert.equal(upstream[1].signal.aborted, true);
  const retry = translateParagraph(textToRetry);
  upstream[2].resolve();
  assert.equal(await retry, '译文 3');
});

test('the memory cache keeps 300 entries and promotes recently read entries', async t => {
  const calls = mockFetch(t, () => reply('译文'));
  for (let index = 0; index < 300; index++) await translateParagraph(`LRU paragraph ${index}`);
  await translateParagraph('LRU paragraph 0');
  await translateParagraph('LRU paragraph 300');
  await translateParagraph('LRU paragraph 0');
  assert.equal(calls.length, 301);
  await translateParagraph('LRU paragraph 1');
  assert.equal(calls.length, 302);
});

test('persistent storage failures fall back to memory, and rejected requests are retryable', async t => {
  setCacheStore({
    get: async () => { throw Error('read unavailable'); },
    set: async () => { throw Error('write unavailable'); },
  });
  const calls = mockFetch(t, (_, call) => call === 1
    ? { ok: false, status: 429, text: async () => '' }
    : reply('译文'));
  await assert.rejects(translateParagraph('Retry after rejected request.'), error => error instanceof LlmError && error.status === 429);
  assert.equal(await translateParagraph('Retry after rejected request.'), '译文');
  assert.equal(await translateParagraph('Retry after rejected request.'), '译文');
  assert.equal(calls.length, 2);
});

test('usage adds DeepSeek and OpenAI counts, prunes to 30 local days, and resets', async t => {
  function daysAgo(offset) {
    const date = new Date();
    date.setDate(date.getDate() - offset);
    return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
      .map(value => String(value).padStart(2, '0')).join('-');
  }
  const oldest = daysAgo(29);
  const stale = daysAgo(30);
  localStorage.setItem(USAGE_KEY, JSON.stringify({
    [oldest]: { requests: 1, promptTokens: 30, completionTokens: 8, cacheMissTokens: 30 },
    [stale]: { requests: 100, promptTokens: 500 },
  }));

  const calls = mockFetch(t, (_, index) => {
    if (index === 1) return reply(wordResult, {
      prompt_tokens: 1500, completion_tokens: 125, prompt_cache_hit_tokens: 1216, prompt_cache_miss_tokens: 284,
    });
    if (index === 2) return reply('译文', {
      prompt_tokens: 1600, completion_tokens: 90, prompt_tokens_details: { cached_tokens: 1280 },
    });
    return reply('ok');
  });
  await explainWord({ word: 'usage', sentence: 'Collect the usage.', paper });
  saveSettings({ key: 'mock-credential', base: 'https://api.openai.com', model: 'mock-openai' });
  await translateParagraph('Account for the use of local cache.');
  await translateParagraph('Account for the use of local cache.');
  await chat([{ role: 'user', content: 'An ordinary chat round.' }]);
  assert.equal(await testConnection({ key: 'mock-credential', model: 'custom', base: 'https://example.test' }), 'ok');
  assert.equal(calls.length, 4);
  assert.equal(calls[1].thinking, undefined);
  assert.equal(calls[3].max_tokens, 8);
  assert.equal(calls[3].messages.length, 1);
  assert.deepEqual(getUsage(), {
    today: { requests: 4, promptTokens: 3100, completionTokens: 215, cacheHitTokens: 2496, cacheMissTokens: 604, localHits: 1 },
    last30: { requests: 5, promptTokens: 3130, completionTokens: 223, cacheHitTokens: 2496, cacheMissTokens: 634, localHits: 1 },
  });
  const stored = localStorage.getItem(USAGE_KEY);
  assert.deepEqual(Object.keys(JSON.parse(stored)).sort(), [oldest, daysAgo(0)].sort());
  assert.ok(!stored.includes('mock-credential'));
  resetUsage();
  assert.equal(localStorage.getItem(USAGE_KEY), null);
  assert.deepEqual(getUsage(), { today: emptyUsage, last30: emptyUsage });
});

test('shares the overview digest byte-for-byte and caches validated highlights by digest version', async t => {
  const { blockIndex } = await import('../public/core/analysis.js');
  const [, blockId] = [...blockIndex(paper).keys()];
  const highlights = { metrics: [[blockId, 'reduces bias', '降低偏差'], [blockId, 'invented result', '不实条目']] };
  const calls = mockFetch(t, request => reply(request.max_tokens === 1600 ? analysisResult : highlights));
  const saved = new Map();
  setCacheStore({ get: key => saved.get(key), set: (key, value) => saved.set(key, value) });
  const original = { ...paper, id: 'highlights-paper' };
  await analyzePaper(original);
  const adjusted = {
    ...original, title: 'Display title', abstract: 'Display abstract', disciplinesLLM: analysisResult.disciplines,
    assist: { ops: { title: ['b0'] } }, reflowOriginal: { title: original.title, abstract: original.abstract },
  };
  const result = await analyzeHighlights(adjusted);
  assert.deepEqual(result, {
    metrics: [{ id: 'M1', blockId, quote: 'reduces bias', title: '降低偏差' }], claims: [], sources: [], dropped: 1, lang: 'zh-CN',
  });
  assert.deepEqual(await analyzeHighlights(original), result);
  assert.equal(calls.length, 2);
  assert.equal(JSON.stringify(calls[0].messages.slice(0, 2)), JSON.stringify(calls[1].messages.slice(0, 2)));
  assert.match(calls[1].messages[2].content, /^请标重点/u);
  assert.equal(calls[1].max_tokens, 1800);
  assert.deepEqual(calls[1].response_format, { type: 'json_object' });
  assert.match([...saved.keys()][0], /^analysis\|1\|highlights-paper\|[a-f0-9]{8}$/u);

  await analyzeHighlights(original, { force: true });
  await analyzeHighlights({ ...original, keywords: [...original.keywords, 'changed'] });
  assert.equal(calls.length, 4);
  assert.equal(getUsage().today.localHits, 1);
  assert.equal(paperContext(adjusted), paperContext(original));
});

test('the same paper reuses regular plurals and possessives without fetching again', async t => {
  const calls = mockFetch(t, () => reply(wordResult));
  const original = { ...paper, id: 'plural-paper' };
  for (const [singular, variant] of [['policy', "POLICIES'"], ['class', 'Classes'], ['dataset', 'DATASET’S'], ['box', 'boxes']]) {
    const args = { word: singular, sentence: 'First sentence', paper: original };
    assert.deepEqual(await explainWord(args), { ...wordResult, lang: 'zh-CN' });
    assert.deepEqual(await explainWord({ ...args, word: variant, sentence: 'Different sentence' }), {
      ...wordResult, lang: 'zh-CN', reusedFromPaper: true,
    });
  }
  assert.equal(calls.length, 4);
  assert.equal(getUsage().today.localHits, 4);
  await explainWord({ word: 'policies', sentence: 'Another sentence', paper: original }, { force: true });
  assert.equal(calls.length, 5);
  assert.match(calls.at(-1).messages.at(-1).content, /Another sentence/u);
});

test('paper definitions count as local hits and misleading word endings keep distinct definitions', async t => {
  const calls = mockFetch(t, () => reply(wordResult));
  const paper = { id: 'distinct-words', wordCache: { means: { meaning: '方法' } } };
  assert.deepEqual(await explainWord({ word: 'Means', paper }), { meaning: '方法', reusedFromPaper: true });
  assert.equal(getUsage().today.localHits, 1);
  assert.equal(calls.length, 0);

  const other = { id: 'distinct-lemmas' };
  for (const [stem, word] of [['new', 'news'], ['odd', 'odds'], ['mean', 'means'], ['good', 'goods'],
    ['leave', 'leaves'], ['bio', 'bios'], ['beside', 'besides']]) {
    await explainWord({ word: stem, paper: other });
    assert.deepEqual(await explainWord({ word, paper: other }), { ...wordResult, lang: 'zh-CN' });
  }
  assert.equal(calls.length, 14);
});

test('usageSummary formats today’s counts and percentage', () => {
  const today = { ...emptyUsage, requests: 7, cacheHitTokens: 192, cacheMissTokens: 64, localHits: 3 };
  assert.equal(usageSummary({ today, last30: {} }), '今日 7 次请求 · 缓存省下 75% 输入（前缀命中 192 token / 本地命中 3 次）');
  assert.equal(usageSummary(emptyUsage), '今日 0 次请求 · 缓存省下 0% 输入（前缀命中 0 token / 本地命中 0 次）');
});
