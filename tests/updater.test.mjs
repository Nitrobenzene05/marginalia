// Spec: plans/20261207-v81-spec.md §2.1, §2.3
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareVersions, detectJustUpdated, isNewer, parseSha256Sums, pickAsset, shouldOffer } from '../electron/updater.mjs';
import { buildSwapScript, preflight } from '../electron/updater-mac.mjs';

test('compareVersions orders release and prerelease versions', () => {
  assert.equal(compareVersions('0.8.1', '0.8.0'), 1);
  assert.equal(compareVersions('v0.8.0', '0.8.0'), 0);
  assert.equal(compareVersions('0.10.0', '0.9.9'), 1);
  assert.equal(compareVersions('0.9.0-beta.1', '0.9.0'), -1);
  assert.equal(compareVersions('0.9.0-beta.2', '0.9.0-beta.1'), 1);
});

test('isNewer ignores prereleases unless allowed', () => {
  assert.equal(isNewer('0.8.1', '0.8.0'), true);
  assert.equal(isNewer('0.8.0', '0.8.0'), false);
  assert.equal(isNewer('0.9.0-beta.1', '0.8.1'), false);
  assert.equal(isNewer('0.9.0-beta.1', '0.8.1', { allowPrerelease: true }), true);
});

test('shouldOffer honours a skipped version only for automatic checks', () => {
  assert.equal(shouldOffer({ latest: '0.8.1', current: '0.8.0', skippedVersion: '0.8.1' }), false);
  assert.equal(shouldOffer({ latest: '0.8.1', current: '0.8.0', skippedVersion: '0.8.1', manual: true }), true);
  assert.equal(shouldOffer({ latest: '0.8.2', current: '0.8.0', skippedVersion: '0.8.1' }), true);
  assert.equal(shouldOffer({ latest: '0.8.0', current: '0.8.0', manual: true }), false);
});

test('pickAsset chooses the zip for this Mac chip and the Windows installer', () => {
  const assets = ['Marginalia-0.8.1-arm64.dmg', 'Marginalia-0.8.1-arm64.zip', 'Marginalia-0.8.1-x64.zip', 'Marginalia-Setup-0.8.1.exe', 'SHA256SUMS.txt']
    .map(name => ({ name, browser_download_url: 'https://example.invalid/' + name, size: 1 }));
  assert.equal(pickAsset(assets, { platform: 'darwin', arch: 'arm64', version: '0.8.1' }).name, 'Marginalia-0.8.1-arm64.zip');
  assert.equal(pickAsset(assets, { platform: 'darwin', arch: 'x64', version: '0.8.1' }).name, 'Marginalia-0.8.1-x64.zip');
  assert.equal(pickAsset(assets, { platform: 'win32', arch: 'x64', version: '0.8.1' }).name, 'Marginalia-Setup-0.8.1.exe');
  assert.equal(pickAsset(assets, { platform: 'darwin', arch: 'arm64', version: '0.8.2' }), null);
});

test('parseSha256Sums reads the sums file', () => {
  const a = 'a'.repeat(64), b = 'B'.repeat(64);
  assert.deepEqual(parseSha256Sums(`${a}  Marginalia-0.8.1-arm64.zip\n${b} *Marginalia-Setup-0.8.1.exe\n\n`), {
    'Marginalia-0.8.1-arm64.zip': a, 'Marginalia-Setup-0.8.1.exe': 'b'.repeat(64),
  });
});

test('preflight refuses read-only locations and asks for admin when the folder is not writable', () => {
  assert.deepEqual(preflight({ appPath: '/Volumes/Marginalia/Marginalia.app', writable: false }), { ok: false, code: 'readonly-volume' });
  assert.deepEqual(preflight({ appPath: '/private/var/folders/x/AppTranslocation/y/d/Marginalia.app', writable: true }), { ok: false, code: 'readonly-volume' });
  assert.deepEqual(preflight({ appPath: '/Applications/Marginalia.app', writable: false }), { ok: true, admin: true });
  assert.deepEqual(preflight({ appPath: '/Applications/Marginalia.app', writable: true }), { ok: true, admin: false });
});

test('swap script waits, verifies, swaps atomically and rolls back', () => {
  const s = buildSwapScript({ appPath: '/Applications/Marginalia.app', zipPath: '/tmp/u/0.8.1.ready.zip', pid: 4242,
    heartbeatPath: '/Users/me/Library/Application Support/Marginalia/updates/boot-ok.json', version: '0.8.1' });
  assert.match(s, /kill -0 4242/);
  assert.match(s, /ditto -x -k/);
  assert.match(s, /Marginalia\.app\.new/);
  assert.match(s, /Info\.plist/);
  assert.match(s, /xattr -dr com\.apple\.quarantine/);
  assert.match(s, /Marginalia\.app\.backup/);
  assert.match(s, /rollback\.json/);
  assert.match(s, /open /);
  assert.match(s, /0\.8\.1/);
  // Paths with spaces must be quoted.
  assert.ok(s.includes("'/Users/me/Library/Application Support/Marginalia/updates/boot-ok.json'") || s.includes('"/Users/me/Library/Application Support/Marginalia/updates/boot-ok.json"'));
  const quiet = buildSwapScript({ appPath: '/Applications/Marginalia.app', zipPath: '/tmp/z.zip', pid: 1, heartbeatPath: '/tmp/h.json', version: '0.8.1', relaunch: false });
  assert.doesNotMatch(quiet, /\bopen /);
});

// Spec: plans/20261208-v83-spec.md §3
test('detectJustUpdated covers in-app, manual and pre-updater upgrades', () => {
  const releases = 'https://github.com/Nitrobenzene05/marginalia/releases';
  assert.deepEqual(detectJustUpdated({ previous: { from: '0.8.1', to: '0.8.3', body: '- 新', url: 'https://x' }, currentVersion: '0.8.3', hasPrefs: true, hasUserData: true }),
    { from: '0.8.1', to: '0.8.3', body: '- 新', url: 'https://x' });
  assert.deepEqual(detectJustUpdated({ previous: '0.8.1', currentVersion: '0.8.3', hasPrefs: true, hasUserData: true }),
    { from: '0.8.1', to: '0.8.3', body: '', url: releases });
  assert.deepEqual(detectJustUpdated({ previous: undefined, currentVersion: '0.8.3', hasPrefs: false, hasUserData: true }),
    { from: null, to: '0.8.3', body: '', url: releases });
  assert.equal(detectJustUpdated({ previous: undefined, currentVersion: '0.8.3', hasPrefs: false, hasUserData: false }), null);
  assert.equal(detectJustUpdated({ previous: '0.8.3', currentVersion: '0.8.3', hasPrefs: true, hasUserData: true }), null);
});
