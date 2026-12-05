import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import ja from '../public/i18n/ja.js';
import { discLabel, t, useLang, getLang, LANGS } from '../public/core/i18n.js';
import { allKeys, htmlKeys } from './i18n-keys.mjs';

const initial = getLang();
afterEach(() => useLang(initial));

// Characters that exist only in simplified Chinese; a Japanese string containing one was not translated.
const SIMPLIFIED = /[们这设图译词么说为钮页键认读该应选择种类载请为]/u;
const holes = s => (String(s).match(/\{\d+\}/gu) || []).sort().join(',');

test('every interface string has a Japanese translation', () => {
  const missing = allKeys().filter(key => !Object.hasOwn(ja, key));
  assert.deepEqual(missing, [], `untranslated: ${missing.slice(0, 10).join(' | ')}`);
});

test('translations keep their placeholders and are real Japanese', () => {
  for (const [key, value] of Object.entries(ja)) {
    assert.equal(typeof value, 'string', key);
    assert.ok(value.trim(), `empty translation for ${key}`);
    assert.equal(holes(value), holes(key), `placeholders differ for ${key}`);
    assert.doesNotMatch(value, SIMPLIFIED, `simplified Chinese left in: ${key} → ${value}`);
  }
});

test('index.html static text is covered, brand and navigation use the agreed Japanese names', () => {
  assert.ok(htmlKeys().length > 50);
  assert.equal(ja['页 边'], '余 白');
  assert.equal(ja['书库'], '書庫');
  assert.equal(ja['找论文'], '論文を探す');
  assert.equal(ja['复习'], '復習');
  assert.equal(ja['简体中文'], '中国語', 'language names shown in Japanese text');
  assert.equal(ja['Google 云端硬盘'], 'Google Drive');
});

test('t fills positional values and only translates in Japanese mode', () => {
  useLang('zh-CN');
  assert.equal(t('第 {0} 页', 3), '第 3 页');
  useLang('ja', { '第 {0} 页': '{0} ページ目', '同步': '同期' });
  assert.equal(t('第 {0} 页', 3), '3 ページ目');
  assert.equal(t('同步'), '同期');
  assert.equal(t('没有这条'), '没有这条');
});

test('discipline labels prefer a stored Japanese label, else translate each part', () => {
  useLang('ja', { 自然科学: '自然科学', 化学: '化学', 计算机科学: 'コンピュータ科学', 人工智能: '人工知能' });
  assert.equal(discLabel({ zh: '计算机科学 · 人工智能', en: 'CS · AI' }), 'コンピュータ科学 · 人工知能');
  assert.equal(discLabel({ ja: '情報科学 · 機械学習', en: 'x' }), '情報科学 · 機械学習');
  useLang('zh-CN');
  assert.equal(discLabel({ zh: '自然科学 · 化学' }), '自然科学 · 化学');
  assert.equal(discLabel({ ja: '化学', en: 'Chemistry' }), 'Chemistry');
});

test('the language list is ready for the dial', () => {
  assert.deepEqual(LANGS.map(l => l.code), ['zh-CN', 'ja']);
  for (const l of LANGS) for (const field of ['label', 'sub', 'short', 'hint', 'name']) assert.ok(l[field], `${l.code}.${field}`);
});

test('research-interest presets shown as chips are translated', async () => {
  const src = (await import('node:fs')).readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const presets = src.match(/const INTEREST_PRESETS = \{([\s\S]*?)\};/u)[1].match(/[㐀-鿿]+(?=:)/gu);
  assert.ok(presets.length >= 8);
  for (const key of presets) assert.ok(Object.hasOwn(ja, key), key);
});
