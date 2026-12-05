// Interface language. The Chinese source text is the key: t('同步') returns it as is in Chinese and looks it up in
// the Japanese table otherwise. The language is fixed for the life of a page; switching saves it and reloads.
import ja from '../i18n/ja.js';

export const LANGS = [
  { code: 'zh-CN', label: '简体中文', sub: 'SIMPLIFIED CHINESE', short: '中',
    hint: '左右拖动切换 · ← → / Enter · Esc 取消', name: '切换语言' },
  { code: 'ja', label: '日本語', sub: 'にほんご · JAPANESE', short: '日',
    hint: '左右にドラッグで切り替え · ← → / Enter · Esc キャンセル', name: '言語を切り替え' },
];

const STORAGE_KEY = 'marginalia.lang';
const tables = { ja };

export function detectLang() {
  try {
    const saved = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (LANGS.some(l => l.code === saved)) return saved;
  } catch { /* storage unavailable */ }
  const nav = String(globalThis.navigator?.language || '').toLowerCase();
  return nav.startsWith('ja') ? 'ja' : 'zh-CN';
}

let lang = detectLang();

export const getLang = () => lang;
export const langMeta = (code = lang) => LANGS.find(l => l.code === code) || LANGS[0];

/** Saves the choice; callers reload the page so every string is rendered once in the new language. */
export function saveLang(code) {
  if (!LANGS.some(l => l.code === code)) throw new Error('unknown language ' + code);
  globalThis.localStorage?.setItem(STORAGE_KEY, code);
}

/** For tests: switch the in-memory language and optionally the table. */
export function useLang(code, table) {
  lang = code;
  if (table) tables[code] = table;
}

const fill = (s, args) => args.length ? s.replace(/\{(\d+)\}/gu, (m, i) => (i < args.length ? String(args[i]) : m)) : s;

/** t('第 {0} 页', n): translated text with positional values filled in. */
export function t(text, ...args) {
  const s = lang === 'zh-CN' ? text : (tables[lang]?.[text] ?? text);
  return fill(s, args);
}

/** Discipline labels such as "自然科学 · 化学": a stored Japanese label wins, else each part is looked up. */
export function discLabel(d) {
  if (!d) return '';
  if (lang === 'ja') {
    if (d.ja) return d.ja;
    if (d.zh) return String(d.zh).split(/\s*·\s*/u).map(part => t(part)).join(' · ');
    return d.en || '';
  }
  return d.zh || d.en || '';
}

const ATTRS = ['title', 'aria-label', 'placeholder', 'alt'];

/** Translates the static markup of index.html in place (text nodes and a few attributes, exact matches only). */
export function translateDom(root) {
  if (lang === 'zh-CN' || !root) return;
  const doc = root.ownerDocument || root;
  const walker = doc.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */);
  const skip = node => node.parentElement?.closest('[lang="en"], [data-no-i18n], script, style');
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const raw = node.nodeValue, key = raw.trim();
    if (!key || skip(node)) continue;
    const out = tables[lang]?.[key];
    if (out !== undefined) node.nodeValue = raw.replace(key, out);
  }
  for (const el of root.querySelectorAll(ATTRS.map(a => `[${a}]`).join(','))) {
    if (el.closest('[data-no-i18n]')) continue;
    for (const a of ATTRS) {
      const v = el.getAttribute(a);
      const out = v && tables[lang]?.[v.trim()];
      if (out !== undefined && out !== null && v) el.setAttribute(a, out);
    }
  }
}
