// Spec: plans/20261207-v80-spec.md §4, plans/20261207-v81-spec.md §4, plans/20261208-v83-spec.md §4
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

const file = rel => new URL('../' + rel, import.meta.url);
const pkg = JSON.parse(readFileSync(file('package.json'), 'utf8'));
function pngSize(rel) {
  const buf = readFileSync(file(rel));
  assert.equal(buf.toString('ascii', 1, 4), 'PNG', rel + ' is not a PNG');
  return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
}

test('package.json builds split arm64 / x64 dmgs with ad-hoc signing', () => {
  assert.equal(pkg.version, '0.8.3');
  assert.match(pkg.scripts['dist:mac'], /--mac/);
  assert.equal(pkg.scripts.dist, 'electron-builder --win');
  const mac = pkg.build.mac;
  assert.deepEqual(mac.target, [{ target: 'dmg', arch: ['arm64', 'x64'] }, { target: 'zip', arch: ['arm64', 'x64'] }]);
  assert.deepEqual(pkg.build.publish, [{ provider: 'github', owner: 'Nitrobenzene05', repo: 'marginalia', releaseType: 'draft' }]);
  assert.ok(pkg.dependencies['electron-updater']);
  assert.equal(mac.identity, '-');
  assert.equal(mac.category, 'public.app-category.education');
  assert.equal(mac.icon, 'build/icon-mac.png');
  assert.equal(mac.artifactName, 'Marginalia-${version}-${arch}.${ext}');
  assert.ok(pkg.build.fileAssociations.some(a => a.ext === 'pdf' && a.role === 'Viewer'));
  const dmg = pkg.build.dmg;
  assert.equal(dmg.background, 'build/dmg-bg.png');
  assert.deepEqual(dmg.window, { width: 660, height: 420 });
  assert.ok(dmg.contents.some(c => c.type === 'link' && c.path === '/Applications'));
});

test('Windows packaging is unchanged', () => {
  assert.deepEqual(pkg.build.win.target, [{ target: 'nsis', arch: ['x64'] }]);
  assert.equal(pkg.build.win.artifactName, 'Marginalia-Setup-${version}.${ext}');
  assert.equal(pkg.build.nsis.shortcutName, 'Marginalia 页边');
});

test('Mac icon and dmg backgrounds exist at the right sizes', () => {
  assert.deepEqual(pngSize('build/icon-mac.png'), [1024, 1024]);
  assert.deepEqual(pngSize('build/dmg-bg.png'), [660, 420]);
  assert.deepEqual(pngSize('build/dmg-bg@2x.png'), [1320, 840]);
  const ignore = readFileSync(file('.gitignore'), 'utf8');
  for (const name of ['icon-mac.png', 'dmg-bg.png', 'dmg-bg@2x.png']) assert.match(ignore, new RegExp('!build/' + name.replace(/[.@]/g, '\\$&')));
});

test('one release workflow builds Windows and macOS and drafts the release', () => {
  assert.ok(!existsSync(file('.github/workflows/mac.yml')), 'mac.yml is replaced by release.yml');
  const yml = readFileSync(file('.github/workflows/release.yml'), 'utf8');
  assert.match(yml, /tags:[\s\S]*'v\*'/);
  assert.match(yml, /runs-on:\s*macos-15/);
  assert.match(yml, /runs-on:\s*windows-latest/);
  assert.match(yml, /node-version:\s*26/);
  assert.match(yml, /npm ci/);
  assert.match(yml, /npm test/);
  assert.match(yml, /CSC_IDENTITY_AUTO_DISCOVERY/);
  assert.match(yml, /GOOGLE_CLIENT_JSON/);
  assert.match(yml, /latest-mac\.yml/);
  assert.match(yml, /latest\.yml/);
  assert.match(yml, /SHA256SUMS\.txt/);
  assert.match(yml, /--draft/);
  // plans/20261208-v83-spec.md §4: publish straight away when release notes exist.
  assert.match(yml, /release-notes\//);
  assert.match(yml, /--notes-file/);
  assert.match(yml, /--latest/);
  assert.match(yml, /contents:\s*write/);
});
