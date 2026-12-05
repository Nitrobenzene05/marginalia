import test from 'node:test';
import assert from 'node:assert/strict';
import { DISCIPLINES } from '../public/core/classify.js';
import { hash32, spineMetrics, spineTitle, spineFoot, spineYear, groupShelves, packRows, toRoman, nearestInRow } from '../public/core/bookshelf.js';

test('FNV-1a and spine metrics are stable, with clamped thickness and bounded height', () => {
  assert.equal(hash32(''), 0x811c9dc5);
  assert.equal(hash32('hello'), 0x4f9f2cab);
  assert.equal(hash32('雪'), 0x5050dfe5);
  assert.equal(spineMetrics({ id: 'a', stats: { pages: 1 } }).width, 34);
  assert.equal(spineMetrics({ id: 'a', stats: { pages: 200 } }).width, 68);
  assert.equal(spineMetrics({ id: 'a' }).width, 26 + Math.sqrt(12) * 5.2);
  for (let i = 0; i < 100; i++) {
    const paper = { id: `paper-${i}`, stats: { pages: i } };
    const metrics = spineMetrics(paper);
    assert.ok(metrics.height >= 222 && metrics.height <= 254);
    assert.ok(['double', 'waist', 'none'].includes(metrics.band));
    assert.deepEqual(metrics, spineMetrics({ ...paper }));
  }
});

test('all classified papers use their discipline family and retain 6:1 lettering contrast', () => {
  const expected = new Map([
    ['#2E654B', ['chemistry', 'materials']],
    ['#2E3D63', ['cs-ai', 'cs-systems']],
    ['#2A5663', ['math', 'statistics']],
    ['#4F3A63', ['physics', 'astronomy', 'earth-science']],
    ['#345C4A', ['biology', 'medicine', 'neuroscience']],
    ['#5D542E', ['economics', 'finance', 'social-political', 'education']],
    ['#7A3B36', ['electrical', 'mechanical', 'civil-environment', 'psychology', 'linguistics']],
  ].flatMap(([family, ids]) => ids.map(id => [id, family])));
  const luminance = hex => hex.slice(1).match(/../g).reduce((sum, value, index) => {
    const channel = parseInt(value, 16) / 255;
    return sum + [.2126, .7152, .0722][index] * (channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4);
  }, 0);
  for (const discipline of DISCIPLINES) {
    const colors = new Set();
    for (let i = 0; i < 12; i++) {
      const metrics = spineMetrics({ id: `paper-${i}`, disciplines: [discipline] });
      assert.equal(metrics.family, expected.get(discipline.id));
      assert.equal(metrics.textColor, '#F7FAF8');
      assert.ok((luminance(metrics.textColor) + .05) / (luminance(metrics.color) + .05) >= 6);
      colors.add(metrics.color);
    }
    assert.ok(colors.size > 1);
  }
  assert.equal(spineMetrics({ id: 'x', disciplines: [{ id: 'physics' }], disciplinesLLM: [{ id: 'statistics' }] }).family,
    expected.get('statistics'));
});

test('unclassified papers use a repeatable family from the hashed palette', () => {
  const palette = ['#2E654B', '#2E3D63', '#2A5663', '#4F3A63', '#345C4A', '#5D542E', '#7A3B36'];
  for (const id of ['untagged-1', 'untagged-2', 'untagged-3']) {
    const metrics = spineMetrics({ id });
    assert.equal(metrics.family, palette[hash32(id) % palette.length]);
    assert.deepEqual(metrics, spineMetrics({ id, disciplines: [{ id: 'unknown' }] }));
  }
});

test('spine titling strips subtitles and keeps meaningful compound hyphens', () => {
  assert.equal(spineTitle('  An\tAI-based  tool: a subtitle '), 'An AI-based tool');
  assert.equal(spineTitle('First line — Second line'), 'First line');
  assert.equal(spineTitle('First line–Second line'), 'First line');
  assert.equal(spineTitle('第一章：副标题'), '第一章');
  assert.equal(spineTitle('Title - subtitle'), 'Title');
  assert.equal(spineTitle('  The   whole\n title  '), 'The whole title');
  assert.equal(spineFoot({ authors: 'Marie Curie, Pierre Curie' }).text, 'PAPER');
  assert.equal(spineFoot({ authors: [{ name: 'David Livingstone' }] }).text, 'PAPER');
  assert.equal(spineFoot({ disciplines: [{ id: 'math', zh: '数学' }] }).text, 'MATH');
  assert.equal(spineYear({ year: 2026 }), '26');
  assert.equal(spineYear({ arxiv: { id: 'math/9901001v2' } }), '99');
  assert.equal(spineYear({ arxiv: { id: '2412.11456' } }), '24');
  assert.equal(spineYear({}), '');
});

const papers = [
  { id: 'multi', title: 'A neural theorem', authors: 'Ada Lovelace', openedAt: 20, createdAt: 10, stats: { pages: 22 }, folders: ['乙', '甲'], disciplines: [{ id: 'cs-ai' }] },
  { id: 'beta', title: 'Geometry', openedAt: 40, createdAt: 30, stats: { pages: 8 }, folders: ['乙'], disciplines: [{ id: 'math' }] },
  { id: 'loose', title: 'An untitled field', createdAt: 50, stats: { pages: 55 } },
  { id: 'trial', title: 'Preview', createdAt: 60, trial: true },
];

test('all shelves use folder order, deduplicate memberships and put unfiled papers last', () => {
  const folders = ['甲', '乙', '空'];
  const groups = groupShelves(papers, { folders });
  assert.deepEqual(groups.map(({ key, label, roman, papers }) => [key, label, roman, papers.map(p => p.id)]), [
    ['甲', '甲', 'I', ['multi']], ['乙', '乙', 'II', ['beta']], ['unfiled', '未归档', 'III', ['loose']],
  ]);
  assert.deepEqual(groupShelves(papers, { folders, filter: '乙' })[0].papers.map(p => p.id), ['beta', 'multi']);
  assert.deepEqual(groupShelves(papers, { folders, filter: 'unfiled' })[0].papers.map(p => p.id), ['loose']);
  assert.deepEqual(groupShelves(papers, { folders, query: 'ADA neural' })[0].papers.map(p => p.id), ['multi']);
  assert.deepEqual(papers[0].folders, ['乙', '甲']);
});

test('spine filtering finds publication years by both full year and spine label', () => {
  const entries = [
    { id: 'paper', year: 2024 },
    { id: 'recent', arxiv: { id: '2412.11456' } },
    { id: 'archive', arxiv: { id: 'math/9901001v2' } },
  ];
  const search = query => groupShelves(entries, { query })[0].papers.map(paper => paper.id);
  assert.deepEqual(search('2024'), ['paper', 'recent']);
  assert.deepEqual(search('24'), ['paper', 'recent']);
  assert.deepEqual(search('1999'), ['archive']);
});

test('each sorting mode orders the same collection independently', () => {
  const order = sort => groupShelves(papers, { sort })[0].papers.map(p => p.id);
  assert.deepEqual(order('recent'), ['beta', 'multi', 'loose']);
  assert.deepEqual(order('added'), ['loose', 'beta', 'multi']);
  assert.deepEqual(order('discipline'), ['multi', 'beta', 'loose']);
  assert.deepEqual(order('thickness'), ['loose', 'multi', 'beta']);
});

test('packing fills each layer greedily and leaves an oversized spine on a layer of its own', () => {
  assert.deepEqual(packRows([], 60, 5), []);
  assert.deepEqual(packRows([34, 40, 50, 44, 68, 34], 100, 5), [[0, 1], [2, 3], [4], [5]]);
  assert.deepEqual(packRows([34, 110, 34, 31], 70, 5), [[0], [1], [2, 3]]);
  assert.deepEqual(packRows([36, 40], 80, 4), [[0, 1]]);
});

test('Roman numerals and nearest horizontal centers', () => {
  assert.deepEqual([0, 1, 4, 9, 49, 944, 2026].map(toRoman), ['', 'I', 'IV', 'IX', 'XLIX', 'CMXLIV', 'MMXXVI']);
  const left = { id: 'left', x: 40 }, right = { id: 'right', x: 100 };
  const rows = [[{ id: 'above', x: 52 }], [left, right]];
  assert.equal(nearestInRow(rows, 1, 88), right);
  assert.equal(nearestInRow(rows, 1, 70), left);
  assert.equal(nearestInRow(rows, -1, 50), null);
  assert.equal(nearestInRow(rows, 2, 50), null);
});

test('all 21 disciplines get whole English spine labels at both supported width extremes', () => {
  assert.equal(DISCIPLINES.length, 21);
  for (const discipline of DISCIPLINES) {
    for (const width of [34, 68]) {
      const label = spineFoot({ disciplines: [discipline] }, width);
      assert.match(label.text, /^[A-Z]+$/u, discipline.id);
      assert.notEqual(label.text, 'PAPER', discipline.id);
      assert.ok(label.size >= 8.5, discipline.id);
      assert.deepEqual(label.lines, [label.text]);
    }
  }
  const physics = { disciplines: [{ id: 'physics' }] };
  assert.deepEqual(spineFoot(physics, 58), { text: 'PHYSICS', size: 8.5, tracking: 0, lines: ['PHYSICS'] });
  assert.deepEqual(spineFoot(physics, 36), { text: 'PHYS', size: 10, tracking: 0.08, lines: ['PHYS'] });
  assert.equal(spineFoot({ disciplinesLLM: [{ en: 'Physics' }] }, 34).text, 'PHYS');
  assert.equal(spineFoot({ disciplinesLLM: [{ en: 'Computer Science · Artificial Intelligence' }] }, 34).text, 'AI');
  assert.equal(spineFoot({ disciplinesLLM: [{ en: 'Materials Science · Batteries' }] }, 34).text, 'MTRL');
  assert.equal(spineFoot({ disciplinesLLM: [{ en: 'Puspitographer' }], disciplines: [{ id: 'chemistry' }] }, 34).text, 'CHEM');
  assert.equal(spineFoot({ disciplinesLLM: [{ en: 'Organic Synthesis' }] }, 68).text, 'ORGANIC');
  assert.equal(spineFoot({ disciplinesLLM: [{ en: 'Computational Astrobiology' }] }, 34).text, 'COMP.');
  assert.equal(spineFoot({ disciplinesLLM: [{ en: 'Puspitographer' }] }, 34).text, 'PAPER');
  assert.deepEqual(spineFoot({ disciplinesLLM: [{ en: 'Neural Logic' }] }, 36).lines, ['NEURAL', 'LOGIC']);
});
