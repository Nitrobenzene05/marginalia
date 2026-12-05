import assert from 'node:assert/strict';
import test from 'node:test';
import { schedule, rng, TIMING } from '../public/core/letterflight.js';

const word = s => [...s].map(ch => ({ ch, space: ch === ' ' }));

test('letters leave in order and the whole word lands within the cap', () => {
  for (const [text, dist] of [['ion', 500], ['marginal', 600], ['architecture', 650], ['self-supervised learning', 950], ['a'.repeat(32), 1400]]) {
    const p = schedule(word(text), dist, text);
    const starts = p.letters.map(l => l.start);
    assert.deepEqual(starts, [...starts].sort((a, b) => a - b), text);
    assert.ok(p.land <= TIMING.landCap + 1e-6, `${text} lands at ${p.land}`);
    assert.ok(p.handoff <= TIMING.handoffCap && p.handoff >= p.land, text);
    assert.ok(p.land >= TIMING.liftMs + TIMING.flyMin * 0.5, text);
  }
});

test('a short word is quick and a single letter does not stagger', () => {
  assert.equal(schedule(word('x'), 400).letters[0].start, 0);
  const ion = schedule(word('ion'), 500, 'ion');
  assert.ok(ion.land < 650, String(ion.land));
});

test('the same word always flies the same way', () => {
  const a = rng('marginal'), b = rng('marginal'), c = rng('marginalia');
  const xs = [a(), a(), a()];
  assert.deepEqual(xs, [b(), b(), b()]);
  assert.notDeepEqual(xs, [c(), c(), c()]);
  assert.deepEqual(schedule(word('marginal'), 600, 'marginal'), schedule(word('marginal'), 600, 'marginal'));
});

test('a phrase with spaces schedules only its letters and keeps the spaces as breaths', () => {
  const p = schedule(word('attention mechanism'), 700, 'attention mechanism');
  assert.equal(p.letters.length, 19);
  const i = 'attention mechanism'.indexOf(' ');
  assert.ok(p.letters[i + 1].start > p.letters[i - 1].start);
});
