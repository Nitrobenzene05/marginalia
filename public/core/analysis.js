import { reflowRecords, rawReflow } from './reflow-assist.js';
import { systemPrompt, limitsFor } from './llm-prompt.js';
import { getLang } from './i18n.js';

export const ANALYSIS_VERSION = 1;

const omittedSection = /^(?:acknowledg(?:e)?ments?|funding|financial support|ethics?|ethical (?:approval|statement|considerations?)|(?:declarations? of )?conflicts? of interest|declarations? of interest|(?:declarations? of )?competing interests?|author(?:s['’]?)? contributions?|credit authorship|references|bibliography|literature cited|works cited|notes and references)\b/i;
const appendixSection = /^(?:appendix|appendices|supplement(?:ary|al|s)?|supporting information)\b/i;
const sectionPriorities = [
  /^abstract\b/i, /^(?:introduction|background)\b/i, /^(?:(?:main |experimental )?results|findings)\b/i,
  /^(?:conclusions?|summary)\b/i, /^(?:(?:materials and |experimental )?methods?|methodology|experimental section|approach)\b/i,
  /^(?:discussion|limitations)\b/i,
];
const other = sectionPriorities.length;
const appendix = other + 1;

function compact(text) {
  return text?.replace(/\s+/gu, ' ').trim() ?? '';
}

export function blockIndex(paper) {
  const index = new Map();
  let section;
  for (const record of reflowRecords(rawReflow(paper))) {
    if (record.section) section = record.section;
    const { id, code, text } = record;
    if (!text?.trim() || record.section || ['t', 'au', 'fig', 'ref'].includes(code)) continue;
    index.set(id, {
      text, sectionId: section?.id ?? null, sectionTitle: section?.title ?? (code === 'ab' ? 'Abstract' : ''),
    });
  }
  return index;
}

export function buildDigest(paper, { maxChars = 32000 } = {}) {
  paper = rawReflow(paper);
  const entries = [];
  const stack = [];
  let group;
  for (const record of reflowRecords(paper)) {
    if (record.section) {
      const { title, number, level = 1 } = record.section;
      while (stack.length && stack.at(-1).level >= level) stack.pop();
      const parent = stack.at(-1);
      const inherited = parent?.priority;
      const kind = compact(title).replace(/^(?:\d+(?:\.\d+)*[.)]?|[IVX]+[.)]|[A-Z][.)])\s+/i, '');
      const match = sectionPriorities.findIndex(pattern => pattern.test(kind));
      const priority = inherited === -1 || omittedSection.test(kind) ? -1
        : inherited === appendix || appendixSection.test(kind) ? appendix
        : match >= 0 ? match : inherited ?? other;
      group = { heading: compact([number, title].filter(Boolean).join(' ')), priority, level, rows: [] };
      stack.push(group);
      if (priority >= 0) entries.push(group);
      continue;
    }
    const { id, code, text } = record;
    if (code === 'ab') entries.push({ heading: 'Abstract', priority: 0, rows: [id + ': ' + compact(text)] });
    if (!group || group.priority < 0 || ['fig', 'ref'].includes(code)) continue;
    const excerpt = compact(text);
    if (!excerpt || (code === 'eq' && !/[\p{L}\p{N}]/u.test(excerpt))) continue;
    group.rows.push(id + ': ' + excerpt);
  }
  const lines = ['Title: ' + compact(paper.title)];
  if (paper.keywords?.length) lines.push('Keywords: ' + compact(paper.keywords.join(', ')));
  entries.sort((a, b) => a.priority - b.priority);
  for (const { heading, rows } of entries) {
    if (!rows.length) continue;
    lines.push('', '## ' + heading);
    for (const row of rows) lines.push(row);
  }
  return lines.join('\n').slice(0, Math.max(0, maxChars)).replace(/[\uD800-\uDBFF]$/u, '');
}

const highlightTasks = {
  ja: 'ハイライトを行い、【ハイライト】の形式で JSON を出力してください。引用はすべて与えられたブロックから逐語的に抜き出すこと。同じデータセット、標本、表のデータを使っていることを原文の根拠が示す段落だけをグループにまとめ、共有の関係を説明すること。',
  'zh-CN': '请标重点，按【标重点】格式输出 JSON。每条引文必须逐字摘自给定块。只归组有原文证据表明使用同一数据集、样本或表格数据的段落，并解释共用关系。',
};

export function analysisMessages(paper, lang = getLang()) {
  return [
    { role: 'system', content: systemPrompt(lang) },
    { role: 'user', content: buildDigest(paper) },
    { role: 'user', content: highlightTasks[lang] || highlightTasks['zh-CN'] },
  ];
}

function normalizedQuote(text, positions) {
  let value = '';
  for (const match of text.matchAll(/[\s\u00ad]+|[^\s\u00ad]/gu)) {
    const [chars] = match;
    const start = match.index;
    if (/^[\s\u00ad]/u.test(chars)) {
      const wrappedWord = chars.startsWith('\u00ad') && /[\r\n]/u.test(chars) &&
        /[\p{L}\p{N}]$/u.test(text.slice(0, start)) && /^[\p{L}\p{N}]/u.test(text.slice(start + chars.length));
      if (!wrappedWord && /\s/u.test(chars)) {
        value += ' ';
        positions?.push({ start, end: start + chars.length });
      }
    } else {
      value += chars;
      // DOM Range and indexOf both use UTF-16 offsets.
      for (let i = 0; positions && i < chars.length; i++) positions.push({ start: start + i, end: start + i + 1 });
    }
  }
  return value;
}

export function locateQuote(text, quote) {
  if (typeof text !== 'string' || typeof quote !== 'string' || !quote.replace(/[\s\u00ad]/gu, '')) return null;
  const exact = text.indexOf(quote);
  if (exact !== -1) return { start: exact, end: exact + quote.length };
  const positions = [];
  const haystack = normalizedQuote(text, positions);
  const needle = normalizedQuote(quote).trim();
  const index = haystack.indexOf(needle);
  if (index === -1) return null;
  return { start: positions[index].start, end: positions[index + needle.length - 1].end };
}

function readAnalysis(raw) {
  try {
    if (typeof raw === 'string') raw = JSON.parse(raw.trim().replace(/^\x60{3}(?:json)?\s*|\s*\x60{3}$/gi, ''));
  } catch { return null; }
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : null;
}

const label = (value, limit) => typeof value === 'string' ? Array.from(value.trim()).slice(0, limit).join('') : '';

export function parseAnalysis(raw, paper, { lang = getLang() } = {}) {
  const lim = limitsFor(lang);
  const result = { metrics: [], claims: [], sources: [], dropped: 0, lang };
  const input = readAnalysis(raw);
  if (!input) return { ...result, dropped: 1 };
  const index = blockIndex(paper);
  const anchor = (blockId, quote) => {
    const text = index.get(blockId)?.text;
    const range = locateQuote(text, quote);
    return range && { blockId, quote: text.slice(range.start, range.end) };
  };
  const collect = (rows, target, limit, project) => {
    if (rows == null) return;
    if (!Array.isArray(rows)) { result.dropped++; return; }
    for (const row of rows) {
      const value = target.length < limit && project(row, target.length + 1);
      if (value) target.push(value);
      else result.dropped++;
    }
  };
  for (const [key, prefix, limit] of [['metrics', 'M', 12], ['claims', 'C', 8]]) {
    collect(input[key], result[key], limit, (row, n) => {
      const [blockId, quote, title] = Array.isArray(row) ? row : [row?.blockId, row?.quote, row?.title];
      const ref = anchor(blockId, quote);
      return ref && { id: prefix + n, ...ref, title: label(title, lim.hlTitle) };
    });
  }
  collect(input.sources, result.sources, 6, (row, n) => {
    const [name, why, entries] = Array.isArray(row) ? row : [row?.name, row?.why, row?.refs];
    const refs = [];
    const seen = new Map();
    collect(entries, refs, 6, entry => {
      const [blockId, quote, role] = Array.isArray(entry) ? entry : [entry?.blockId, entry?.quote, entry?.role];
      const ref = anchor(blockId, quote);
      if (!ref || seen.get(blockId)?.has(ref.quote)) return null;
      if (!seen.has(blockId)) seen.set(blockId, new Set());
      seen.get(blockId).add(ref.quote);
      return { ...ref, role: label(role, lim.use) };
    });
    return seen.size >= 2 ? { id: 'S' + n, name: label(name, 100), why: label(why, lim.why), refs } : null;
  });
  return result;
}
