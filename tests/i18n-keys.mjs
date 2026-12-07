// Collects every Chinese source string the interface can show, so the Japanese table can be checked for coverage.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CJK = /[㐀-鿿]/u;
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');
const unescape = s => s.replace(/\\(.)/gu, (m, c) => ({ n: '\n', r: '\r', t: '\t' })[c] ?? c);

/** First arguments of t('…') calls. */
export function tKeys(rel) {
  const keys = [];
  for (const m of read(rel).matchAll(/(?<![\w.$])t\(\s*'((?:[^'\\\n]|\\.)*)'/gu)) keys.push(unescape(m[1]));
  return keys;
}

/** Static text and attributes of index.html that translateDom() replaces. */
export function htmlKeys(rel = 'public/index.html') {
  const html = read(rel).replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<!--[\s\S]*?-->/gu, '');
  const keys = [];
  for (const m of html.matchAll(/>([^<>]+)</gu)) {
    const text = m[1].replace(/&nbsp;/gu, ' ').replace(/&amp;/gu, '&').trim();
    if (CJK.test(text)) keys.push(text);
  }
  for (const m of html.matchAll(/\s(?:title|aria-label|placeholder|alt)="([^"]*)"/gu)) {
    const text = m[1].replace(/&amp;/gu, '&').trim();
    if (CJK.test(text)) keys.push(text);
  }
  return keys;
}

/** Error messages the local server sends back as { error }. */
export function serverKeys(rel) {
  const keys = [];
  for (const m of read(rel).matchAll(/'((?:[^'\\\n]|\\.)*)'/gu)) {
    const text = unescape(m[1]);
    if (CJK.test(text)) keys.push(text);
  }
  return keys;
}

/** Discipline names are shown part by part ("自然科学 · 化学" → two keys). */
export function disciplineKeys() {
  const keys = [];
  for (const m of read('public/core/classify.js').matchAll(/'([^'\n]*[㐀-鿿][^'\n]*)'/gu)) {
    if (m[1].includes(' · ')) keys.push(...m[1].split(/\s*·\s*/u));
  }
  return keys;
}

export const UI_FILES = [
  'public/app.js', 'public/core/bookshelf.js', 'public/core/flow-modes.js', 'public/core/folder.js', 'public/core/google.js',
  'public/core/scholar.js', 'public/core/pdf-resolve.js', 'public/core/theme.js', 'public/core/homeart.js', 'public/core/llm.js', 'public/core/i18n.js',
  'public/core/updater-ui.js', 'public/core/release-notes.js',
];
export const SERVER_FILES = ['server.mjs', 'google.mjs', 'folder-sync.mjs'];

export function allKeys() {
  const set = new Set();
  for (const f of UI_FILES) if (fs.existsSync(path.join(root, f))) tKeys(f).forEach(k => set.add(k));
  htmlKeys().forEach(k => set.add(k));
  for (const f of SERVER_FILES) serverKeys(f).forEach(k => set.add(k));
  disciplineKeys().forEach(k => set.add(k));
  return [...set].filter(k => CJK.test(k));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const out = process.argv[2];
  const keys = allKeys();
  if (out) fs.writeFileSync(out, JSON.stringify(keys, null, 1));
  console.log(keys.length, 'keys');
}
