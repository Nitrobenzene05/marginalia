import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { animate, dialogOrigin, ripple, staggerDelays, reduced } from '../public/core/motion.js';

test('dialogOrigin projects the trigger center onto the dialog', () => {
  const dialog = { left: 100, top: 100, width: 200, height: 400 };
  assert.equal(dialogOrigin({ left: 125, top: 275, width: 50, height: 50 }, dialog), '25% 50%');
  assert.equal(dialogOrigin({ left: 999, top: 0, width: 20, height: 20 }, dialog), '100% 0%');
  assert.equal(dialogOrigin(null, dialog), '50% 50%');
  assert.equal(dialogOrigin(dialog, { ...dialog, width: 0, height: 0 }), '50% 50%');
});

test('staggerDelays batches the ninth and subsequent items', () => {
  assert.deepEqual(staggerDelays(0), []);
  assert.deepEqual(staggerDelays(11), [0, 28, 56, 84, 112, 140, 168, 196, 224, 224, 224]);
  assert.deepEqual(staggerDelays(5, 18, 2), [0, 18, 36, 36, 36]);
});

test('reduced defaults to true in Node without a window', () => {
  assert.equal(reduced(), true);
});

test('book handoff can hold a finished frame until the shared elements are removed', async () => {
  let cancelled = 0;
  const makeElement = () => ({
    animate: () => Object.assign(new EventTarget(), {
      playState: 'finished',
      finished: Promise.resolve(),
      cancel() { cancelled++; this.dispatchEvent(new Event('cancel')); },
    }),
  });
  const cover = makeElement();
  const flow = makeElement();
  const frames = [{ opacity: 1 }, { opacity: 0 }];
  await animate(cover, frames, { duration: 140, hold: true });
  await animate(flow, [...frames].reverse(), { duration: 260, hold: true });
  assert.equal(cancelled, 0);
  await animate(makeElement(), frames, 140);
  assert.equal(cancelled, 1);
});

test('both reduced motion preferences hide ink embellishments, stamp rings and ripples', () => {
  const sheet = readFileSync(new URL('../public/styles/motion.css', import.meta.url), 'utf8');
  const [system, setting] = sheet.slice(sheet.indexOf('@media (prefers-reduced-motion: reduce)')).split('\n[data-reduce-motion] {');
  for (const rules of [system, setting]) {
    assert.match(rules, /\.ink-layer :is\(\.leader, \.blot, \.anchor\)\s*\{ display: none;/);
    assert.match(rules, /\.save-btn\.stamping \.seal::after, [^{]*\.ripple\s*\{ display: none;/);
  }
  assert.doesNotThrow(() => ripple({
    get isConnected() { throw new Error('A ripple must not start in reduced motion'); },
  }));
});
