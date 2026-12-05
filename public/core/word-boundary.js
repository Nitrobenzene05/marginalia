// Return UTF-16 offsets for the word containing the character at index.
const wordPattern = /[\p{Script=Latin}\p{N}][\p{Script=Latin}\p{N}\p{M}]*(?:[-'’‐‑][\p{Script=Latin}\p{N}][\p{Script=Latin}\p{N}\p{M}]*)*/gu;
const latinLetter = /\p{Script=Latin}/u;

export function wordBoundsAt(text, index) {
  if (!Number.isInteger(index) || index < 0 || index >= text.length) return null;
  for (const match of text.matchAll(wordPattern)) {
    const start = match.index;
    if (start > index) break;
    const end = start + match[0].length;
    if (index < end) return latinLetter.test(match[0]) ? { start, end } : null;
  }
  return null;
}
