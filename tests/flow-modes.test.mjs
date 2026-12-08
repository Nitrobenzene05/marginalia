// Spec: plans/20261208-v83-spec.md §1 — the masonry ("瀑布") layout is gone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as flowModes from '../public/core/flow-modes.js';

const read = rel => readFileSync(new URL('../' + rel, import.meta.url), 'utf8');

test('only continuous and book layouts remain', () => {
  assert.equal(flowModes.masonryGroups, undefined);
  assert.throws(() => flowModes.setFlowMode({}, 'masonry'), RangeError);
});

test('no masonry code, styles or labels are left behind', () => {
  for (const rel of ['public/core/flow-modes.js', 'public/app.js', 'public/styles/flowmodes.css']) {
    assert.doesNotMatch(read(rel), /masonry/i, rel);
  }
  assert.doesNotMatch(read('public/app.js'), /t\('瀑布'\)/);
  assert.doesNotMatch(read('public/i18n/ja.js'), /"瀑布"/);
  assert.doesNotMatch(read('README.md'), /瀑布/);
});
