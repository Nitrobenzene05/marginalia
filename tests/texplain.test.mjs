import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plainTex, texToPlain } from '../public/core/texplain.js';
import { spineTitle } from '../public/core/bookshelf.js';

test('plainTex turns arXiv TeX titles into readable Unicode', () => {
  const title = String.raw`$|V_{cb}|$ determinations from $\bar{B} \to D^{(*)} \ell \bar\nu$ decays within the SM and beyond`;
  const plain = plainTex(title);
  assert.equal(plain, '|Vcb| determinations from B̄ → D⁽*⁾ ℓ ν̄ decays within the SM and beyond');
  assert.doesNotMatch(spineTitle(title), /[\\$]/u);
});

test('plainTex leaves currency and plain text alone', () => {
  for (const value of ['It costs $5 and $10.', 'costs $5 and $10', '$-5 and $+10']) {
    assert.equal(plainTex(value), value);
  }
  assert.equal(plainTex('$5 for model_1 and $x$'), '$5 for model_1 and x');
  assert.equal(plainTex('No math here'), 'No math here');
  assert.equal(plainTex(null), '');
});

test('plainTex removes delimiters from numeric arXiv formulas', () => {
  for (const [input, output] of [
    ['spin-$1/2$', 'spin-1/2'], ['$0 < p < 1$', '0 < p < 1'],
    ['$1$-Lipschitz', '1-Lipschitz'], ['$3$-manifold', '3-manifold'], ['$2+1$D', '2+1D'],
  ]) assert.equal(plainTex(input), output);
});

test('texToPlain handles fractions, scripts and fonts', () => {
  assert.equal(texToPlain(String.raw`\frac{a}{b}`), 'a/b');
  assert.equal(texToPlain('x^2 + y_1'), 'x² + y₁');
  assert.equal(texToPlain(String.raw`\bar{B`), 'B̄');
  assert.equal(texToPlain(String.raw`\mathrm{GeV}`), 'GeV');
  assert.equal(texToPlain(String.raw`(39.3\pm0.3)\times10^{-3}`), '(39.3±0.3)×10⁻³');
});
