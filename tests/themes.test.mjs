import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { THEMES, applyTheme, currentTheme } from '../public/core/theme.js';

const css = name => readFileSync(new URL('../public/styles/' + name, import.meta.url), 'utf8');
const tokens = css('tokens.css');
const themes = css('themes.css');
const variables = rule => Object.fromEntries([...rule.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, key, value]) => [key, value]));
const defaultPalette = variables(tokens.match(/:root\s*\{([^}]+)\}/)[1]);

function rgb(value) {
  if (value.startsWith('#')) return value.slice(1).match(/../g).map(channel => Number.parseInt(channel, 16));
  const match = value.match(/^rgb\((\d+) (\d+) (\d+) \/ ([\d.]+)\)$/);
  assert.ok(match, 'Unknown color format: ' + value);
  return match.slice(1).map(Number);
}

function composite([r, g, b, alpha], base) {
  return [r, g, b].map((channel, index) => channel * alpha + base[index] * (1 - alpha));
}

function luminance(channels) {
  const linear = channels.map(channel => {
    const value = channel / 255;
    return value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4;
  });
  return .2126 * linear[0] + .7152 * linear[1] + .0722 * linear[2];
}

function contrast(a, b) {
  const l1 = luminance(a);
  const l2 = luminance(b);
  return (Math.max(l1, l2) + .05) / (Math.min(l1, l2) + .05);
}

for (const id of ['lumen', 'obsidian', 'pine', 'walnut', 'ginkgo']) {
  test(id + ' maintains contrast on paper, desktop and shelf', () => {
    const rule = themes.match(new RegExp(':root\\[data-theme="' + id + '"\\]\\s*\\{([^}]+)\\}'));
    if (id !== 'lumen') assert.ok(rule, 'Expected a standalone palette');
    const palette = { ...defaultPalette, ...variables(rule?.[1] ?? '') };
    const ink = name => {
      assert.ok(palette['--' + name], 'Expected --' + name);
      return rgb(palette['--' + name]);
    };
    function check(a, b, min) {
      const ratio = contrast(ink(a), ink(b));
      assert.ok(ratio >= min, a + ' / ' + b + ' = ' + ratio.toFixed(2) + ':1, expected ≥ ' + min);
    }
    for (const surface of ['card', 'bg']) {
      for (const foreground of ['text', 'muted', 'faint', 'title']) check(foreground, surface, 4.5);
      for (const kind of ['metric', 'claim', 's1', 's2', 's3', 's4']) {
        const highlighted = composite(ink('hl-' + kind + '-bg'), ink(surface));
        assert.ok(contrast(ink('text'), highlighted) >= 4.5, 'body text on ' + kind + ' over ' + surface);
      }
    }
    check('line-interactive', 'card', 3);
    check('title', 'wood-1', 4.5);
  });
}

test('every dark theme selects normal figure blending and reduces PDF brightness', () => {
  for (const id of ['obsidian', 'pine', 'walnut']) {
    assert.match(themes, new RegExp('\\[data-theme="' + id + '"\\]'));
  }
  assert.match(themes, /:root:is\(\[data-theme="obsidian"\], \[data-theme="pine"\], \[data-theme="walnut"\]\)\s*\{\s*--figure-blend: normal;/);
  assert.match(css('app.css'), /mix-blend-mode: var\(--figure-blend\)/);
  assert.match(themes, /\.pdf-page\s*\{\s*filter: brightness\(\.9\);/);
});

test('auto follows live system changes and explicit palettes stop following', t => {
  const data = new Map();
  const document = { documentElement: { dataset: {} } };
  const media = new EventTarget();
  media.matches = true;
  const stubs = {
    document,
    localStorage: { getItem: key => data.get(key), setItem: (key, value) => data.set(key, value) },
    matchMedia: query => { assert.equal(query, '(prefers-color-scheme: dark)'); return media; },
  };
  for (const [key, value] of Object.entries(stubs)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous);
      else delete globalThis[key];
    });
  }

  assert.equal(currentTheme(), 'lumen');
  applyTheme('auto');
  assert.equal(currentTheme(), 'auto');
  assert.equal(data.get('marginalia.theme'), 'auto');
  assert.equal(document.documentElement.dataset.theme, 'obsidian');

  media.matches = false;
  media.dispatchEvent(new Event('change'));
  assert.equal(document.documentElement.dataset.theme, 'lumen');

  applyTheme('pine');
  media.matches = true;
  media.dispatchEvent(new Event('change'));
  assert.equal(document.documentElement.dataset.theme, 'pine');
  assert.equal(currentTheme(), 'pine');
});

// Spec: plans/20261208-v83-spec.md §2
test('ginkgo is a light theme with blue ink, gold accents and its own sample', () => {
  const ginkgo = THEMES.find(theme => theme.id === 'ginkgo');
  assert.ok(ginkgo, 'Expected the ginkgo theme');
  assert.equal(ginkgo.dark, false);
  assert.deepEqual(THEMES.map(theme => [theme.id, theme.dark]),
    [['lumen', false], ['obsidian', true], ['pine', true], ['walnut', true], ['ginkgo', false]]);
  const rule = themes.match(/:root\[data-theme="ginkgo"\]\s*\{([^}]+)\}/)[1];
  assert.match(rule, /color-scheme:\s*light/);
  for (const name of ['--ginkgo-gold', '--ginkgo-gold-light', '--ginkgo-vein']) assert.match(rule, new RegExp(name + ':'));
  assert.match(themes, /\[data-theme-value="ginkgo"\]/);
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  assert.match(html, /data-theme-value="ginkgo"/);
  assert.match(html, /styles\/ginkgo\.css/);
  assert.match(html, /value="ginkgo"/);
  assert.match(html, /'ginkgo'/, 'anti-flash whitelist');
  const leaves = css('ginkgo.css');
  assert.match(leaves, /\[data-theme="ginkgo"\]/);
  assert.match(leaves, /prefers-reduced-motion/);
  assert.match(readFileSync(new URL('../public/core/theme.js', import.meta.url), 'utf8'), /\.dark\b/);
});
