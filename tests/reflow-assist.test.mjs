import assert from 'node:assert/strict';
import test from 'node:test';
import { skeleton, buildPrompt, parseOps, applyOps, assistKey, ASSIST_MAX_TOKENS, ASSIST_VERSION, parseWithReflowGeometry, assistedReflow, rawReflow } from '../public/core/reflow-assist.js';

const para = (text, geometry = {}) => ({ type: 'p', text, page: 0, col: 1, fs: 9.5, bold: false, ...geometry });
const section = (id, title, blocks) => ({ id, title, number: '', level: 1, blocks });
const figure = { type: 'figure', figure: { id: 'f1', label: 'Table 1', page: 0, bbox: [0, 0, 40, 40] } };

test('sketches PDF fields, headings, figure labels and references in stable order', () => {
  const paper = {
    title: 'Article title', authors: 'Ada Example', abstract: 'Existing abstract.',
    sections: [section('s1', 'Methods', [
      para('CV, 2–23% 7 CV, 23% 3.6 CV) to afford the material isolated as a pale yellow oil.', { page: 2, col: 'right' }), figure,
    ])],
    references: ['First reference has some details.', 'A middle entry should not appear.', 'Last reference.'],
  };
  const before = structuredClone(paper);
  const skel = skeleton(paper);
  assert.match(skel.text, /^b0\|t\|pg1\|c\?\|\?\|b\?\|"Article title"/);
  assert.match(skel.text, /b4\|p\|pg3\|c2\|9\.5\|b0\|"CV, 2–23% 7 CV, 23% 3.6 CV\) to … as a pale yellow oil\."/);
  assert.match(skel.text, /b5\|fig\|pg1\|c\?\|\?\|b\?\|"Table 1"\n/);
  assert.match(skel.text, /b6\|ref\|.*3 条 · First reference has some details\. · Last reference\./);
  assert.doesNotMatch(skel.text, /middle entry|bbox/);
  assert.deepEqual(skel.ids, ['b0', 'b1', 'b2', 'b3', 'b4', 'b5', 'b6']);
  assert.deepEqual(skeleton(paper), skel);
  assert.deepEqual(paper, before);
  assert.deepEqual(buildPrompt(skel).map(({ role }) => role), ['system', 'user']);
  assert.equal(buildPrompt(skel)[1].content, skel.text);
  assert.match(buildPrompt(skel)[0].content, /NEVER output, rewrite, copy, or invent paper text/);
});

test('includes suspicious paragraphs and their neighbors, collapses normal runs, and cuts to budget', () => {
  const body = Array.from({ length: 28 }, (_, i) =>
    para('Ordinary paragraph ' + i + ' gives the reader enough words to cover a regular sentence.', { page: 2, col: 2 }));
  body[6].text = 'lowercase fragment after a column break with additional material.';
  body[12].text = 'Incomplete sentence with enough words but without punctuation at the end';
  body[18].text = 'HC4 0.212 0.306 0.342 0.372 0.406 0.289';
  body[22].fs = 8;
  const paper = { title: 'First-page title', sections: [section('s1', 'Results', [...body, figure, para('Figure neighbor.')])] };
  const skel = skeleton(paper);
  for (const index of [0, 5, 6, 7, 12, 13, 14, 17, 18, 19, 21, 22, 23, 27]) {
    assert.ok(skel.ids.includes('b' + (index + 2)), 'paragraph ' + index);
  }
  assert.match(skel.text, /…\(b3–b6 省略 4 块\)…/);
  assert.ok(!skel.ids.includes('b5'), 'collapsed paragraph ID is not editable');
  assert.ok(skel.ids.includes('b30') && skel.ids.includes('b31'), 'figure and neighbor');
  const tiny = skeleton(paper, { budget: 32 });
  assert.ok(tiny.text.length / 3.5 <= 32);
  assert.ok(tiny.ids.includes('b0'));
  assert.ok(!tiny.ids.includes('b24'));
  assert.deepEqual(skeleton(paper, { budget: 0 }), { text: '', ids: [] });
});

test('accepts fenced JSON and surrounding prose, keeps only well-formed instructions for shown IDs', () => {
  const fence = String.fromCharCode(96).repeat(3);
  const reply = 'Example {placeholder}\nSure:\n' + fence + 'json\n' +
    '{"title":["b0","b999"],"abstract":["b1"],"drop":["b2","garbage","b999"],' +
    '"merge":[["b0","b1"],["b2"],["b0","b0"]],"retype":[["b2","table"],["b1","html"]],' +
    '"heading":[["b1",3],["b0","1"]],"move":[["b1","b2"],["b0","b999"]],"extra":"}"}\n' + fence + '\nDone.';
  const ops = parseOps(reply, new Set(['b0', 'b1', 'b2']));
  assert.deepEqual(ops, {
    title: null, authors: null, abstract: ['b1'], drop: ['b2'], merge: [['b0', 'b1']],
    retype: [['b2', 'table']], heading: [['b1', 3]], move: [['b1', 'b2']], math: [],
  });
  assert.throws(() => parseOps('{"drop":["b0"]'), SyntaxError);
  assert.throws(() => parseOps({ paragraph: 'made-up text' }), SyntaxError);
  assert.throws(() => parseOps([]), SyntaxError);
});

test('sets front matter from source text, merges a chain across a figure and drops with precedence', () => {
  const original = {
    title: 'The journal', id: 'hash', parseVersion: 6,
    sections: [section('s0', 'Preamble', [
      para('Full research title'), para('Subtitle'), para('A. Example'), para('Background: Presented results'),
      para('continue here.'), para('Affiliation'), para('It began ad-'), figure,
      para('jacent to the break'), para('with a final line.'), para('discarded footer'),
    ])],
  };
  const before = structuredClone(original);
  const ops = {
    title: ['b2', 'b3'], authors: ['b4'], abstract: ['b5', 'b6'],
    drop: ['b0', 'b7', 'b12', 'b999'],
    merge: [['b10', 'b11'], ['b8', 'b10'], ['b11', 'b12']],
  };
  const { paper, applied, skipped } = applyOps(original, ops);
  assert.equal(paper.title, 'Full research title Subtitle');
  assert.equal(paper.authors, 'A. Example');
  assert.equal(paper.abstract, 'Background: Presented results continue here.');
  assert.deepEqual(paper.abstractSourceBlockIds, ['b5', 'b6']);
  assert.equal(paper.sections[0].blocks[0].text, 'It began adjacent to the break with a final line.');
  assert.deepEqual(paper.sections[0].blocks.map(block => block.id), ['b8', 'b9']);
  assert.equal(applied, 8);
  assert.equal(skipped, 2);
  assert.deepEqual(original, before);
  assert.match(assistKey(original), new RegExp('hash:6:' + ASSIST_VERSION + '$'));
  assert.notEqual(assistKey(original), assistKey({ ...original, parseVersion: 7 }));
});

test('retypes prose and table fragments, changes heading levels, moves blocks and rebuilds outline', () => {
  const original = {
    sections: [
      section('s1', 'Starting section', [para('Subheading'), para('First body'), figure, para('4.2'), para('Display caption')]),
      section('s2', 'False Heading', [para('Second body'), para('Moved paragraph'), para('x = 4')]),
    ],
    outline: [{ id: 'stale', title: 'Stale' }],
    references: ['A reference.'],
  };
  const before = structuredClone(original);
  const { paper, applied, skipped } = applyOps(original, {
    heading: [['b0', 2], ['b1', 3], ['b6', 0]],
    retype: [['b4', 'table'], ['b5', 'cap'], ['b9', 'eq'], ['b2', 'table']],
    move: [['b8', 'b2']],
  });
  assert.deepEqual(paper.outline, [
    { id: 's1', title: 'Starting section', number: '', level: 2 },
    { id: 'b1', title: 'Subheading', number: '', level: 3 },
  ]);
  assert.deepEqual(paper.sections[1].blocks.map(({ type }) => type), ['p', 'p', 'figure', 'caption', 'p', 'p', 'equation']);
  assert.equal(paper.sections[1].blocks[1].text, 'Moved paragraph');
  assert.deepEqual(paper.sections[1].blocks[2].tableText, ['4.2']);
  assert.equal(paper.sections[1].blocks[4].text, 'False Heading');
  assert.deepEqual(paper.references, original.references);
  assert.equal(applied, 7);
  assert.equal(skipped, 1, 'table instruction without a preceding figure');
  assert.deepEqual(original, before);
});

test('ignores conflicting merges and metadata selection without discarding valid edits', () => {
  const original = { title: 'Old title', sections: [section('s1', 'Results', [para('First'), para('Second'), para('Third')])] };
  const { paper, applied, skipped } = applyOps(original, {
    title: ['b2', 'b9'], merge: [['b2', 'b3'], ['b3', 'b2'], ['b2', 'b4']], heading: [['b4', 2]],
  });
  assert.equal(paper.title, original.title);
  assert.equal(paper.sections[0].blocks[0].text, 'First Second');
  assert.equal(paper.outline[1].title, 'Third');
  assert.equal(applied, 2);
  assert.equal(skipped, 3);
});

test('keeps displayed trusted metadata when PDF front matter disagrees', () => {
  const paper = {
    title: 'Trusted title', authors: 'Trusted author', abstract: 'Trusted abstract',
    trustedMetadata: ['title', 'authors', 'abstract'], pdfFront: { title: 'Masthead' },
    sections: [section('s1', 'Results', [para('Wrong metadata')])],
  };
  const { text } = skeleton(paper);
  assert.match(text, /b2\|ab\|.*Trusted abstract/);
  assert.doesNotMatch(text, /Masthead/);
  const edited = applyOps(paper, { title: ['b4'], authors: ['b4'], abstract: ['b4'], drop: ['b0'] }).paper;
  for (const field of paper.trustedMetadata) assert.equal(edited[field], paper[field]);
  assert.equal(edited.sections[0].blocks[0].text, 'Wrong metadata');
  const untrusted = { ...paper, trustedMetadata: [] };
  assert.equal(applyOps(untrusted, { drop: ['b0', 'b1'] }).paper.title, untrusted.title);
  assert.equal(applyOps(untrusted, { drop: ['b0', 'b1'] }).paper.authors, untrusted.authors);
});

test('retains references, prioritizes field selections, and keeps uncropped table text in prose', () => {
  const paper = {
    sections: [
      section('s1', 'Results', [para('Full title'), figure, para('same page'), para('next page', { page: 1 }),
        para('too far', { page: 3 })]),
      section('s2', 'Discussion', [para('different section', { page: 1 })]),
    ],
    references: ['Complete reference list.'],
  };
  const { paper: view } = applyOps(paper, {
    title: ['b1'], drop: ['b1', 'b8'], retype: [['b3', 'table'], ['b4', 'table'], ['b5', 'table'], ['b7', 'table']],
  });
  assert.equal(view.title, 'Full title');
  assert.deepEqual(view.references, paper.references);
  assert.deepEqual(view.sections[0].blocks[0].tableText, ['same page', 'next page']);
  assert.deepEqual(view.sections[0].blocks.slice(1).map(block => [block.type, block.text]), [['p', 'too far']]);
  assert.deepEqual(view.sections[1].blocks.map(block => [block.type, block.text]), [['p', 'different section']]);
});

test('joins split headings and preserves chemical hyphens and synthetic heading position', () => {
  const paper = { sections: [
    section('s0', 'Preamble', [para('2-'), para('methyl'), para('ABC-'), para('Ring')]),
    { ...section('s1', 'In Vitro', [para('Binding Assay'), para('More text.')]), number: '2' },
  ] };
  assert.doesNotThrow(() => parseOps('{}'));
  assert.doesNotThrow(() => parseOps('```json\n{}\n```'));
  const { paper: view, skipped } = applyOps(paper, {
    merge: [['b1', 'b2'], ['b3', 'b4'], ['b5', 'b6']], move: [['b0', 'b7']],
  });
  assert.equal(skipped, 1);
  assert.equal(view.sections[0].id, 's0');
  assert.deepEqual(view.sections[0].blocks.map(block => block.text), ['2-methyl', 'ABC-Ring']);
  assert.equal(view.outline[1].title, 'In Vitro Binding Assay');
  assert.equal(view.outline[1].number, '2');
});

test('uses omission ranges for every truncated block and marks prose continued across a crop', () => {
  const prose = Array.from({ length: 14 }, (_, index) => para(
    'Ordinary entry ' + index + ' contains enough words to resemble a common academic paragraph.', { page: 2 }));
  prose[5].text = 'The main passage stops abruptly before the figure';
  prose.splice(6, 0, figure, { ...para('Figure caption', { page: 2 }), type: 'caption' });
  const paper = { title: 'Study', sections: [
    { ...section('empty', 'Empty heading', []), heading: { fs: 13, bold: true, page: 2, col: 'right' } },
    section('s2', 'Results', prose),
  ] };
  const full = skeleton(paper);
  assert.match(full.text, /b1\|h1\|pg3\|c2\|13\|b1/);
  assert.ok(full.ids.includes('b8') && full.ids.includes('b11'));
  for (const budget of [10, 35, 90, 160]) {
    const { text, ids } = skeleton(paper, { budget });
    assert.ok(text.length <= Math.floor(budget * 3.5));
    const covered = [];
    for (const line of text.split('\n')) {
      const shown = line.match(/^b(\d+)\|/);
      if (shown) { covered.push(Number(shown[1])); continue; }
      const [, first, last = first, count] = line.match(/^…\(b(\d+)(?:–b(\d+))? 省略 (\d+) 块\)…$/);
      assert.equal(Number(count), Number(last) - Number(first) + 1);
      for (let id = Number(first); id <= Number(last); id++) {
        assert.ok(!ids.includes('b' + id));
        covered.push(id);
      }
    }
    assert.deepEqual(covered, Array.from({ length: prose.length + 3 }, (_, id) => id));
  }
});

test('recovers the geometry of an empty section from its unique PDF heading line', () => {
  const item = (str, y, h, bold = false) => ({ str, x: 45, y, h, w: str.length * 5, bold });
  const parsed = parseWithReflowGeometry([{ width: 600, height: 800, items: [
    item('A Synthetic Study of Document Parsing', 85, 24, true),
    item('Abstract: This abstract precedes the body.', 145, 10),
    item('INTRODUCTION', 235, 14, true),
    item('Methods', 270, 12, true),
    item('Regular prose remains in the Methods section.', 300, 10),
  ] }]);
  const intro = parsed.sections.find(section => section.title === 'Introduction');
  assert.deepEqual(intro.blocks, []);
  assert.deepEqual(intro.heading, { page: 0, col: 1, fs: 14, bold: true, text: 'INTRODUCTION' });
  assert.match(skeleton(parsed).text, /\|h1\|pg1\|c1\|14\|b1\|"INTRODUCTION"/);
});

test('replays previously stored PDF-front IDs while recovering the original title', () => {
  const paper = {
    title: '', authors: '', abstract: 'Catalog abstract',
    reflowOriginal: { title: 'Catalog title', abstract: 'Catalog abstract' },
    pdfFront: { title: 'PDF masthead' },
    sections: [section('s1', 'Results', [para('Spurious body line'), para('Real prose')])],
  };
  const view = assistedReflow(rawReflow(paper), { ops: { drop: ['b0', 'b2'] } });
  assert.equal(view.title, 'Catalog title');
  assert.equal(view.abstract, 'Catalog abstract');
  assert.deepEqual(view.sections[0].blocks.map(block => block.text), ['Real prose']);
});

test('sends full formula evidence, validates math ops and leaves original text intact', () => {
  const inline = 'We recover B → D (*) ℓ ν and x = 3.';
  const evidence = 'A'.repeat(275) + 'x = y and the rest is beyond the cutoff';
  const paper = { id: 'formula-paper', parseVersion: 7, sections: [section('s1', 'Methods', [
    { ...para('x = y'), type: 'equation' },
    para(inline),
    para(evidence, { mathHint: true }),
    para('Drop the damaged material.'),
    para('Ordinary unchanged paragraph.'),
    para('X = Y', { mathHint: true }),
  ])] };
  const before = structuredClone(paper);
  const sketch = skeleton(paper);
  assert.match(sketch.text, /b1\|eq\|.*"x = y"/u);
  const hintRow = sketch.text.split('\n').find(row => row.startsWith('b3|'));
  assert.ok(hintRow.endsWith('|mathHint'));
  assert.equal(JSON.parse(hintRow.split('|').at(-2)).length, 280);
  assert.doesNotMatch(hintRow, /and the rest/u);
  assert.match(buildPrompt(sketch)[0].content, /Never guess/u);
  assert.equal(ASSIST_VERSION, 2);
  assert.equal(ASSIST_MAX_TOKENS, 900);
  assert.equal(assistKey(paper), 'formula-paper:7:2');
  assert.deepEqual(parseOps('{"math":[["b1","x=y"]]}', sketch.ids).math, [['b1', 'x=y']]);

  const outcome = applyOps(paper, { drop: ['b4'], math: [
    ['b1', 'x=y'], ['b1', 'y=x'], ['b2', 'B → D (*) ℓ ν', '\\bar{B}\\to D^{(*)}\\ell\\bar\\nu'],
    ['b2', 'D (*)', 'D^*'], ['b2', 'We recover', '\\frac{'], ['b2', 'not in the PDF', 'z'],
    ['b2', 'x=3'], ['b3', 'X=Y'], ['b4', 'Drop the damaged', 'x'], ['b5', 'x'],
    ['b6', 'X=Y'], ['b999', 'x'],
  ] });
  assert.equal(outcome.applied, 4);
  assert.equal(outcome.skipped, 9);
  const [eq, paragraph, overlong, , hinted] = outcome.paper.sections[0].blocks;
  assert.equal(overlong.mathLatex, undefined);
  assert.equal(eq.mathLatex, 'x=y');
  assert.deepEqual(paragraph.mathPatches, [['B → D (*) ℓ ν', '\\bar{B}\\to D^{(*)}\\ell\\bar\\nu']]);
  assert.equal(paragraph.text, inline);
  assert.equal(hinted.mathLatex, 'X=Y');
  assert.deepEqual(paper, before);
});

test('whole-block math rejects prose hints even if the model retypes the block as an equation', () => {
  const prose = 'The collected samples were studied in a series of experiments. The measurements were then compared with previous observations to determine whether the results were reproducible.';
  const shorter = 'The samples in a group were studied under the same conditions.';
  const paper = { sections: [section('s1', 'Methods', [
    para(prose, { mathHint: true }), para(shorter, { mathHint: true }),
  ])] };
  const result = applyOps(paper, { math: [['b1', 'x=y'], ['b2', 'a=b']], retype: [['b1', 'eq']] });
  const blocks = result.paper.sections[0].blocks;
  assert.equal(result.skipped, 2);
  assert.deepEqual(blocks.map(block => block.text), [prose, shorter]);
  assert.ok(blocks.every(block => !block.mathLatex));
});

test('accepts at most 40 inline patches per paper and keeps the rest as source text', () => {
  const blocks = Array.from({ length: 42 }, (_, i) => para('Observed x = ' + i + '.'));
  const paper = { sections: [section('s1', 'Methods', blocks)] };
  const math = blocks.map((_, i) => ['b' + (i + 1), 'x = ' + i, 'x=' + i]);
  const result = applyOps(paper, { math });
  const patched = result.paper.sections[0].blocks;
  assert.equal(result.applied, 40);
  assert.equal(result.skipped, 2);
  assert.equal(patched.filter(block => block.mathPatches).length, 40);
  assert.deepEqual(patched.map(block => block.text), blocks.map(block => block.text));
});

test('cuts at least 15% of the v1 skeleton for both public paper fixtures', async t => {
  const { readFile } = await import('node:fs/promises');
  const { fileURLToPath } = await import('node:url');
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const { extractPages } = await import('../public/core/pdf.js');
  const standardFontDataUrl = fileURLToPath(new URL('../node_modules/pdfjs-dist/standard_fonts/', import.meta.url));
  // Baselines measured with the v1 skeleton at its default budget.
  for (const [filename, v1Chars] of [['acs-omega-4c11390.pdf', 6415], ['arxiv-2606.15837v3.pdf', 20987]]) {
    const data = new Uint8Array(await readFile(new URL('./fixtures/' + filename, import.meta.url)));
    const doc = await getDocument({ data, standardFontDataUrl, isEvalSupported: false }).promise;
    try {
      const paper = parseWithReflowGeometry(await extractPages(doc));
      const v2Chars = skeleton(paper).text.length;
      t.diagnostic(filename + ': ' + v1Chars + ' → ' + v2Chars + ' characters');
      assert.ok(v2Chars <= v1Chars * 0.85);
    } finally {
      await doc.destroy();
    }
  }
});
