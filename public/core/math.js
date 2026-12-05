const { default: katex } = await import('../vendor/katex/katex.mjs');

import { splitTex } from './texplain.js';

export { splitTex };

export function renderTex(tex, { display = false } = {}) {
  if (typeof tex !== 'string' || !tex.trim()) return { ok: false };
  try {
    const html = katex.renderToString(tex, {
      displayMode: display, throwOnError: true, trust: false, strict: 'ignore', maxSize: 10, maxExpand: 200,
    });
    return { ok: true, html };
  } catch {
    return { ok: false };
  }
}

function validateInlineTex(tex) {
  if (typeof tex !== 'string' || tex.length > 400) return false;
  let depth = 0, textDepth = 0, words = 0;
  let startsText = false;
  for (const [token] of tex.matchAll(/\\(?:[a-z]+|.)|[{}]|\b[a-z]{3,}\b/giu)) {
    if (token === '{') {
      depth++;
      if (startsText && !textDepth) textDepth = depth;
    } else if (token === '}') {
      if (textDepth === depth) textDepth = 0;
      depth--;
    } else if (textDepth && /^[a-z]/iu.test(token) && ++words >= 4) {
      return false;
    }
    startsText = /^\\text(?:rm|sf|tt|normal|md|bf|it|up|sl|sc)?$/u.test(token);
  }
  return true;
}

function uniquePatchRange(blockText, raw, tex) {
  if (typeof blockText !== 'string' || typeof raw !== 'string') return null;
  const source = raw.trim();
  const length = Array.from(source).length;
  if (length < 2 || length > 120 || (source.match(/\b[a-z]{3,}\b/giu)?.length ?? 0) >= 4) return null;
  if (!validateInlineTex(tex)) return null;
  const literal = source.split(/\s+/u).map(word => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+');
  if (!literal) return null;
  const pattern = new RegExp(literal, 'gu');
  const match = pattern.exec(blockText);
  if (!match) return null;
  // Check overlapping occurrences without starting inside a surrogate pair.
  pattern.lastIndex = match.index + (blockText.codePointAt(match.index) > 0xffff ? 2 : 1);
  if (pattern.test(blockText) || !renderTex(tex).ok) return null;
  return { start: match.index, end: match.index + match[0].length };
}

export function validateMathPatch(blockText, raw, tex) {
  return uniquePatchRange(blockText, raw, tex) !== null;
}

export function selectMathPatches(blockText, patches) {
  const candidates = [];
  for (const patch of patches ?? []) {
    if (!Array.isArray(patch) || patch.length !== 2) continue;
    const [raw, tex] = patch;
    const range = uniquePatchRange(blockText, raw, tex);
    if (range) candidates.push({ ...range, raw, tex });
  }
  candidates.sort((a, b) => a.start - b.start);
  let end = 0;
  return candidates.filter(candidate => {
    if (candidate.start < end) return false;
    end = candidate.end;
    return true;
  });
}

export function applyMathPatches(blockText, patches) {
  const segments = [];
  let cursor = 0;
  for (const { start, end, tex } of selectMathPatches(blockText, patches)) {
    if (cursor < start) segments.push({ type: 'text', value: blockText.slice(cursor, start) });
    segments.push({ type: 'math', tex, raw: blockText.slice(start, end), display: false });
    cursor = end;
  }
  if (cursor < blockText.length) segments.push({ type: 'text', value: blockText.slice(cursor) });
  return segments;
}

export function mathToPlain(segments) {
  return segments.map(segment => segment.type === 'math' ? '$' + segment.tex + '$' : segment.value).join('');
}
