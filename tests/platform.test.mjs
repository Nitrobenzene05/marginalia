// Spec: plans/20261207-v80-spec.md §3.1–§3.2
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { PINCH_STEP, isMacApp, isMacUA, shortcutLabel } from '../public/core/platform.js';

test('shortcutLabel uses ⌘ on Mac and Ctrl + elsewhere', () => {
  assert.equal(shortcutLabel('O', { mac: true }), '⌘O');
  assert.equal(shortcutLabel(',', { mac: true }), '⌘,');
  assert.equal(shortcutLabel('O', { mac: false }), 'Ctrl + O');
});

test('isMacApp is true only inside the Mac desktop app', () => {
  assert.equal(isMacApp({ marginaliaApp: { platform: 'darwin' } }), true);
  assert.equal(isMacApp({ marginaliaApp: { platform: 'win32' } }), false);
  assert.equal(isMacApp({}), false);
});

test('isMacUA recognises Mac browsers', () => {
  assert.equal(isMacUA({ platform: 'MacIntel' }), true);
  assert.equal(isMacUA({ platform: '', userAgentData: { platform: 'macOS' } }), true);
  assert.equal(isMacUA({ platform: 'Win32' }), false);
});

test('pinch steps', () => {
  assert.deepEqual(PINCH_STEP, { mac: 36, other: 60 });
});

test('index.html marks the Mac app on the first frame, keyed on the app bridge, not the browser', () => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const head = html.slice(0, html.indexOf('</head>'));
  assert.match(head, /is-mac-app/);
  assert.match(head, /marginaliaApp\?*\.platform\s*===\s*'darwin'/);
});
