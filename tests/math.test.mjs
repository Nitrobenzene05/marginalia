import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import test from 'node:test';
import katex from '../public/vendor/katex/katex.mjs';
import { applyMathPatches, mathToPlain, renderTex, splitTex, validateMathPatch } from '../public/core/math.js';

test('arXiv metadata renders both literal formulas to local KaTeX HTML', () => {
  const tex1 = '|V_{cb}|';
  const tex2 = '\\bar{B} \\to D^{(*)} \\ell \\bar\\nu';
  const text = 'Measurement of $' + tex1 + '$ from $' + tex2 + '$ decays';
  const formulas = splitTex(text).filter(segment => segment.type === 'math');
  assert.deepEqual(formulas, [tex1, tex2].map(tex => ({ type: 'math', tex, raw: '$' + tex + '$', display: false })));
  assert.equal(mathToPlain(splitTex(text)), text);
  for (const { tex, display } of formulas) {
    const rendered = renderTex(tex, { display });
    assert.equal(rendered.ok, true);
    assert.match(rendered.html, /class="katex"/u);
  }
  assert.match(katex.version, /^0\.19\./u);
});

test('recognizes each delimiter and keeps money, escaped dollars and unpaired delimiters as text', () => {
  const text = 'Pay $5 and $10 or \\$12. Then \\(x\\), \\[y\\], $$z$$, and $2^3$. Unclosed $t.';
  const segments = splitTex(text);
  assert.deepEqual(segments.filter(segment => segment.type === 'math'), [
    { type: 'math', tex: 'x', raw: '\\(x\\)', display: false },
    { type: 'math', tex: 'y', raw: '\\[y\\]', display: true },
    { type: 'math', tex: 'z', raw: '$$z$$', display: true },
    { type: 'math', tex: '2^3', raw: '$2^3$', display: false },
  ]);
  assert.equal(segments[0].value, 'Pay $5 and $10 or \\$12. Then ');
  assert.equal(segments.at(-1).value, '. Unclosed $t.');
  assert.deepEqual(splitTex('$x$2'), [{ type: 'text', value: '$x$2' }]);
  assert.match(renderTex('x', { display: true }).html, /class="katex-display"/u);
});

test('recognizes numeric arXiv formulas without rendering price ranges as math', () => {
  for (const [text, tex] of [
    ['spin-$1/2$', '1/2'], ['$0 < p < 1$', '0 < p < 1'],
    ['$1$-Lipschitz', '1'], ['$3$-manifold', '3'], ['$2+1$D', '2+1'],
  ]) {
    const formula = splitTex(text).find(segment => segment.type === 'math');
    assert.equal(formula?.tex, tex, text);
    assert.ok(renderTex(formula.tex).ok, text);
  }
  for (const value of ['costs $5 and $10', '$-5 and $+10', '$5 for model_1 and $x$', '$ x$', '$x $']) {
    const expected = value.endsWith('$x$')
      ? [{ type: 'text', value: '$5 for model_1 and ' }, { type: 'math', tex: 'x', raw: '$x$', display: false }]
      : [{ type: 'text', value }];
    assert.deepEqual(splitTex(value), expected, value);
  }
});

test('validates source uniqueness, rejects prose and invalid TeX, and preserves exact text across conflicts', () => {
  const text = 'We get B →\n  D (*) ℓ ν in the paper and x = 3.';
  const raw = 'B → D (*) ℓ ν';
  const latex = '\\bar{B}\\to D^{(*)}\\ell\\bar{\\nu}';
  assert.equal(validateMathPatch(text, raw, latex), true);
  assert.equal(validateMathPatch(text, 'We get B', 'x'), true);
  assert.equal(validateMathPatch('These words form prose here.', 'These words form prose', 'x'), false);
  assert.equal(validateMathPatch('aaaa', 'aaa', 'x'), false);
  assert.equal(validateMathPatch('📐x', '📐x', 'x'), true);
  assert.equal(validateMathPatch('B → D B  → D', 'B → D', 'x'), false);
  assert.equal(validateMathPatch(text, raw, '\\frac{'), false);
  assert.equal(validateMathPatch(text, 'B', 'x'), false);
  assert.equal(validateMathPatch(text, ' B ', 'x'), false);
  const prose = 'These are part of the proof, and we use them.';
  assert.equal(validateMathPatch(prose, prose, 'x'), false);
  assert.equal(validateMathPatch(text, raw, 'x'.repeat(401)), false);
  assert.equal(validateMathPatch(text, raw, String.raw`\text{these are prose words}`), false);
  assert.equal(validateMathPatch(text, raw, String.raw`\text{these {are}}\text{prose words}`), false);
  assert.equal(validateMathPatch(text, raw, String.raw`\text{for all}`), true);
  const segments = applyMathPatches(text, [[raw, latex], ['D (*)', 'y'], ['x = 3', 'x=3'], ['missing', 'z']]);
  assert.equal(segments.filter(segment => segment.type === 'math').length, 2);
  assert.equal(segments[1].raw, 'B →\n  D (*) ℓ ν');
  assert.equal(segments.map(segment => segment.raw ?? segment.value).join(''), text);
  assert.equal(mathToPlain(segments), 'We get $' + latex + '$ in the paper and $x=3$.');
  assert.deepEqual(applyMathPatches(text, [[raw, '\\notACommand']]), [{ type: 'text', value: text }]);
  assert.deepEqual(renderTex('\\frac{'), { ok: false });
  assert.deepEqual(renderTex('\\def\\x{\\x}\\x'), { ok: false });
  assert.doesNotMatch(renderTex('\\href{javascript:alert(1)}{x}').html ?? '', /<a\b|href=/iu);
});

test('every local KaTeX stylesheet font URL has a bundled WOFF2 file', async () => {
  const base = new URL('../public/vendor/katex/', import.meta.url);
  const css = await readFile(new URL('katex.min.css', base), 'utf8');
  const files = await readdir(new URL('fonts/', base));
  const urls = new Set([...css.matchAll(/url\(["']?fonts\/([^"')]+)["']?\)/gu)].map(match => match[1]));
  assert.ok(urls.size >= 15);
  assert.deepEqual([...urls].sort(), files.sort());
  assert.ok(files.every(name => name.endsWith('.woff2')));
});
