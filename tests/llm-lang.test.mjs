import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import {
  SYSTEM_PROMPT, SYSTEM_PROMPT_JA, analyzePaper, analyzeHighlights, explainWord, paperContext, saveSettings, setCacheStore,
  translateParagraph,
} from '../public/core/llm.js';
import { systemPrompt, LIMITS } from '../public/core/llm-prompt.js';
import { analysisMessages, blockIndex, parseAnalysis } from '../public/core/analysis.js';
import { getLang, useLang } from '../public/core/i18n.js';

const paper = {
  id: 'lang-paper',
  title: 'Optimization in practice',
  disciplines: [{ zh: '计算机科学 · 优化', en: 'Computer Science · Optimization' }],
  abstract: 'We reduce bias in estimators.',
  keywords: ['optimization'],
  outline: [{ number: '1', title: 'Results' }],
  sections: [{ number: '1', title: 'Results', blocks: [{ type: 'paragraph', text: 'Our method reduces bias by 12 percent.' }] }],
};
const jaWord = {
  word: 'bias', lemma: 'bias', phonetic: '', pos: 'n.', meaning: 'あ'.repeat(60), senses: ['偏り'],
  domain: { field: '統計学', explain: 'い'.repeat(150) }, role: 'う'.repeat(120), collocations: [], level: '専門用語',
};
const initialLang = getLang();
const storageDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');

beforeEach(() => {
  const values = new Map();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: k => values.get(k) ?? null, setItem: (k, v) => values.set(k, String(v)), removeItem: k => values.delete(k) },
  });
  saveSettings({ key: 'mock-credential' });
});
afterEach(() => {
  useLang(initialLang);
  setCacheStore(undefined);
  if (storageDescriptor) Object.defineProperty(globalThis, 'localStorage', storageDescriptor);
  else delete globalThis.localStorage;
});

const reply = content => ({
  ok: true,
  text: async () => JSON.stringify({ choices: [{ message: { content: typeof content === 'string' ? content : JSON.stringify(content) } }] }),
});
function mockFetch(t, respond) {
  const calls = [];
  t.mock.method(globalThis, 'fetch', (_url, { body }) => { const r = JSON.parse(body); calls.push(r); return respond(r, calls.length); });
  return calls;
}
function memoryStore() {
  const records = new Map();
  return { records, get: async k => records.get(k), set: async (k, v) => { records.set(k, v); } };
}

test('the Japanese system prompt is a full, stable Japanese prompt with the same JSON contract', () => {
  assert.equal(systemPrompt('zh-CN'), SYSTEM_PROMPT);
  assert.equal(systemPrompt('ja'), SYSTEM_PROMPT_JA);
  assert.notEqual(SYSTEM_PROMPT_JA, SYSTEM_PROMPT);
  assert.doesNotMatch(SYSTEM_PROMPT_JA, /[们这设图译词]/u);
  for (const section of ['【単語】', '【翻訳】', '【注釈】', '【ハイライト】']) assert.ok(SYSTEM_PROMPT_JA.includes(section), section);
  for (const field of ['"word"', '"lemma"', '"phonetic"', '"pos"', '"meaning"', '"senses"', '"domain"', '"role"', '"collocations"', '"level"',
    '"oneLine"', '"problem"', '"method"', '"achievements"', '"limitations"', '"disciplines"', '"readingTips"', '"metrics"', '"claims"', '"sources"']) {
    assert.ok(SYSTEM_PROMPT_JA.includes(field), field);
  }
  assert.ok(LIMITS.ja.meaning > LIMITS['zh-CN'].meaning);
});

test('Japanese requests use the Japanese prompt and task messages; Chinese ones are unchanged', async t => {
  const calls = mockFetch(t, () => reply(jaWord));
  useLang('ja');
  await explainWord({ word: 'bias', sentence: 'We reduce bias.', paper, section: 'Results' });
  assert.equal(calls[0].messages[0].content, SYSTEM_PROMPT_JA);
  assert.match(calls[0].messages[1].content, /^論文情報\nタイトル：Optimization in practice/u);
  assert.match(calls[0].messages[2].content, /^単語の解説を行い/u);
  assert.equal(calls[0].max_tokens, 600);
  useLang('zh-CN');
  await explainWord({ word: 'bias', sentence: 'We reduce bias.', paper, section: 'Results' });
  assert.equal(calls[1].messages[0].content, SYSTEM_PROMPT);
  assert.equal(calls[1].messages[2].content, '请查词，按查词格式输出 JSON。\n所在章节：Results\n所在句子：We reduce bias.\n被选中的词或短语：「bias」');
  assert.equal(calls[1].max_tokens, 450);
  assert.match(paperContext(paper, 'zh-CN'), /^论文上下文\n标题：/u);
});

test('Japanese word results keep longer fields and carry their language', async t => {
  mockFetch(t, () => reply(jaWord));
  useLang('ja');
  const result = await explainWord({ word: 'bias', sentence: 'x', paper: { ...paper, id: 'len' } });
  assert.equal(Array.from(result.meaning).length, LIMITS.ja.meaning);
  assert.equal(Array.from(result.domain.explain).length, LIMITS.ja.explain);
  assert.equal(Array.from(result.role).length, LIMITS.ja.role);
  assert.equal(result.lang, 'ja');
});

test('caches are separate per language and old paper definitions are reused only in Chinese', async t => {
  const store = memoryStore();
  setCacheStore(store);
  const calls = mockFetch(t, (_, n) => reply({ ...jaWord, meaning: '意味 ' + n }));
  const p = { ...paper, id: 'cache-paper' };
  useLang('zh-CN');
  await explainWord({ word: 'bias', sentence: 's', paper: p });
  useLang('ja');
  const ja = await explainWord({ word: 'bias', sentence: 's', paper: p });
  assert.equal(calls.length, 2, 'the Chinese cache entry is not reused in Japanese');
  assert.equal(ja.lang, 'ja');
  assert.ok([...store.records.keys()].some(k => k.startsWith('ja|w|cache-paper|bias|')));
  assert.ok([...store.records.keys()].some(k => k.startsWith('w|cache-paper|bias|')));

  const legacy = { ...paper, id: 'legacy', wordCache: { bias: { ...jaWord, meaning: '偏差' } } };
  useLang('zh-CN');
  const reused = await explainWord({ word: 'bias', sentence: 's', paper: legacy });
  assert.equal(reused.reusedFromPaper, true);
  assert.equal(calls.length, 2);
  useLang('ja');
  const fresh = await explainWord({ word: 'bias', sentence: 's2', paper: legacy });
  assert.notEqual(fresh.reusedFromPaper, true);
  assert.equal(calls.length, 3);
});

test('overview, highlights and translation follow the language', async t => {
  const calls = mockFetch(t, request => {
    const task = request.messages[2].content;
    if (task.startsWith('この論文の注釈')) return reply({ oneLine: '概要', disciplines: [{ ja: '統計学 · 推定', en: 'Statistics' }] });
    if (task.startsWith('ハイライト')) return reply({ metrics: [], claims: [], sources: [] });
    return reply('訳文です。');
  });
  useLang('ja');
  const notes = await analyzePaper(paper);
  assert.equal(notes.lang, 'ja');
  assert.equal(calls[0].messages[0].content, SYSTEM_PROMPT_JA);
  assert.equal(calls[0].max_tokens, 2000);
  const highlights = await analyzeHighlights(paper);
  assert.equal(highlights.lang, 'ja');
  assert.equal(calls[1].max_tokens, 2200);
  assert.equal(JSON.stringify(calls[0].messages.slice(0, 2)), JSON.stringify(calls[1].messages.slice(0, 2)), 'shared prefix');
  assert.equal(await translateParagraph('Short text.', { paper }), '訳文です。');
  assert.match(calls[2].messages[2].content, /^次の段落を翻訳し/u);
  assert.equal(analysisMessages(paper, 'zh-CN')[0].content, SYSTEM_PROMPT);
});

test('Japanese highlight titles may be 26 characters', () => {
  const blockId = [...blockIndex(paper)].find(([, b]) => b.text.includes('reduces bias'))[0];
  const raw = { metrics: [[blockId, 'reduces bias', 'あ'.repeat(30)]], claims: [], sources: [] };
  assert.equal(Array.from(parseAnalysis(raw, paper, { lang: 'ja' }).metrics[0].title).length, 26);
  assert.equal(Array.from(parseAnalysis(raw, paper, { lang: 'zh-CN' }).metrics[0].title).length, 16);
});
