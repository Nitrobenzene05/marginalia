import { t } from './i18n.js';
import { plainTex } from './texplain.js';
import { DISCIPLINES } from './classify.js';

// Geometry and metadata shared by the library's render and navigation code.
const families = {
  '#2E654B': ['chemistry', 'materials'],
  '#2E3D63': ['cs-ai', 'cs-systems'],
  '#2A5663': ['math', 'statistics'],
  '#4F3A63': ['physics', 'astronomy', 'earth-science'],
  '#345C4A': ['biology', 'medicine', 'neuroscience'],
  '#5D542E': ['economics', 'finance', 'social-political', 'education'],
  '#7A3B36': ['electrical', 'mechanical', 'civil-environment', 'psychology', 'linguistics'],
};
const palette = Object.keys(families);
const colors = new Map(Object.entries(families).flatMap(([color, ids]) => ids.map(id => [id, color])));
const disciplineOf = paper => paper.disciplinesLLM?.[0] || paper.disciplines?.[0];
const pagesOf = paper => Number.isFinite(paper.stats?.pages) && paper.stats.pages >= 0 ? paper.stats.pages : 12;
const textColor = '#F7FAF8';
const utf8 = new TextEncoder();
const luminance = rgb => rgb.reduce((sum, value, index) => {
  const channel = value / 255;
  const linear = channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4;
  return sum + linear * [.2126, .7152, .0722][index];
}, 0);
const maxLuminance = (luminance([247, 250, 248]) + .05) / 6 - .05;

export function hash32(str) {
  let hash = 0x811c9dc5;
  for (const byte of utf8.encode(String(str))) hash = Math.imul(hash ^ byte, 0x01000193);
  return hash >>> 0;
}

export function spineMetrics(paper) {
  const hash = hash32(paper.id);
  const family = colors.get(disciplineOf(paper)?.id) || palette[hash % palette.length];
  const base = family.slice(1).match(/../g).map(channel => parseInt(channel, 16));
  const lightness = (Math.max(...base) + Math.min(...base)) / 510;
  const delta = ((hash >>> 8) % 801 - 400) / 10000;
  const tint = delta >= 0 ? 255 : 0;
  let weight = Math.abs(delta) / (delta >= 0 ? 1 - lightness : lightness);
  let rgb = base.map(channel => Math.round(channel + (tint - channel) * weight));
  // Keep the palest variants legible against the same cloth lettering.
  while (weight > 0 && luminance(rgb) > maxLuminance) {
    weight = Math.max(0, weight - .002);
    rgb = base.map(channel => Math.round(channel + (tint - channel) * weight));
  }
  return {
    width: Math.max(34, Math.min(68, 26 + Math.sqrt(pagesOf(paper)) * 5.2)),
    height: 222 + hash % 33,
    color: '#' + rgb.map(value => value.toString(16).padStart(2, '0')).join('').toUpperCase(),
    textColor,
    band: ['double', 'waist', 'none'][(hash >>> 16) % 3],
    family,
  };
}

export function spineTitle(title) {
  return plainTex(String(title || '')).replace(/\s+/g, ' ').trim().split(/[:：—–]|\s+-\s+/u, 1)[0].trim();
}

const spineLabels = new Map([
  ['cs-ai', ['AI', 'AI']],
  ['cs-systems', ['SYSTEMS', 'SYS']],
  ['math', ['MATH', 'MATH']],
  ['statistics', ['STATS', 'STATS']],
  ['physics', ['PHYSICS', 'PHYS']],
  ['astronomy', ['ASTRO', 'ASTRO']],
  ['chemistry', ['CHEMISTRY', 'CHEM']],
  ['materials', ['MATERIALS', 'MTRL']],
  ['biology', ['BIOLOGY', 'BIO']],
  ['medicine', ['MEDICINE', 'MED']],
  ['neuroscience', ['NEURO', 'NEURO']],
  ['psychology', ['PSYCH', 'PSYCH']],
  ['economics', ['ECON', 'ECON']],
  ['finance', ['FINANCE', 'FIN']],
  ['electrical', ['CIRCUITS', 'ELEC']],
  ['mechanical', ['MECH', 'MECH']],
  ['civil-environment', ['CIVIL', 'CIVIL']],
  ['earth-science', ['EARTH', 'EARTH']],
  ['social-political', ['SOCIAL', 'SOC']],
  ['linguistics', ['LING', 'LING']],
  ['education', ['EDUC', 'EDUC']],
]);
const disciplineIdsByName = new Map(DISCIPLINES.map(({ en, id }) => [en.toLowerCase(), id]));
const computerScienceLabel = ['COMPUTER', 'COMP'];
const spineStopWords = new Set('of and the in for science sciences engineering studies research'.split(' '));
const spineAbbreviations = new Map([
  ['astrobiology', 'ASTRO.'], ['biology', 'BIO.'], ['computation', 'COMP.'], ['computational', 'COMP.'],
  ['computing', 'COMP.'], ['pharmacology', 'PHARM.'],
]);

function customAbbreviation(word) {
  if (!word) return '';
  const stem = word.match(/^([a-z]{4,}?)(?:ology|ics|istry|ation|ment|ing)$/u)?.[1];
  return spineAbbreviations.get(word) ?? (stem ? stem.slice(0, 5).toUpperCase() + '.' : '');
}

export function spineFoot(paper, width = spineMetrics(paper).width) {
  const w = Number.isFinite(width) ? Math.max(34, Math.min(68, width)) : 34;
  const innerW = w - 8;
  const discipline = disciplineOf(paper);
  const name = String(discipline?.en ?? '').trim().toLowerCase();
  const field = name.split(/[·/—]|\s+-\s+/u, 1)[0].trim();
  const refined = name.replace(/\bartificial intelligence$/u, 'ai');
  const fallback = spineLabels.get(paper.disciplines?.[0]?.id);
  const standard = spineLabels.get(discipline?.id) ??
    spineLabels.get(disciplineIdsByName.get(refined)) ??
    spineLabels.get(disciplineIdsByName.get(field)) ??
    (field === 'computer science' ? computerScienceLabel : undefined);
  let lines = [];
  if (!standard) {
    const words = (field.match(/[a-z]+/g) ?? []).filter(word => !spineStopWords.has(word));
    const core = words[0];
    const fits = word => word && word.length * 5.5 <= innerW;
    const fitsSmall = word => word.length * 4.6 <= innerW;
    const abbreviation = customAbbreviation(core);
    if (core?.length <= 7 && fits(core)) lines = [core.toUpperCase()];
    else if (abbreviation && fitsSmall(abbreviation)) lines = [abbreviation];
    else if (words.length === 2 && words.every(fitsSmall)) {
      lines = words.map(word => word.toUpperCase());
      return { text: lines.join(' '), size: 8.5, tracking: 0, lines };
    } else if (core && fitsSmall(core)) {
      lines = [core.toUpperCase()];
      return { text: lines[0], size: 8.5, tracking: -0.02, lines };
    }
  }
  if (!lines.length) {
    const [full, short] = standard ?? fallback ?? ['PAPER', 'PAPER'];
    lines = [full.length * 5.5 <= innerW ? full : short];
  }
  const [text] = lines;
  const size = text.length <= 4 ? (w >= 48 ? 10.5 : 10) : text.length <= 6 ? 9 : 8.5;
  const tracking = text.length <= 4 ? 0.08 : text.length <= 6 ? 0.04 : 0;
  return { text, size, tracking, lines };
}

function publicationYear(paper) {
  const year = String(paper.year ?? paper.publicationYear ?? paper.published ?? paper.arxiv?.published ?? '').match(/^\d{4}(?!\d)/)?.[0];
  if (year) return year;
  // Modern arXiv identifiers encode the submission year followed by the month.
  const arxiv = String(paper.arxiv?.id || (paper.source?.type === 'arxiv' ? paper.source.id : '') || '');
  const shortYear = arxiv.match(/(?:^|\/)(\d{2})(?:0[1-9]|1[0-2])(?:\.\d{4,5}|\d{3})(?:v\d+)?$/)?.[1];
  if (!shortYear) return '';
  return Number(shortYear) >= 91 ? `19${shortYear}` : `20${shortYear}`;
}

export function spineYear(paper) {
  return publicationYear(paper).slice(-2);
}

const addedAt = paper => paper.createdAt || paper.updatedAt || 0;
const orders = {
  recent: (a, b) => (b.openedAt || 0) - (a.openedAt || 0) || addedAt(b) - addedAt(a),
  added: (a, b) => addedAt(b) - addedAt(a),
  discipline: (a, b) => {
    const first = disciplineOf(a)?.id, second = disciplineOf(b)?.id;
    return Number(!first) - Number(!second) || (first || '').localeCompare(second || '', 'en') || addedAt(b) - addedAt(a);
  },
  thickness: (a, b) => pagesOf(b) - pagesOf(a) || addedAt(b) - addedAt(a),
};

export function groupShelves(papers, { filter = 'all', folders = [], sort = 'recent', query = '' } = {}) {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const list = papers.filter(paper => {
    if (paper.trial) return false;
    if (filter === 'unfiled' && paper.folders?.length) return false;
    if (filter !== 'all' && filter !== 'unfiled' && !paper.folders?.includes(filter)) return false;
    if (!terms.length) return true;
    const discipline = disciplineOf(paper);
    const authors = Array.isArray(paper.authors) ? paper.authors.map(author => author?.name || author).join(' ') : paper.authors;
    const year = publicationYear(paper);
    const haystack = [paper.title, authors, year, discipline?.zh, discipline?.ja, discipline?.en, discipline?.id, ...(paper.folders || [])]
      .filter(Boolean).join(' ').toLowerCase();
    return terms.every(term => haystack.includes(term));
  }).sort(Object.hasOwn(orders, sort) ? orders[sort] : orders.recent);
  const label = key => key === 'all' ? t('全部') : key === 'unfiled' ? t('未归档') : key;
  if (filter !== 'all' || !folders.length) return [{ key: filter, label: label(filter), roman: 'I', papers: list }];

  const groups = new Map([...new Set(folders), 'unfiled'].map(name => [name, []]));
  for (const paper of list) {
    const first = folders.find(name => paper.folders?.includes(name));
    groups.get(first ?? 'unfiled').push(paper);
  }
  return [...groups].filter(([, books]) => books.length)
    .map(([key, books], i) => ({ key, label: label(key), roman: toRoman(i + 1), papers: books }));
}

export function packRows(widths, rowWidth, gap) {
  const rows = [];
  let used = 0;
  for (const [index, width] of widths.entries()) {
    let row = rows.at(-1);
    if (!row || used + gap + width > rowWidth) {
      row = [];
      rows.push(row);
      used = 0;
    }
    used += (row.length ? gap : 0) + width;
    row.push(index);
  }
  return rows;
}

export function toRoman(n) {
  if (!Number.isSafeInteger(n) || n < 1 || n > 3999) return '';
  let result = '';
  for (const [value, numeral] of [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'],
    [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']]) {
    result += numeral.repeat(Math.floor(n / value));
    n %= value;
  }
  return result;
}

// Each row holds the usable items with their horizontal center, x.
export function nearestInRow(rows, rowIndex, x) {
  let nearest = null;
  let distance = Infinity;
  for (const item of rows[rowIndex] || []) {
    const candidate = Math.abs((typeof item === 'number' ? item : item.x) - x);
    if (candidate < distance) {
      nearest = item;
      distance = candidate;
    }
  }
  return nearest;
}
