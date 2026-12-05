import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as homeart from '../public/core/homeart.js';

const { cleanTitle, driftColumns, glyphPaths } = homeart;

test('home art exposes the integration contract', () => {
  assert.deepEqual(Object.keys(homeart), ['cleanTitle', 'driftColumns', 'glyphPaths', 'mountHomeArt']);
  assert.equal(typeof homeart.mountHomeArt, 'function');
});

test('cleanTitle normalizes whitespace and removes subtitle separators', () => {
  assert.equal(cleanTitle('  A\n   plate: A study  '), 'A plate');
  assert.equal(cleanTitle('页边笔记：补充说明'), '页边笔记');
  assert.equal(cleanTitle('Open-access research — a review'), 'Open-access research');
  assert.equal(cleanTitle('Title – subtitle'), 'Title');
  assert.equal(cleanTitle('Title - subtitle'), 'Title');
  assert.equal(cleanTitle(null), '');
  assert.equal(cleanTitle('   '), '');
});

test('cleanTitle limits the result to 80 Unicode code points', () => {
  const title = '字'.repeat(79) + '𠮷';
  assert.equal(cleanTitle(title + 'x: Extra'), title);
});

test('driftColumns is deterministic and title styling stays stable at another width or seed', () => {
  const titles = ['Paper One: Subtitle', 'Paper Two', 'Paper Three'];
  const sample = driftColumns(titles, 1440, { seed: 'test' });
  assert.deepEqual(sample, driftColumns(titles, 1440, { seed: 'test' }));
  assert.notDeepEqual(sample, driftColumns(titles, 1440, { seed: 'another' }));
  assert.deepEqual(sample[0].items, driftColumns(titles, 800, { seed: 'another' })[0].items);
});

test('columns scale with width and stay outside the responsive margin band', () => {
  for (const [width, count, band] of [[320, 4, 0], [374, 4, 0], [375, 4, 0], [390, 4, 0], [640, 8, 56], [899, 8, 56],
    [900, 8, 150], [1440, 10, 150], [2048, 14, 150], [3600, 14, 150]]) {
    const columns = driftColumns(['A title'], width);
    assert.equal(columns.length, count);
    for (const [i, column] of columns.entries()) {
      assert.ok(column.x > band && column.x < width);
      if (i) assert.ok(column.x > columns[i - 1].x);
    }
  }
  assert.deepEqual(driftColumns([], 0), []);
});

test('columns alternate direction and stay within the motion and type ranges', () => {
  const titles = Array.from({ length: 50 }, (_, i) => `Paper ${i}`);
  const columns = driftColumns(titles, 2048, { seed: 23 });
  assert.deepEqual(columns.flatMap(column => column.items.map(item => item.text)), titles.slice(0, 42));
  columns.forEach(({ dir, duration, delay, items }, i) => {
    assert.equal(dir, i % 2 ? 'up' : 'down');
    assert.ok(duration >= 45 && duration <= 110);
    assert.ok(delay <= 0 && delay >= -duration);
    assert.ok(items.length <= 3);
    for (const { size, color, opacity } of items) {
      assert.ok(size >= 15 && size <= 26);
      assert.match(color, /--title.*--home-art-lavender/);
      assert.ok(opacity >= .16 && opacity <= .30);
    }
  });
});

test('empty and unusable titles fall back to a fixed academic vocabulary', () => {
  const columns = driftColumns([], 1200);
  assert.deepEqual(driftColumns([null, ' ', ': Only subtitle'], 1200), columns);
  assert.deepEqual(columns[0].items.map(item => item.text), ['Abstract', 'Introduction', 'Methods']);
  assert.ok(columns.flatMap(column => column.items).some(item => item.text === 'Table 2'));
});

test('glyphPaths returns 14 unique deterministic geometric SVG paths', () => {
  const paths = glyphPaths('margin');
  assert.equal(paths.length, 14);
  assert.equal(new Set(paths).size, paths.length);
  assert.deepEqual(paths, glyphPaths('margin'));
  assert.notDeepEqual(paths, glyphPaths('other margin'));
  for (const path of paths) assert.match(path, /^M[\d .a-zA-Z-]+$/);
});
