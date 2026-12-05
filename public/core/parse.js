// PDF coordinates are measured in points from the top-left of each page.
const BASELINE_TOLERANCE = 0.5; // Fraction of a line's font size.
const ITEM_GAP = 1.5; // Largest in-line horizontal gap, in font sizes.
const SPACE_GAP = 0.15; // Insert a space when the gap exceeds this fraction of an em.
const LEFT_EDGE = 0.55;
const RIGHT_START = 0.45;
const SPANNING_WIDTH = 0.6;
const MIN_COLUMN_LINES = 5;
const COLUMN_ALIGNMENT = 0.025; // Fraction of page width for clustered line starts.
const MARGIN_BAND = 0.08;
const MARGIN_POSITION_TOLERANCE = 0.01; // Fraction of page height.
const REPEATED_PAGE_FRACTION = 0.5;
const PARAGRAPH_GAP = 1.4;
const DEFAULT_LEADING = 1.2; // Baseline distance in font sizes when no sample is available.
const FIRST_LINE_INDENT = 0.7; // Minimum new indent, in font sizes.
const SHORT_LINE = 0.75; // Fraction of the measured column width.
const TITLE_LINE_GAP = 2; // Largest gap between consecutive title baselines, in font sizes.
const HEADING_SIZE = 1.15;
const MAX_HEADING_LENGTH = 120;
const MAX_HEADING_WORDS = 12;
const MAX_AUTHORS_LENGTH = 300;
const MATH_FRACTION = 0.4;
const MATH_FONT = /CMMI|CMSY|CMEX|MTEX|Math|Symbol|MSAM|MSBM|STIX|CambriaMath/i;
const ISOLATED_OPERATOR = /(?<![\p{L}\p{N}])[=+*/^<>−±∓×÷∑∏∫√≈≠≤≥≪≫∝∞∂∇∈∉→↔]+(?![\p{L}\p{N}])/gu;

const ORNAMENT = /^(?:[\uE000-\uF8FF\u2700-\u27BF\u25A0-\u25FF•\x01])\s*/u;
const HEADING_PREFIX = /^(?:[-–—]\s+)/u;
const SECTION_MARKER = /^(?:[-–—]|[\uE000-\uF8FF\u2700-\u27BF\u25A0-\u25FF•\x01])$/u;
const SYMBOL_FONT = /(?:symbol|dingbat|wingdings|mt[\s-]*extra|universal|adv(?:mt|macmth|p(?:s?[0-9a-f]{6}|i\d))|math(?:pi|time)|stixnonunicode)/i;
const LEGACY_OPERATORS = { 'þ': '+', '¼': '=', 'ð': '(', 'Þ': ')', 'À': '−', 'Â': '·', 'Ã': '×', 'Ä': '÷', '\x02': '−' };
const HEADING_TAIL = /\b(?:a|an|the|and|or|nor|but|by|of|to|with|in|for|from|on|at|as|into|than)$/i;
const CONTINUATION = /^(?:[\p{Ll}([{]|[A-Z][a-z]?[\d⁺⁻+−]|\d+[a-z]?,? (?:and |or )?\p{Ll})/u; // "11 with …": a compound number mid-sentence
const NUMERIC_ROW = /^[+\-]?\d[\d.,%+\-]*(?:\s+[+\-]?[\d.,%]+)*$/;
const BOUNDARY_CONTINUATION = /^(?:[\p{Ll}\p{N})\]}]|[−–-]\d|[A-Z]{2,6},\s)/u;
const COMPOUND_SUFFIX = /^(?:based|membered|like|free|type|fold|derived|mediated|induced|dependent|independent|selective|specific|time|state|step|term|level|shaped|linked|driven|related)$/i;
const BODY_HEADING = /^(?:abstract|introduction|background|related work|(?:materials and |experimental )?methods?|experimental section|methodology|approach|experiments|results(?: and discussion)?|discussion|conclusions?|limitations|associated content|supporting information|author information|acknowledg(?:e)?ments|references(?: and notes| cited)?|notes and references|literature cited|works cited|cited literature|bibliography|appendix)$/i;
const CAPTION = /^(Figure|Fig\.|Scheme|Table|Chart)\s*(\d+[a-z]?)(?=[\s.:]|$)/i;
const ABSTRACT = /^Abstract(?:\s*[—–.:]\s*|$)/i;
const KEYWORDS = /^(?:Keywords|Index Terms|Key words)(?=\s|[.:—–-]|$)\s*[.:—–-]?\s*/i;
const REFERENCES = /^(?:References(?:\s+and\s+Notes|\s+Cited)?|Notes\s+and\s+References|Bibliography|Literature\s+Cited|Works\s+Cited|Cited\s+Literature)$/i;
const REFERENCE_NUMBER = /^(?:\[\d+\]\s*|\d+[.)]\s+|\d{1,3}\s+(?:[a-z]\)\s*)?(?:\p{Lu}\.\s?){1,3}\s*\p{Lu})/u;
const REFERENCE_AUTHOR_YEAR = /^\p{Lu}[\p{L}'’.-]+(?:[- ][\p{L}.]+)*\s*,[^;]*?\b\d{4}[a-z]?\b/u;
const AFFILIATION = /\b(?:universit(?:y|ies|é|ät)|institute|institut|laborator(?:y|ies)|lab|department|college|school|faculty|research|corporation|inc|ltd|technology|corresponding author|equal contribution)\b/i;
const EMAIL = /(?:[\w.+-]+|\{[^{}]+\})@[\w.-]+\.[a-z]{2,}/gi;
const ENGLISH_WORD = /(?<![\p{L}\p{N}])\p{Script=Latin}+(?:['’-]\p{Script=Latin}+)*(?![\p{L}\p{N}])/gu;
const MATH_SYMBOL = /[\p{Sm}α-ωΑ-Ω]/u;
const SENTENCE_END = /(?:\.(?!\d)|(?<!\d)\.|[:!?。！？])[”’"')\]]*(?:\s*(?:[⁰¹²³⁴⁵⁶⁷⁸⁹]+|\d{1,3}(?:[,–-]\d{1,3})*\)?|\[\d+(?:\s*[,–-]\s*\d+)*\]))?$/u;
const PUBLICATION_DATE = /^(?:received|revised|revision received|accepted|published(?: online| in issue)?)(?:\s*[:：]|\s+(?:\d|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d))/i;
const PAGE_METADATA = [
  /^(?:\(received\s+(?:on\s+)?\w+\s+\d|published on the web\b)/i,
  /^(?:©\s*(?:copyright\s*)?(?:\d{4}|\s*$)|all rights reserved\b|copyright\b|(?:the authors\.\s*)?published by american chemical society\b)/i,
  /^(?:(?:doi:\s*)?(?:https?:\/\/)?(?:dx\.)?doi\.org\/|(?:doi:\s*)?10\.\d{4,9}\/\S+$)/i,
  /^(?:(?:https?:\/\/)?pubs\.acs\.org(?:\/|\b)|see\s+https?:\/\/pubs\.acs\.org\/sharingguidelines\b|downloaded\s+(?:via|from)\b|arxiv:\s*\d)/i,
  /^(?:cite this\s*:|read online\b|access\s*(?:[|｜]|metrics|$)|metrics\s*&\s*more\b|article recommendations\b)/i,
  /^[*†‡]?\s*[sSıI]{2}\s+supporting information\s*$/iu,
  /^(?:article|journal of the american chemical society|american chemical society|acs omega|acs publications|open access)\s*$/i,
  /^(?:acs omega|j\.\s*am\.\s*chem\.\s*soc\.)\s*[|｜—–-]\s*article\s*$/i,
  /^(?:acs omega|j\.\s*am\.\s*chem\.\s*soc\.)\s+20\d{2}\b/i,
  /^(?:this (?:article|work|publication) is licensed under|creative commons attribution|original content from this work may be used)\b/i,
];

export function captionLabel(text) {
  const match = text.match(CAPTION);
  if (!match) return null;
  const [, kind, number] = match;
  const name = kind.toLowerCase();
  const remainder = text.slice(match[0].length);
  if (name !== 'fig.' && !/^\s*(?:[.:]|$)/.test(remainder) &&
      !(name === 'table' && /^\s+\p{Lu}/u.test(remainder))) return null;
  return (name === 'fig.' ? 'Figure' : name[0].toUpperCase() + name.slice(1)) + ' ' + number;
}

function figureContains(item, figures) {
  const x = item.x + item.w / 2;
  const y = item.y + item.h / 2;
  return figures.some(({ bbox: [left, top, width, height] }) =>
    x > left && x < left + width && y > top && y < top + height &&
    item.x >= left - 2 && item.x + item.w <= left + width + 2);
}

export function isCaptionStart(line, previous) {
  if (!captionLabel(line.text)) return false;
  if (!previous || line.labelBold || captionLabel(previous.text)) return true;
  const gap = line.y - previous.y;
  const runIn = gap > 0 && gap <= line.h * DEFAULT_LEADING &&
    Math.abs(line.x - previous.x) <= line.h &&
    Math.abs(line.h - previous.h) < line.h * 0.1 && line.font === previous.font &&
    previous.text.length >= 25 && !SENTENCE_END.test(previous.text);
  return !runIn;
}

export function dehyphenate(a, b, compounds) {
  const left = a.trimEnd();
  const right = b.trimStart();
  if (!left || !right) return left + right;
  const first = left.match(/([\p{L}\p{N}]+(?:[-‐‑−][\p{L}\p{N}]+)*)([-‐‑−])$/u);
  const second = right.match(/^[\p{L}\p{N}]+/u)?.[0];
  if (first && second) {
    const keep = first[2] !== '-' || /[\p{Lu}\p{N}]$/u.test(first[1]) ||
      /^[\p{Lu}\p{N}]/u.test(second) || COMPOUND_SUFFIX.test(second) ||
      compounds?.has((first[1] + '-' + second).toLowerCase().replace(/[‐‑−]/g, '-'));
    return (keep ? left : left.slice(0, -1)) + right;
  }
  return left + ' ' + right;
}

function documentWords(lines) {
  const compounds = new Set();
  const words = new Set();
  let suspectD = 0;
  for (const { text } of lines) {
    for (const word of text.match(/[\p{L}\p{N}]+(?:[-‐‑−][\p{L}\p{N}]+)+/gu) ?? []) {
      compounds.add(word.toLowerCase().replace(/[‐‑−]/g, '-'));
    }
    for (const word of text.match(/[\p{L}\p{N}]+/gu) ?? []) {
      if (/[a-z]D(?=[a-z])/g.test(word) && /^[a-z]+(?:D[a-z]+)+$/.test(word)) {
        suspectD += [...word.matchAll(/[a-z]D(?=[a-z])/g)].length;
      }
      if (/^(?:[A-Z])?[a-z]+$/.test(word)) words.add(word.toLowerCase());
    }
  }
  const commonFfi = /^(?:in)?(?:efficient(?:ly|s)?|efficienc(?:y|ies))$|^(?:(?:in)?sufficien(?:t(?:ly)?|cy)|difficult(?:y|ies)?|offic(?:e[rs]?s?|ial(?:s|ly)?)|coefficients?|affinit(?:y|ies)|traffic(?:s|ked|king)?|affirm(?:s|ed|ing|ation[s]?)?|affix(?:es|ed|ing)?|confined|proficien(?:t|cy))$/;
  const repair = text => text.replace(/[\p{L}\p{N}]+/gu, word => {
    if (suspectD >= 2 && /^[a-z]+(?:D[a-z]+)+$/.test(word)) {
      word = word.replace(/D/g, 'ff');
    }
    if (!/^(?:[A-Z])?[a-z]+$/.test(word) || !/ff(?=[b-df-hj-np-tv-z])/.test(word)) return word;
    const candidate = word.replace(/ff(?=[b-df-hj-np-tv-z])/g, 'ffi');
    const lower = candidate.toLowerCase();
    return words.has(lower) || commonFfi.test(lower) ? candidate : word;
  });
  return { join: (a, b) => dehyphenate(a, b, compounds), repair };
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function findGutter(rows, width) {
  const proseRows = rows.filter(row => row.items.some(item => item.str.trim().length > 20));
  const size = median((proseRows.length ? proseRows : rows).map(row => row.h));
  if (!size) return null;

  // Project body runs onto the horizontal axis. Known spanning front matter
  // and caption lines carry no evidence for or against a body gutter.
  const abstractRow = rows.find(row => ABSTRACT.test(row.items[0].str.trim()));
  const spans = rows.filter(row => !abstractRow || row.y >= abstractRow.y).map(row => {
    const runs = [];
    for (const item of row.items) {
      const last = runs.at(-1);
      if (last && item.x - last[1] < size * 0.7) last[1] = Math.max(last[1], item.x + item.w);
      else runs.push([item.x, item.x + item.w]);
    }
    const spanning = runs.some(([x, end]) => end - x > width * SPANNING_WIDTH);
    const text = row.items.map(item => item.str.trim()).join(' ');
    if (spanning && (captionLabel(text) || ABSTRACT.test(text) ||
        row.h >= size * HEADING_SIZE)) return { y: row.y, runs: [] };
    return { y: row.y, runs: runs.filter(([x, end]) => end - x >= width * 0.07) };
  }).filter(row => row.runs.length);
  // Each sample represents a fifth-em interval. Advance boxes include glyph bearings.
  const step = size / 5;
  const minX = width * 0.4;
  const band = [];
  let best;
  for (let x = minX; x <= width * 0.6; x += step) {
    const west = spans.filter(row => row.runs.some(([, right]) => right <= x));
    const east = spans.filter(row => row.runs.some(([left]) => left >= x));
    const top = Math.max(west[0]?.y ?? Infinity, east[0]?.y ?? Infinity);
    const bottom = Math.min(west.at(-1)?.y ?? -Infinity, east.at(-1)?.y ?? -Infinity);
    const shared = spans.filter(row => row.y >= top && row.y <= bottom);
    const crosses = row => row.runs.some(([left, right]) => left < x && right > x);
    const crossings = shared.filter(crosses);
    const clear = west.length >= MIN_COLUMN_LINES && east.length >= MIN_COLUMN_LINES &&
      bottom - top >= size * (MIN_COLUMN_LINES - 1) && crossings.length <= shared.length * 0.25 &&
      spans.filter(crosses).length <= spans.length * 0.5;
    if (!clear) band.length = 0;
    else {
      band.push({ x, crossings: crossings.length });
      if (band.length > 5) band.shift();
      if (band.length < 5) continue;
      const score = band.reduce((sum, point) => sum + point.crossings, 0);
      const center = band[2].x;
      if (center < width * RIGHT_START || center > width * LEFT_EDGE) continue;
      if (!best || score < best.score ||
          (score === best.score && Math.abs(center - width / 2) < Math.abs(best.center - width / 2))) {
        best = { center, score };
      }
    }
  }
  if (best) return { center: best.center, minGap: size * 0.65 };

  // Narrow gutters can be masked by glyph advance widths. A recurring start
  // of a substantial right-hand run still locates the break in those rows.
  const starts = rows.flatMap(row => row.items.filter((item, i) => {
    const previous = row.items[i - 1];
    return previous && item.x >= width * 0.47 && item.x <= width * 0.62 &&
      item.w >= width * 0.07 && item.x - previous.x - previous.w >= size * 0.5;
  }));
  const rail = alignedLines(starts, width * 0.015);
  return rail.length >= MIN_COLUMN_LINES ? { rail: median(rail.map(item => item.x)), minGap: size * 0.5 } : null;
}

function normalizedItem(item, previous, next) {
  const symbolFont = SYMBOL_FONT.test(item.font ?? '');
  const adjacent = other => other && Math.abs(other.row - item.row) < item.size * BASELINE_TOLERANCE;
  // Keep legitimate Latin letters and vulgar fractions in ordinary prose.
  const str = item.str.replace(/[þ¼ðÞÀÂÃÄ\x02]/g, (char, index, text) => {
    const before = text.slice(0, index) || (adjacent(previous) &&
      item.x - previous.x - previous.w < item.size * 0.5 ? previous.str : '');
    const after = text.slice(index + 1) || (adjacent(next) &&
      next.x - item.x - item.w < item.size * 0.5 ? next.str : '');
    const leftNumber = /[\d₀-₉⁰¹²³⁴⁵⁶⁷⁸⁹]\s*$/u.test(before);
    const rightNumber = /^\s*[\d₀-₉⁰¹²³⁴⁵⁶⁷⁸⁹]/u.test(after);
    const numericContext = char === '¼' ? rightNumber && !/\d$/.test(before) :
      char === 'ð' ? rightNumber || /^\s+[A-Z]{1,3}\b/.test(after) :
      char === 'þ' || char === 'Þ' ? leftNumber && !/^\p{L}/u.test(after) : (leftNumber || rightNumber) && !/^(?:\p{Ll}|\s+\p{Ll}{2})/u.test(after);
    return (char === '\x02' ? symbolFont && numericContext : symbolFont || numericContext)
      ? LEGACY_OPERATORS[char] : char;
  });
  return str;
}

function alignItems(items) {
  // Decorative squares and drop caps have oversized text boxes. Attach them to
  // their heading or opening word before comparing ordinary text baselines.
  const baseline = item => item.y + item.h * 0.8;
  const sorted = [...items].sort((a, b) => a.y - b.y);
  return sorted.map((item, index) => {
    const piece = item.str.trim();
    const marker = SECTION_MARKER.test(piece);
    const ornament = marker || /^\p{Lu}$/u.test(piece);
    const nearby = [];
    if (ornament || piece.length <= 5) {
      const reach = Math.max(10, item.h * 0.56);
      let start = index;
      while (start > 0 && sorted[start - 1].y >= item.y - reach) start--;
      for (let i = start; i < sorted.length && sorted[i].y <= item.y + reach; i++) {
        const other = sorted[i];
        if (other !== item && other.x <= item.x + item.w + other.h * 2 &&
            other.x + other.w >= item.x - other.h) nearby.push(other);
      }
    }
    if (ornament) {
      const target = nearby.filter(other => {
        const gap = other.x - item.x - item.w;
        if (gap < -other.h * 0.15) return false;
        if (marker) {
          const dash = /^[-–—]$/.test(piece);
          return gap < other.h * 2 && /^\p{Lu}/u.test(other.str.trim()) &&
            (!dash || SYMBOL_FONT.test(item.font ?? '') ||
              ((other.bold || /italic|[-_]bi?\b/i.test(other.font ?? '')) && upperTitle(other.str))) &&
            Math.abs(baseline(item) - baseline(other)) <= other.h * 0.65;
        }
        return item.h >= other.h * 2.3 && gap < other.h * 0.8 && /^\p{Ll}{2}/u.test(other.str) &&
          Math.abs(item.y - other.y) < other.h * 0.7;
      }).sort((a, b) => a.x - b.x || Math.abs(a.y - item.y) - Math.abs(b.y - item.y))[0];
      if (target) return { ...item, row: target.y, size: target.h, ornament: true, dropCap: !marker, index };
    }
    if (marker && !/^[-–—]$/.test(piece)) return null;

    // Scripts belong to the glyph at the adjacent edge, even when their font
    // boxes start on either side of the surrounding text's top coordinate.
    let anchor;
    let best = Infinity;
    for (const other of nearby) {
      if (item.h >= other.h * 0.84 || other.h > item.h * 1.75) continue;
      const gap = Math.min(Math.abs(item.x - other.x - other.w),
        Math.abs(item.x + item.w - other.x));
      const offset = Math.abs(baseline(item) - baseline(other));
      if (gap <= other.h * 0.25 && offset <= other.h * 0.63 && gap + offset < best) {
        anchor = other;
        best = gap + offset;
      }
    }
    return { ...item, row: anchor?.y ?? item.y, size: anchor?.h ?? item.h, script: Boolean(anchor), index };
  }).filter(Boolean);
}

const CONTACT = /(?:\be[\s-]?mail\s*:|@[\w.-]+\.[a-z]{2,}|\b(?:tel(?:ephone)?|fax|postal code|zip(?: code)?)\s*:)/i;
const CORRESPONDENCE = /^(?:[\d*†‡]+\s*)?(?:correspondence|corresponding author|e[\s-]?mail)\s*[:：]/i;
const ADDRESS_LINE = /^(?:[\p{Lu}][\p{L}.'’-]*[ ,]+\s*){1,5}[\p{Lu}\d][\p{L}\d ,.'’–-]*[.]$|^\d{3,}(?:[–-]\d+)?[\s,]/u;
const INSTITUTION = /^(?:[\d*†‡]+\s*)?(?:department\b|research cent(?:er|re)\b|graduate school\b|(?:[\p{L}-]+\s+){0,5}(?:university|institute|laboratory)\b)/iu;

export function excludeAffiliations(items, height, pageIndex, rules = [], width) {
  const mid = (width ?? items.reduce((right, item) => Math.max(right, item.x + item.w), 0)) / 2;
  const sizes = new Map();
  for (const { h, str } of items) {
    const size = Math.round(h * 2) / 2;
    sizes.set(size, (sizes.get(size) ?? 0) + str.trim().length);
  }
  const bodySize = [...sizes].sort((a, b) => b[1] - a[1])[0]?.[0];
  const notes = new Set();
  if (pageIndex === 0) {
    const frontLimit = items.reduce((limit, { str, y }) => /^(?:abstract|introduction)\b/i.test(str.trim())
      ? Math.min(limit, y) : limit, height * 0.42);
    const affiliations = items.filter(({ str, h, x, y }) => {
      const text = str.trim();
      const numbered = /^\d{1,2}\s*\p{Lu}/u.test(text) || items.some(other =>
        other.x < x && x - other.x <= h && Math.abs(y - other.y) < h * 0.35 && /^\d{1,2}$/.test(other.str.trim()));
      return y < frontLimit && (h < bodySize * 0.98 || numbered) && !REFERENCE_NUMBER.test(text) &&
        (INSTITUTION.test(text) || (/^(?:\d{1,2}(?:\s*|[.)]\s+))?\p{Lu}/u.test(text) && AFFILIATION.test(text) &&
          !/[!?]$/.test(text) && /[,;]|\b(?:center|centre|department|faculty)\b/i.test(text)));
    });
    const contacts = items.filter(item => CORRESPONDENCE.test(item.str.trim()));
    for (const note of [...affiliations, ...contacts]) {
      notes.add(note);
      for (const item of items) {
        const { h } = note;
        const gap = item.y - note.y;
        if (Math.abs(gap) < h * 0.35 && item.x >= note.x - h &&
            item.x <= note.x + note.w + h && (!item.bold || item.bold === note.bold)) notes.add(item);
        if (gap > h * 0.6 && gap < h * 1.65 && Math.abs(item.x - note.x) <= h &&
            Math.abs(item.h - h) < h * 0.15 && item.font === note.font &&
            (ADDRESS_LINE.test(item.str.trim()) || CONTACT.test(item.str) ||
              (/[;,]\s*$/.test(note.str) && note.y <= height * 0.42 && !SENTENCE_END.test(item.str.trim())))) notes.add(item);
      }
    }
  }
  for (const item of items) {
    const { str, x, y, h } = item;
    const bottom = y >= height * 0.76;
    const top = y <= height * 0.16;
    if ((!bottom && !top) || (!CONTACT.test(str) && !INSTITUTION.test(str.trim()))) continue;
    let rule;
    for (const candidate of rules) {
      const [left, at, right] = candidate;
      const distance = bottom ? y - at : at - y - h;
      if (x >= left - h && x < right && distance >= 0 && distance <= h * 14 &&
          (!rule || (bottom ? at > rule[1] : at < rule[1]))) rule = candidate;
    }
    const protectAuthors = top && pageIndex === 0;
    if (protectAuthors && authorNames(str)) continue;
    if (!rule && (!bottom || (!CONTACT.test(str) && pageIndex !== 0) || h >= bodySize * 0.94)) continue;
    if (!rule && (REFERENCE_NUMBER.test(str.trim()) || REFERENCE_AUTHOR_YEAR.test(str.trim()))) continue;

    // Work on items before a same-baseline row can join a note to a body column.
    const peers = items.filter(other => other.font === item.font && other.bold === item.bold &&
      Math.abs(other.h - h) <= h * 0.12 && Math.abs(other.y - y) <= h * 8 &&
      (bottom ? other.y >= (rule?.[1] ?? height * 0.76) : other.y + other.h <= rule[1]) &&
      (rule ? other.x >= rule[0] - h && other.x < rule[2] : (other.x < mid) === (x < mid)) &&
      (!protectAuthors || !authorNames(other.str)));
    const aligned = peers.filter(other => Math.abs(other.x - x) <= h * 2);
    for (const other of peers) {
      if (aligned.some(anchor => Math.abs(anchor.y - other.y) <= h * 0.4 &&
          other.x >= anchor.x - h && other.x - anchor.x - anchor.w <= h * (rule ? 24 : 2))) notes.add(other);
    }
  }
  return notes.size ? items.filter(item => !notes.has(item)) : items;
}

export function paperLines(page, pageIndex) {
  const figures = page.figures ?? [];
  const textItems = excludeAffiliations(page.items, page.height, pageIndex, page.rules, page.width);
  const items = alignItems(textItems.filter(item => item.str.trim() && !figureContains(item, figures)))
    .sort((a, b) => a.row - b.row || a.x - b.x);
  const maxSize = items.reduce((size, item) => Math.max(size, item.size), 0);
  const rows = [];
  for (const item of items) {
    let row;
    for (let i = rows.length - 1; i >= 0; i--) {
      const candidate = rows[i];
      const distance = item.row - candidate.y;
      if (distance >= maxSize * BASELINE_TOLERANCE) break;
      if (distance < Math.min(candidate.h, item.size) * BASELINE_TOLERANCE) {
        row = candidate;
        break;
      }
    }
    if (row) {
      row.items.push(item);
    } else {
      rows.push({ y: item.row, h: item.size, items: [item] });
    }
  }

  const lines = [];
  for (const row of rows) row.items.sort((a, b) => a.x - b.x || a.index - b.index);
  const gutter = findGutter(rows, page.width);
  for (const row of rows) {
    let line;
    for (const [index, item] of row.items.entries()) {
      const gap = line ? item.x - line.end : 0;
      const acrossGutter = line && gutter && gap >= gutter.minGap && (gutter.rail
        ? line.x < gutter.rail - page.width * 0.03 && item.x >= gutter.rail - page.width * 0.012
        : line.end <= gutter.center && item.x >= gutter.center);
      if (!line || acrossGutter || gap > Math.max(line.h, item.size) * ITEM_GAP) {
        line = {
          text: '', x: item.x, end: item.x, y: item.row, h: item.size,
          bold: true, fonts: new Map(), characters: 0, mathCharacters: 0,
          page: pageIndex, width: page.width, height: page.height,
        };
        lines.push(line);
      }
      const str = normalizedItem(item, row.items[index - 1], row.items[index + 1]);
      const piece = str.trim();
      const marker = item.ornament || item.script || /^[\d⁰¹²³⁴⁵⁶⁷⁸⁹*†‡,]+$/u.test(piece);
      if (line.text && !line.endsWithDropCap &&
          (gap > line.h * SPACE_GAP || line.endsWithSpace || /^\s/.test(item.str))) {
        line.text += ' ';
      }
      if (!line.text) line.marked = Boolean((item.ornament && !item.dropCap) ||
        (HEADING_PREFIX.test(piece) && SYMBOL_FONT.test(item.font ?? '')));
      if (!line.text || SECTION_MARKER.test(line.text)) line.labelBold = item.bold;
      line.text += piece;
      if (!item.ornament) {
        const characters = Array.from(piece.replace(/\s/gu, '')).length;
        line.characters += characters;
        if (MATH_FONT.test(item.fontName ?? item.font ?? '')) line.mathCharacters += characters;
      }
      line.end = Math.max(line.end, item.x + item.w);
      line.endsWithSpace = /\s$/.test(item.str);
      line.endsWithDropCap = item.dropCap;
      if (!marker) {
        line.h = Math.max(line.h, item.size);
        line.bold &&= item.bold;
        if (item.font) line.fonts.set(item.font, (line.fonts.get(item.font) ?? 0) + piece.length);
      }
    }
  }
  for (const line of lines) {
    line.hasPrivateMath = /\p{Co}/u.test(line.text);
    const decoration = line.text.match(ORNAMENT)?.[0] ||
      (line.marked && line.text.match(/^[-–—]\s*/)?.[0]);
    if (decoration) {
      line.marked = true;
      line.text = line.text.slice(decoration.length);
    }
    line.text = line.text.replace(/[\uE000-\uF8FF\x01\x02]/gu, '').trim();
    if (gutter?.center) {
      line.column = line.end <= gutter.center ? 'left' : line.x >= gutter.center ? 'right' : 'span';
    }
    line.font = [...line.fonts].sort((a, b) => b[1] - a[1])[0]?.[0];
    delete line.fonts;
  }
  const bodySize = median(lines.filter(line => line.text.length > 25).map(line => line.h));
  return lines.filter(line => line.text && !PUBLICATION_DATE.test(line.text) && !PAGE_METADATA.some(rule => rule.test(line.text)) &&
    !(pageIndex === 0 && line.y <= page.height * 0.42 && /^[*†‡]+$/.test(line.text)) &&
    !(line.h < bodySize * 0.8 && /^\d+(?:[,\u2212–-]\d+)+$/.test(line.text)))
    .sort((a, b) => a.y - b.y || a.x - b.x);
}

function removeMargins(pages) {
  const positions = new Map();
  const pageNumbers = new Set();
  for (const line of pages.flat()) {
    const fraction = line.y / line.height;
    const edge = fraction <= MARGIN_BAND ? 'top' : fraction >= 1 - MARGIN_BAND ? 'bottom' : '';
    if (/^\d+$/.test(line.text) ||
        (edge && /^(?:page\s+)?(?:\d+(?:\s*[/–-]\s*\d+)?|[ivxlcdm]+)$/i.test(line.text))) {
      pageNumbers.add(line);
    }
    if (!edge) continue;
    const key = edge + line.text.toLowerCase().replace(/\d+/g, '#').replace(/\s+/g, ' ');
    if (!positions.has(key)) positions.set(key, []);
    positions.get(key).push(line);
  }

  const minimum = Math.max(2, Math.ceil(pages.length * REPEATED_PAGE_FRACTION));
  for (const occurrences of positions.values()) {
    if (occurrences.length < minimum) continue;
    for (const line of occurrences) {
      const nearby = occurrences.filter(other =>
        Math.abs(line.y / line.height - other.y / other.height) <= MARGIN_POSITION_TOLERANCE);
      if (new Set(nearby.map(other => other.page)).size >= minimum) pageNumbers.add(line);
    }
  }
  return pages.map(lines => lines.filter(line => !pageNumbers.has(line)));
}

function alignedLines(lines, tolerance) {
  const sorted = [...lines].sort((a, b) => a.x - b.x);
  let largest = [];
  let end = 0;
  for (let start = 0; start < sorted.length; start++) {
    while (end < sorted.length && sorted[end].x - sorted[start].x <= tolerance) end++;
    if (end - start > largest.length) largest = sorted.slice(start, end);
  }
  return largest;
}

function abstractContinues(line, previous, first, text) {
  const gap = line.y - previous.y;
  const standalone = !first.text.replace(ABSTRACT, '').trim();
  const firstContent = standalone && previous === first;
  const aligned = (firstContent && !first.localAbstract) ||
    (line.x >= previous.x - previous.h * 2.5 && line.x <= previous.x + previous.h * 3);
  const sameColumn = !first.localAbstract || line.column === 'left';
  return line.page === first.page && sameColumn && gap > 0 &&
    gap <= Math.max(line.h, previous.h) * 2.5 && aligned &&
    (firstContent || Math.abs(line.h - previous.h) < Math.max(line.h, previous.h) * 0.25) &&
    !KEYWORDS.test(line.text) && !captionLabel(line.text) &&
    !heading(line, Infinity, false, previous) &&
    (firstContent || !SENTENCE_END.test(text) || gap <= previous.h * 1.55);
}

export function readingGroups(lines) {
  if (!lines.length) return [];
  const { width } = lines[0];
  const tolerance = width * COLUMN_ALIGNMENT;
  const detectedGutter = lines.some(line => line.column);
  const isWide = line => line.end - line.x > width * SPANNING_WIDTH || line.column === 'span';
  const firstAbstract = lines[0].page === 0 ? lines.find(line => ABSTRACT.test(line.text)) : undefined;
  const isLocalAbstract = firstAbstract?.column === 'left' && lines.some(line =>
    line.column === 'right' && Math.abs(line.y - firstAbstract.y) <= firstAbstract.h * 4 &&
    line.text.length >= 30 && !captionLabel(line.text));
  if (firstAbstract) firstAbstract.localAbstract = isLocalAbstract;
  let frontSpanY = !isLocalAbstract && firstAbstract ? firstAbstract.y : -Infinity;
  if (firstAbstract && !isLocalAbstract) {
    let previous = firstAbstract;
    for (const line of lines) {
      if (line.y <= previous.y || line.x > previous.x + previous.h * 3) continue;
      if (!abstractContinues(line, previous, firstAbstract, previous.text)) break;
      previous = line;
      frontSpanY = line.y;
    }
  }

  const candidates = lines.filter(line => line.y > frontSpanY && !isWide(line) && !captionLabel(line.text));
  const left = alignedLines(candidates.filter(line => detectedGutter ? line.column === 'left' :
    line.x <= width * RIGHT_START && line.end < width * LEFT_EDGE), tolerance);
  const right = alignedLines(candidates.filter(line => detectedGutter ? line.column === 'right' :
    line.x > width * RIGHT_START), tolerance);
  if (!left.length || !right.length ||
      (!detectedGutter && (left.length < MIN_COLUMN_LINES || right.length < MIN_COLUMN_LINES))) return [lines];

  const leftStart = median(left.map(line => line.x));
  const rightStart = median(right.map(line => line.x));
  const crossedGutter = candidates.filter(line => Math.abs(line.x - leftStart) <= tolerance &&
    line.end >= width * LEFT_EDGE);
  const bodyLines = lines.filter(line => line.y > frontSpanY && !captionLabel(line.text));
  const fullWidthProse = bodyLines.filter(line => isWide(line) && line.x < rightStart &&
    line.end > rightStart && !heading(line, Infinity));
  if (!detectedGutter && (leftStart + tolerance >= rightStart ||
      crossedGutter.length >= MIN_COLUMN_LINES || fullWidthProse.length > bodyLines.length * 0.5)) return [lines];

  const firstColumnY = Math.min(isLocalAbstract ? firstAbstract.y : Infinity,
    ...left.concat(right).filter(line => line.text.length > 20).map(line => line.y));
  const bodyY = Number.isFinite(firstColumnY) ? firstColumnY : Math.min(left[0].y, right[0].y);
  const columnY = Math.min(bodyY, ...lines.filter(line => line.y > frontSpanY &&
    line.y >= bodyY - line.h * 3 && !isWide(line) && heading(line, Infinity)).map(line => line.y));
  const top = [];
  const groups = [top];
  let leftColumn = [];
  let rightColumn = [];
  let spanning;
  let wideCaption;
  for (const line of lines) {
    if (wideCaption && captionContinues(line, wideCaption.lines.at(-1), wideCaption.first)) {
      wideCaption.lines.push(line);
      continue;
    }
    wideCaption = undefined;
    if (line.y < columnY || line.y <= frontSpanY) {
      top.push(line);
      if (isWide(line) && captionLabel(line.text)) wideCaption = { lines: top, first: line };
    } else if (isWide(line)) {
      if (!spanning) {
        spanning = [];
        groups.push(leftColumn, rightColumn, spanning);
        leftColumn = [];
        rightColumn = [];
      }
      spanning.push(line);
      if (captionLabel(line.text)) wideCaption = { lines: spanning, first: line };
    } else {
      spanning = undefined;
      const west = detectedGutter ? line.column === 'left' : line.x < rightStart - tolerance;
      (west ? leftColumn : rightColumn).push(line);
    }
  }
  return groups.concat([leftColumn, rightColumn]).filter(group => group.length);
}

function equation(line) {
  // A numbered display equation ends in "(N)"; prose ending in a compound number ("Pinnatoxin A (1)") has words.
  if (line.text.length <= MAX_HEADING_LENGTH && /\(\d+\)$/.test(line.text) &&
    (line.text.match(/\b\p{Ll}{3,}\b/gu) || []).length < 4) return true;
  if (/^\s*\([A-Za-z]\w{0,6}\s*=\s*[\d−].*=/.test(line.text)) return true;
  if (!MATH_SYMBOL.test(line.text)) return false;
  const tokens = line.text.match(/[\p{L}\p{N}]+|[\p{Sm}]/gu) ?? [];
  return tokens.filter(token => MATH_SYMBOL.test(token) || /^[a-z]$/i.test(token)).length >
    tokens.length * MATH_FRACTION;
}

// A heading title reads like words: starts with a letter, is short, and is not a row of table numbers.
function headingTitleOk(title) {
  const t = title.trim();
  if (!/^\p{L}/u.test(t) || /[·×=]/.test(t)) return false;
  if (t.split(/\s+/).length > MAX_HEADING_WORDS) return false;
  const digits = (t.match(/\d/g) || []).length;
  const letters = (t.match(/\p{L}/gu) || []).length;
  // Fragments of equations, tables or sequences ("P E", "En-De En-Fr", "Agg Ctg Gg") have no real word in them.
  const longest = Math.max(0, ...t.split(/[\s\-–/]+/).map(w => (w.match(/\p{L}/gu) || []).length));
  if (longest < 4) return false;
  return letters >= 2 && digits / (digits + letters) < 0.2;
}

function upperTitle(text) {
  return /\p{Lu}/u.test(text) && !/\p{Ll}/u.test(text);
}

function displayTitle(title) {
  if (!upperTitle(title)) return title;
  return title.toLowerCase().replace(/\p{L}+/gu, (word, index) =>
    index && /^(?:and|or|of|the|a|an|in|on|to|for|with|by)$/.test(word)
      ? word : word[0].toUpperCase() + word.slice(1));
}

function heading(line, bodySize, romanChapter = false, previous) {
  const text = line.text.replace(HEADING_PREFIX, '');
  const prefixed = text !== line.text;
  const marked = line.marked || (prefixed && upperTitle(text));
  if (text.length > MAX_HEADING_LENGTH || /[.!?,;–-]$/.test(text) || captionLabel(text) ||
      /[\p{L}]{3}[.!?]\s+\p{L}/u.test(text) ||
      equation(line) || /^\[\d+\]/.test(text) ||
      NUMERIC_ROW.test(text)) return null;

  const chapter = text.match(/^(\d{1,2}(?:\.\d{1,2}){0,2}\.?)\s+(\p{L}.*)$/u);
  if (chapter) {
    const [, number, title] = chapter;
    const inParagraph = previous && !SENTENCE_END.test(previous.text) && !captionLabel(previous.text) &&
      !ABSTRACT.test(previous.text) && !KEYWORDS.test(previous.text) && !equation(previous) &&
      (line.group !== previous.group ||
        (line.y >= previous.y && line.y - previous.y <= (line.leading || previous.h * DEFAULT_LEADING) * PARAGRAPH_GAP));
    if (/^\p{Ll}/u.test(title) || HEADING_TAIL.test(title) || inParagraph ||
        !headingTitleOk(title)) return null;
    return { number, title: displayTitle(title), level: number.replace(/\.$/, '').split('.').length };
  }
  if (BODY_HEADING.test(text)) return { number: '', title: displayTitle(text), level: 1 };
  if (/^\p{Ll}/u.test(text)) return null;
  if (!headingTitleOk(text.replace(/^(?:[IVX]+|[A-H])\.\s+/, ''))) return null;
  const roman = text.match(/^([IVX]+\.)\s+([A-Z].*)$/);
  if (roman) return { number: roman[1], title: displayTitle(roman[2]), level: 1 };
  const letter = romanChapter && text.match(/^([A-H]\.)\s+([A-Z].*)$/);
  if (letter) return { number: letter[1], title: displayTitle(letter[2]), level: 2 };
  const appendix = text.match(/^(Appendix)\s+([A-Z])\b(?:\s*[:.—–-]\s*|\s+|$)(.*)$/i);
  if (appendix) return { number: appendix[2], title: displayTitle(appendix[3] || appendix[1]), level: 1 };
  const appendixPart = text.match(/^([A-Z](?:\.\d+){1,2}\.?)\s+(\S.*)$/);
  if (appendixPart) {
    const [, number, title] = appendixPart;
    return { number, title: displayTitle(title), level: number.replace(/\.$/, '').split('.').length };
  }
  const columnWidth = line.columnWidth || line.width;
  const shortHeading = line.end - line.x <= Math.max(columnWidth * 0.85, line.h * 8);
  if (marked && (line.bold || line.h >= bodySize * HEADING_SIZE ||
      /italic|[-_]bi?\b|[-_]it?\b/i.test(line.font ?? '') || upperTitle(text))) {
    return { number: '', title: displayTitle(text), level: 1 };
  }
  if (HEADING_TAIL.test(text)) return null;
  if (!prefixed && shortHeading && line.isolated !== false &&
      (line.h >= bodySize * HEADING_SIZE || line.bold ||
        (upperTitle(text) && (/\s/.test(text) || text.length >= 5)))) {
    return { number: '', title: displayTitle(text), level: 1 };
  }
  return null;
}

function authorNames(text) {
  const names = text.replace(EMAIL, '')
    .replace(/[\d⁰¹²³⁴⁵⁶⁷⁸⁹*†‡]+/gu, '')
    .replace(/[({]\s*[)}]/g, '')
    .replace(/\s+,/g, ',')
    .replace(/,(?:\s*,)+/g, ',')
    .replace(/^[\s,;]+|[\s,;]+$/g, '')
    .replace(/\s+/g, ' ');
  if (AFFILIATION.test(names)) return '';
  const nameParts = names.match(/(?:\p{Lu}[\p{L}'’.-]*|(?:de|del|da|di|van|von|der|den|la|le|and)\b)/gu) ?? [];
  const residue = names.replace(/(?:\p{Lu}[\p{L}'’.-]*|(?:de|del|da|di|van|von|der|den|la|le|and)\b)/gu, '');
  return nameParts.filter(part => /^\p{Lu}/u.test(part)).length >= 2 &&
    /^[\s,;&]*$/.test(residue) ? names : '';
}

function frontMatter(lines, join) {
  const abstractAt = lines.findIndex(line => line.page === 0 && ABSTRACT.test(line.text));
  // Ignore heading typography here, so a short bold title remains a candidate.
  const titleCandidates = lines.filter((line, i) => line.page === 0 && line.y < line.height / 2 &&
    (abstractAt < 0 || i < abstractAt) && !heading({ ...line, bold: false, isolated: false }, Infinity) &&
    !captionLabel(line.text) && !KEYWORDS.test(line.text) && !equation(line));
  const largest = titleCandidates.reduce((size, line) => Math.max(size, line.h), 0);
  const first = titleCandidates.find(line => line.h === largest);
  if (!first) return { title: '', authors: '', start: 0 };
  const titleAt = lines.indexOf(first);
  if (abstractAt < 0 && lines.slice(0, titleAt).some(line => heading({ ...line, isolated: false }, Infinity))) {
    return { title: '', authors: '', start: 0 };
  }

  let end = titleAt + 1;
  while (end < lines.length) {
    const previous = lines[end - 1];
    const next = lines[end];
    if (next.page !== 0 || next.y >= next.height / 2 || next.h !== largest ||
        next.y <= previous.y || next.y - previous.y > largest * TITLE_LINE_GAP ||
        !titleCandidates.includes(next)) break;
    end++;
  }
  const title = lines.slice(titleAt, end).map(line => line.text).reduce(join);
  const nameLines = [];
  const limit = abstractAt >= end ? abstractAt : lines.length;
  while (end < limit && lines[end].page === 0) {
    const line = lines[end];
    const { text } = line;
    if (abstractAt < 0 && (line.marked || heading({ ...line, bold: false }, Infinity) ||
        KEYWORDS.test(text) || captionLabel(text) || equation(line))) break;
    if (captionLabel(text)) break;
    const names = authorNames(text);
    if (names) nameLines.push(names);
    else if (!CONTACT.test(text) && !AFFILIATION.test(text) && !CORRESPONDENCE.test(text)) break;
    end++;
  }
  return { title, authors: nameLines.join(', ').slice(0, MAX_AUTHORS_LENGTH).trimEnd(), start: end };
}

function implicitAbstract(body, bodySize) {
  const first = body[0];
  if (!first || first.page !== 0 || heading(first, Infinity) ||
      ABSTRACT.test(first.text) || captionLabel(first.text) || equation(first)) return [];
  const lines = [first];
  for (const line of body.slice(1)) {
    const previous = lines.at(-1);
    if (line.group !== first.group || line.font !== first.font || line.bold !== first.bold ||
        Math.abs(line.h - first.h) > first.h * 0.1 || !abstractContinues(line, previous, first, previous.text) ||
        (SENTENCE_END.test(previous.text) && previous.end - previous.x < (first.end - first.x) * SHORT_LINE)) break;
    lines.push(line);
  }
  if (lines.reduce((count, line) => count + (line.text.match(ENGLISH_WORD) ?? []).length, 0) < 40 ||
      !SENTENCE_END.test(lines.at(-1).text)) return [];
  const prose = body.slice(lines.length).find(line => line.text.length >= 45 &&
    !heading(line, Infinity) && !captionLabel(line.text) && !equation(line));
  if (!prose || (!first.bold && first.h < bodySize * 1.08 &&
      (!first.font || first.font === prose.font))) return [];
  return lines;
}

function joinMarkedHeadings(lines, join) {
  const merged = [];
  for (const line of lines) {
    const previous = merged.at(-1);
    const gap = previous && line.y - (previous.lastY ?? previous.y);
    const text = previous && join(previous.text, line.text);
    if (previous?.marked && !BODY_HEADING.test(previous.text) &&
        !line.marked && previous.group === line.group &&
        gap > 0 && gap <= line.h * 1.65 && line.font === previous.font && line.bold === previous.bold &&
        Math.abs(line.h - previous.h) <= line.h * 0.1 &&
        line.x >= previous.x - line.h * 0.5 && line.x <= previous.x + line.h * 3 &&
        text.length <= MAX_HEADING_LENGTH && headingTitleOk(text) &&
        !/[.!?]$/.test(line.text) && !captionLabel(line.text)) {
      previous.text = text;
      previous.end = Math.max(previous.end, line.end);
      previous.lastY = line.y;
    } else merged.push(line);
  }
  return merged;
}

function bodyGeometry(lines, bodySize) {
  const groups = new Map();
  for (const line of lines) {
    if (!groups.has(line.group)) groups.set(line.group, []);
    groups.get(line.group).push(line);
  }
  for (const group of groups.values()) {
    const prose = group.filter(line => !heading(line, bodySize) && !ABSTRACT.test(line.text) &&
      !KEYWORDS.test(line.text) && !captionLabel(line.text) && !equation(line));
    const sample = prose.length ? prose : group;
    const margin = Math.min(...sample.map(line => line.x));
    const width = Math.max(...sample.map(line => line.end)) - margin;
    const gaps = [];
    for (let i = 1; i < sample.length; i++) {
      const gap = sample[i].y - sample[i - 1].y;
      const size = Math.max(sample[i].h, sample[i - 1].h);
      if (gap >= size * BASELINE_TOLERANCE && gap <= size * DEFAULT_LEADING * PARAGRAPH_GAP) {
        gaps.push(gap);
      }
    }
    const leading = gaps.length ? median(gaps) : bodySize * DEFAULT_LEADING;
    for (let i = 0; i < group.length; i++) {
      const line = group[i];
      const neighbours = [group[i - 1], group[i + 1]];
      const isolated = !neighbours.some(other => other && Math.abs(other.y - line.y) > 0 &&
        Math.abs(other.y - line.y) <= leading * 1.2 && other.bold === line.bold &&
        other.font === line.font && /[\p{Ll}]/u.test(other.text) === /[\p{Ll}]/u.test(line.text));
      Object.assign(line, { margin, columnWidth: width, leading, isolated });
    }
  }
}

function sentenceContinues(text, next) {
  return !SENTENCE_END.test(text) && CONTINUATION.test(next);
}

function compatibleSize(line, previous) {
  return Math.abs(line.h - previous.h) <= Math.min(line.h, previous.h) * 0.08;
}

function boundaryContinues(line, previous, text) {
  return line.page <= previous.page + 1 && compatibleSize(line, previous) &&
    !NUMERIC_ROW.test(text) && !SENTENCE_END.test(text) &&
    (CONTINUATION.test(line.text) || BOUNDARY_CONTINUATION.test(line.text));
}

function startsParagraph(line, previous, currentGaps) {
  if (line.group !== previous.group && boundaryContinues(line, previous, previous.text)) return false;
  if (line.group === previous.group && line.y > previous.y && !NUMERIC_ROW.test(previous.text) &&
      (sentenceContinues(previous.text, line.text) ||
        (compatibleSize(line, previous) && !SENTENCE_END.test(previous.text) && BOUNDARY_CONTINUATION.test(line.text)))) return false;
  if (line.group !== previous.group || line.y <= previous.y) return true;
  if (Math.abs(line.h - previous.h) >= Math.min(line.h, previous.h) * (HEADING_SIZE - 1) ||
      (line.font && previous.font && line.font !== previous.font)) return true;
  if (line.x - line.margin >= line.h * FIRST_LINE_INDENT &&
      line.x - line.margin > previous.x - previous.margin + line.h * BASELINE_TOLERANCE) return true;
  const shortSentence = SENTENCE_END.test(previous.text) &&
    previous.end - previous.x < previous.columnWidth * SHORT_LINE;
  if (shortSentence) return true;
  const leading = currentGaps.length ? median(currentGaps) : line.leading;
  return line.y - previous.y > leading * PARAGRAPH_GAP;
}

export function captionContinues(line, previous, first, leading = first.h * DEFAULT_LEADING) {
  const gap = line.y - previous.y;
  return gap > 0 && gap <= leading * PARAGRAPH_GAP &&
    Math.abs(line.h - first.h) < first.h * (HEADING_SIZE - 1) &&
    !captionLabel(line.text) && !ABSTRACT.test(line.text) && !KEYWORDS.test(line.text) &&
    !line.marked && !BODY_HEADING.test(line.text.replace(HEADING_PREFIX, '')) &&
    (Math.abs(line.x - first.x) <= first.h * 1.5 || Math.abs(line.x - previous.x) <= first.h) &&
    (!previous.font || !line.font || previous.font === line.font || previous === first);
}

function blockGeometry(line) {
  return { page: line.page, col: line.column ?? 1, fs: line.h, bold: Boolean(line.bold) };
}

function figureBlock({ id, page, bbox, label }) {
  return { type: 'figure', figure: { id, page, bbox, label } };
}

function figureDistance(figure, line) {
  const [x, y, width, height] = figure.bbox;
  const pageOffset = line.page - figure.page;
  if (pageOffset) {
    const edge = pageOffset < 0 ? line.height - line.y : line.y;
    return Math.abs(pageOffset) * 2 * line.height + edge;
  }
  const horizontal = Math.max(x - line.end, line.x - x - width, 0);
  const vertical = Math.max(y - line.y - line.h, line.y - y - height, 0);
  return horizontal * 2 + vertical;
}

export function parsePaper(pages) {
  const result = {
    title: '', authors: '', abstract: '', keywords: [], outline: [], sections: [],
    references: [], stats: { pages: pages.length, words: 0 },
  };
  const pageLines = removeMargins(pages.map(paperLines));
  const groups = pageLines.flatMap(readingGroups);
  const lines = groups.flatMap((group, index) => group.map(line => ({ ...line, group: index })));
  const { join, repair } = documentWords(lines);
  const { title, authors, start } = frontMatter(lines, join);
  result.title = repair(title);
  result.authors = authors;
  const body = joinMarkedHeadings(lines.slice(start), join);
  const sizes = body.filter(line => !heading(line, Infinity) && !ABSTRACT.test(line.text) &&
    !KEYWORDS.test(line.text) && !captionLabel(line.text) && !equation(line)).map(line => line.h);
  const bodySize = sizes.length ? median(sizes) : Infinity;
  bodyGeometry(body, bodySize);

  let mode = 'body';
  let section;
  let sectionNumber = 0;
  let romanChapter = false;
  let block;
  let previous;
  let paragraphGaps = [];
  let keywordText = '';
  let referenceStart;
  let captionStart;
  const implicit = authors && !body.some(line => line.page === 0 && ABSTRACT.test(line.text))
    ? implicitAbstract(body, bodySize) : [];
  let abstractStart = implicit[0];
  let abstractEnd = implicit.at(-1);
  if (implicit.length) result.abstract = implicit.map(line => line.text).reduce(join);
  let prose;
  let previousProse;
  let previousMath;
  let equationBlock;
  const usedFigures = new Set();
  const anchors = [];

  const headingSources = new Map();
  function addSection(info, id, line) {
    const entry = { id, ...info };
    result.outline.push(entry);
    section = { ...entry, blocks: [] };
    result.sections.push(section);
    if (line) headingSources.set(section, { ...blockGeometry(line), text: line.text });
  }

  function flushKeywords() {
    result.keywords.push(...keywordText.replace(/\.$/, '').split(/[,;·—]/)
      .map(keyword => keyword.trim()).filter(Boolean));
    keywordText = '';
  }

  for (const line of body.slice(implicit.length)) {
    const { text } = line;
    const abstractLabel = text.match(ABSTRACT);
    const keywordLabel = text.match(KEYWORDS);
    const label = isCaptionStart(line, line.group === previous?.group ? previous : null) ? captionLabel(text) : null;
    const captionContinuation = block?.type === 'caption' && line.group === previous.group &&
      captionContinues(line, previous, captionStart);
    const math = !label && equation(line);
    const info = !abstractLabel && !keywordLabel && !captionContinuation && heading(line, bodySize, romanChapter, previous);
    const appendix = info && (/^Appendix\b/i.test(text) || /^Appendix\b/i.test(info.title));
    const referenceHeading = info && REFERENCES.test(info.title);

    if (mode === 'references' && !appendix && !label && !captionContinuation) {
      if (referenceHeading) continue;
      block = undefined;
      if (!referenceStart || REFERENCE_NUMBER.test(text) ||
          (REFERENCE_AUTHOR_YEAR.test(text) && line.x <= referenceStart.x + line.h * BASELINE_TOLERANCE)) {
        result.references.push(text);
        referenceStart = line;
      } else {
        const index = result.references.length - 1;
        result.references[index] = join(result.references[index], text);
      }
      continue;
    }

    if (mode === 'keywords') {
      if (!keywordLabel && !abstractLabel && !info && !label && !math && previous &&
          line.group === previous.group && !startsParagraph(line, previous, paragraphGaps)) {
        keywordText = join(keywordText, text);
        previous = line;
        continue;
      }
      flushKeywords();
      mode = 'body';
      previous = undefined;
    }

    if (abstractLabel) {
      mode = 'abstract';
      abstractStart = abstractEnd = line;
      result.abstract = text.slice(abstractLabel[0].length);
      previous = line;
      block = undefined;
      continue;
    }
    if (keywordLabel) {
      mode = 'keywords';
      keywordText = text.slice(keywordLabel[0].length);
      paragraphGaps = [];
      previous = line;
      block = undefined;
      continue;
    }
    if (referenceHeading) {
      mode = 'references';
      block = prose = previousProse = undefined;
      continue;
    }
    if (info) {
      mode = 'body';
      if (info.level === 1) romanChapter = /^[IVX]+\.$/.test(info.number);
      addSection(info, 's' + ++sectionNumber, line);
      block = prose = previousProse = previousMath = equationBlock = undefined;
      previous = undefined;
      continue;
    }
    if (mode === 'abstract') {
      if (!label && abstractContinues(line, previous, abstractStart, result.abstract)) {
        result.abstract = join(result.abstract, text);
        previous = abstractEnd = line;
        continue;
      }
      mode = 'body';
      previous = undefined;
    }

    if (!section) addSection({ title: 'Preamble', level: 1, number: '' }, 's0');
    const continuesProse = prose && !label && !math && (block === prose
      ? !startsParagraph(line, previousProse, paragraphGaps)
      : boundaryContinues(line, previousProse, prose.text));
    const mathGap = previousMath && line.y - previousMath.y;
    const adjoiningMath = previousMath && mathGap >= 0 && mathGap <= previousMath.h * 0.65 &&
      Math.abs(line.x - previousMath.end) <= previousMath.h * 0.7;
    const continuesMath = math && previousMath?.group === line.group &&
      (adjoiningMath || (block === equationBlock && mathGap > 0 && mathGap <= line.leading * PARAGRAPH_GAP));
    if (continuesMath) {
      const separator = adjoiningMath && Math.abs(line.x - previousMath.end) <= previousMath.h * SPACE_GAP ? '' : ' ';
      equationBlock.text += separator + text;
    } else if (captionContinuation) {
      block.text = join(block.text, text);
    } else if (continuesProse) {
      block = prose;
      block.text = join(block.text, text);
      if (line.group === previousProse.group) paragraphGaps.push(line.y - previousProse.y);
      else paragraphGaps = [];
    } else {
      if (label) {
        block = { type: 'caption', text, label, ...blockGeometry(line) };
        captionStart = line;
        const matches = (pages[line.page].figures ?? []).filter(figure =>
          figure.label?.toLowerCase() === label.toLowerCase() && !usedFigures.has(figure.id));
        const figure = matches.sort((a, b) => figureDistance(a, line) - figureDistance(b, line))[0];
        if (figure) {
          section.blocks.push(figureBlock(figure));
          block.figureId = figure.id;
          usedFigures.add(figure.id);
        }
      } else {
        block = { type: math ? 'equation' : 'p', text, ...blockGeometry(line) };
      }
      section.blocks.push(block);
      paragraphGaps = [];
    }
    if (math) {
      if (!continuesMath) equationBlock = block;
      previousMath = { ...line, end: continuesMath ? Math.max(line.end, previousMath.end) : line.end };
    }
    if (block.type === 'p' && !continuesMath) {
      prose = block;
      previousProse = line;
    }
    if (block.endPage !== undefined || block.page !== line.page) block.endPage = line.page;
    if (block.endCol !== undefined || block.col !== (line.column ?? 1)) block.endCol = line.column ?? 1;
    anchors.push({ line, block: continuesMath ? equationBlock : block });
    previous = line;
  }

  if (mode === 'keywords') flushKeywords();
  const afterBlock = new Map();
  const withoutAnchor = [];
  const mathByBlock = new Map();
  for (const { line, block } of anchors) {
    if (!mathByBlock.has(block)) mathByBlock.set(block, { characters: 0, mathCharacters: 0, hasPrivateMath: false });
    const stats = mathByBlock.get(block);
    stats.characters += line.characters;
    stats.mathCharacters += line.mathCharacters;
    stats.hasPrivateMath ||= line.hasPrivateMath;
  }
  const paragraphAnchors = anchors.filter(anchor => anchor.block.type === 'p');
  const candidates = paragraphAnchors.length ? paragraphAnchors : anchors;
  for (const figure of pages.flatMap(page => page.figures ?? [])) {
    if (usedFigures.has(figure.id)) continue;
    const [, top, , height] = figure.bbox;
    if (!figure.label && abstractStart && figure.page === abstractStart.page &&
        top < abstractEnd.y + abstractEnd.h && top + height > abstractStart.y) continue;
    const nearest = candidates.reduce((best, anchor) => !best ||
      figureDistance(figure, anchor.line) < figureDistance(figure, best.line) ? anchor : best, null);
    if (nearest) {
      if (!afterBlock.has(nearest.block)) afterBlock.set(nearest.block, []);
      afterBlock.get(nearest.block).push(figureBlock(figure));
    } else {
      withoutAnchor.push(figureBlock(figure));
    }
  }
  for (const entry of result.sections) {
    entry.blocks = entry.blocks.flatMap(entryBlock => [entryBlock, ...(afterBlock.get(entryBlock) ?? [])]);
    const source = headingSources.get(entry);
    if (source && entry.blocks.length) entry.blocks[0].sectionHeading = { ...source, text: repair(source.text) };
    for (const entryBlock of entry.blocks) {
      if (!entryBlock.text) continue;
      entryBlock.text = repair(entryBlock.text);
      const hint = mathByBlock.get(entryBlock);
      const operators = (entryBlock.text.match(ISOLATED_OPERATOR) ?? []).length;
      if (hint?.hasPrivateMath || (hint?.characters && hint.mathCharacters / hint.characters >= 0.15) ||
          (operators >= 2 && operators / entryBlock.text.split(/\s+/u).length >= 0.12)) entryBlock.mathHint = true;
      result.stats.words += (entryBlock.text.match(ENGLISH_WORD) ?? []).length;
    }
  }
  if (withoutAnchor.length) {
    if (!result.sections.length) addSection({ title: 'Preamble', level: 1, number: '' }, 's0');
    const first = result.sections[0];
    first.blocks.unshift(...withoutAnchor);
  }
  result.abstract = repair(result.abstract);
  result.keywords = result.keywords.map(repair);
  result.references = result.references.map(repair);
  return result;
}
