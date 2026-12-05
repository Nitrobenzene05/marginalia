import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { parsePaper } from '../public/core/parse.js';
import { extractPages } from '../public/core/pdf.js';
import { skeleton, parseOps, applyOps } from '../public/core/reflow-assist.js';

function privatePaper(filename, check) {
  const fixture = new URL('./private/' + filename, import.meta.url);
  const run = existsSync(fixture) ? test : test.skip;
  run('reflows local ' + filename, async () => {
    const data = new Uint8Array(await readFile(fixture));
    const standardFontDataUrl = fileURLToPath(new URL('../node_modules/pdfjs-dist/standard_fonts/', import.meta.url));
    const doc = await getDocument({ data, standardFontDataUrl, isEvalSupported: false }).promise;
    try {
      const result = parsePaper(await extractPages(doc));
      check(result, result.sections.flatMap(section => section.blocks));
    } finally {
      await doc.destroy();
    }
  });
}

privatePaper('urabe-jacs.pdf', (result, blocks) => {
  assert.ok(result.abstract.startsWith('Predicting the reactivity'), 'abstract start');
  assert.ok(result.abstract.endsWith('tetrahydropyridazine.'), 'abstract ending');
  const titles = result.outline.map(heading => heading.title);
  for (const title of ['Introduction', 'Results and Discussion', 'Conclusions']) {
    assert.ok(titles.includes(title), title);
  }
  assert.ok(!titles.includes('Preamble'), 'abstract and Introduction have their own places');
  assert.ok(titles.every(title => !/^[a-z]/.test(title) && !/\b(?:by|of)$/i.test(title)),
    'no prose fragment in the outline');

  const text = JSON.stringify(result);
  for (const fragment of ['eDect', 'diDerence', 'scaDold', 'effciently', 'aDects', 'aDording', 'synthesisofageliferin']) {
    assert.ok(!text.includes(fragment), 'damaged text: ' + fragment);
  }
  for (const fragment of ['the total synthesis of ageliferin', 'completed the total synthesis of ageliferin',
    'complex molecule synthesis', 'six-membered', 'ACCeL-based']) {
    assert.ok(text.includes(fragment), 'preserved text: ' + fragment);
  }
  assert.ok(blocks.some(block => block.type === 'equation' &&
    /θC8\s*−N−N‑C8′/u.test(block.text)), 'aligned math fragments stay together');
  const credits = blocks.filter(block => /created by the author/.test(block.text ?? ''));
  assert.ok(credits.length >= 2);
  assert.ok(credits.every(block => block.type === 'caption'), 'credits stay in captions');
  for (const label of ['Figure 2', 'Figure 3']) {
    const index = blocks.findIndex(block => block.type === 'caption' && block.label === label);
    assert.ok(index > 0 && credits.includes(blocks[index]), label + ' credit');
    assert.equal(blocks[index - 1].figure?.id, blocks[index].figureId);
  }
  assert.ok(!blocks.some(block => block.figure?.id === 'p0-f1'), 'TOC image is omitted from prose');
  for (const fragment of ['Substrates. To achieve', 'Reaction Scheme as Input.']) {
    assert.ok(blocks.some(block => block.type === 'p' && block.text.includes(fragment)),
      'one paragraph contains ' + fragment);
  }
});

privatePaper('tachibana.pdf', (result, blocks) => {
  assert.ok(result.abstract.startsWith('Fluorogenic probes are essential tools'), 'unlabeled abstract');
  assert.ok(blocks.filter(block => block.type === 'equation').every(block => !/[¼ðÞ]/u.test(block.text)),
    'legacy math operators are decoded');
  const text = JSON.stringify(result);
  assert.ok(text.includes('real-time imaging') && !text.includes('real-timeimaging'), 'word space');
  assert.ok(text.includes('calculation-based'), 'compound hyphen');
  assert.ok(!result.outline.some(({ title }) => /^Amtmr$/i.test(title)));
  const paragraphs = blocks.filter(block => block.type === 'p');
  assert.ok(paragraphs.filter(block => block.text.split(/\s+/).length <= 2).length <= 5,
    'at most five tiny paragraphs');
  assert.ok(paragraphs.some(block => block.text.includes('We first examined the correlation')),
    'the sentence stays in one paragraph in reading order');
  const figureOne = blocks.find(block => block.type === 'caption' && block.label === 'Figure 1');
  assert.ok(figureOne?.text.includes('fluorescence intensity of HMTMR.'), 'Figure 1 caption tail');
  const table = blocks.findIndex(block => block.type === 'caption' && block.label === 'Table 1');
  assert.ok(table > 0 && blocks[table - 1].figure?.label === 'Table 1', 'one crop before the table caption');
  assert.ok(blocks.some(block => block.type === 'caption' && block.label === 'Table 2' &&
    block.text.endsWith('moiety.')), 'multi-line table title stays outside the crop');
  assert.ok(blocks.some(block => block.type === 'equation' &&
    block.text.includes('KaOH') && block.text.includes('KaNH')), 'formula fragments share an equation block');
});

privatePaper('chemlett-2005-454.pdf', (result, blocks) => {
  assert.ok(result.abstract.startsWith('The discovery of new natural products'), 'abstract start');
  assert.match(result.abstract, /antiosteoporotic drugs/);
  assert.doesNotMatch(result.abstract, /imine, have been/);
  for (const title of ['Introduction', 'Macrocyclic Iminium Shellfish Poisons (Pinnatoxins)',
    'Other Macrocyclic Iminium Toxins Related to Pinnatoxins']) {
    assert.ok(result.outline.some(heading => heading.title === title && heading.level === 1), title);
  }
  const text = JSON.stringify(result);
  assert.doesNotMatch(text, /[\uE000-\uF8FF]|Ca2þ/u);
  assert.match(text, /Ca2\+/u);
  const paragraphs = blocks.filter(block => block.type === 'p');
  assert.ok(paragraphs.every(block => !/E-mail|Research Center for Materials Science/.test(block.text)));
  assert.ok(paragraphs.filter(block => block.text.split(/\s+/).length <= 3).length <= 5);
  const figure = blocks.find(block => block.type === 'figure' && block.figure.label === 'Figure 1')?.figure;
  assert.ok(figure?.page === 1 && figure.bbox[1] < 137 && figure.bbox[1] + figure.bbox[3] > 348 &&
    figure.bbox[0] + figure.bbox[2] > 270, 'Figure 1 includes the upper and right-hand structures');
});


const bodyBlocks = paper => paper.sections.flatMap(({ blocks }) => blocks);
const hasContact = block => /\bDepartment\b|Correspondence|@[\w.-]+\.[a-z]{2,}/i.test(block.text ?? '');

privatePaper('veratridine-cpb.pdf', (result, blocks) => {
  const preamble = result.sections.find(({ id }) => id === 's0');
  assert.ok(preamble, 'unlabelled abstract is available as a block');
  assert.ok(preamble.blocks.every(block => !hasContact(block)));
  const experimental = result.sections.find(({ title }) => title === 'Experimental');
  assert.ok(experimental.blocks.filter(block => block.type === 'p').length < 61, 'fewer broken Experimental paragraphs than v5');
  assert.ok(experimental.blocks.some(block => /2\.4 CV, 2–23%/.test(block.text ?? '')), 'CV continuation joins its preceding line');

  const ops = parseOps({
    title: ['b0'], authors: ['b1'], abstract: ['b3'],
    merge: [['b12', 'b17'], ['b23', 'b22']],
  }, skeleton(result).ids);
  const { paper, applied, skipped } = applyOps(result, ops);
  assert.equal(skipped, 0);
  assert.equal(applied, 5);
  assert.equal(paper.title, 'Synthesis of the Tricyclic ABC-Ring System of Veratridine');
  assert.match(paper.abstract, /^Veratridine is a neurotoxic compound/);
  const body = bodyBlocks(paper);
  assert.ok(body.some(block => block.type === 'p' && block.text.includes('nuclear Overhauser effect spectroscopy')));
  assert.ok(body.some(block => block.type === 'caption' && /^Chart 2\.\s+Reagents and Conditions/.test(block.text)));
  assert.ok(body.every(block => !hasContact(block)));
  assert.ok(blocks.some(block => /^Overhauser effect/.test(block.text ?? '')), 'original paragraphs are intact');
});

privatePaper('dental-bombyx.pdf', (result, blocks) => {
  assert.match(result.abstract, /^Background: Silk from Bombyx mori/);
  for (const label of ['Purpose:', 'Methods:', 'Results:', 'Conclusion:']) {
    assert.ok(result.abstract.includes(label), label + ' is preserved');
  }
  const ops = parseOps({
    title: ['b6'], authors: ['b7'], abstract: ['b1'],
    drop: ['b0', 'b3', 'b4', 'b5', 'b40', 'b41', 'b42', 'b43', 'b44', 'b45'],
    retype: [['b28', 'table'], ['b29', 'table'], ['b30', 'table'], ['b31', 'table'], ['b32', 'table'],
      ['b33', 'table'], ['b34', 'table'], ['b35', 'table'], ['b36', 'table'], ['b37', 'table']],
  }, skeleton(result).ids);
  const { paper, applied, skipped } = applyOps(result, ops);
  assert.equal(skipped, 0);
  assert.equal(applied, 23);
  assert.match(paper.title, /^Potential of Bombyx mori fibroin peptide as an inhibitor of BMP2 and TGFB1/);
  assert.match(paper.authors, /^Sartika Puspita/);
  assert.match(paper.abstract, /^Background: Silk from Bombyx mori/);
  assert.ok(!paper.outline.some(({ title }) => /ag[sga]{10,}|Sartika Puspita/i.test(title)));
  const body = bodyBlocks(paper);
  assert.ok(body.every(block => !hasContact(block)));
  assert.ok(body.every(block => !/^(?:HC4|Low|0\.212)$/.test(block.text ?? '')));
  assert.ok(body.some(block => block.type === 'p' && block.text.startsWith('was also performed.')));
  assert.ok(body.some(block => block.figure?.label === 'Table 3' && block.tableText?.includes('0.212')));
  assert.ok(blocks.some(block => block.text === 'HC4'), 'table cells remain available in the raw parse');
});

