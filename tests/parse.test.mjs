import assert from 'node:assert/strict';
import test from 'node:test';
import { dehyphenate, paperLines, parsePaper, readingGroups } from '../public/core/parse.js';
import { findFigures } from '../public/core/figures.js';

const WIDTH = 600;
const HEIGHT = 800;

function item(str, y, options = {}) {
  const { x = 45, h = 10, w = Math.min(str.length * h * 0.48, WIDTH - x - 45),
    bold = false, font = bold ? 'Fixture-Bold' : 'Fixture-Regular' } = options;
  return { str, x, y, w, h, font, bold };
}

function page(...items) {
  return { width: WIDTH, height: HEIGHT, items };
}

function paper(...items) {
  return parsePaper([page(
    item('A Synthetic Study of Document Parsing', 85, { h: 24, bold: true }),
    ...items,
  )]);
}

const originalBlock = ({ page, col, fs, bold, sectionHeading, endPage, endCol, ...block }) => block;
function blocksOf(result, index = 0) {
  return result.sections[index].blocks;
}

test('returns the complete empty result for no pages or pages without text', () => {
  const empty = {
    title: '', authors: '', abstract: '', keywords: [], outline: [], sections: [],
    references: [], stats: { pages: 0, words: 0 },
  };
  assert.deepEqual(parsePaper([]), empty);
  assert.deepEqual(parsePaper([page()]), { ...empty, stats: { pages: 1, words: 0 } });
});

test('assembles unordered fragments within half a font size and inserts only the required spaces', () => {
  const result = parsePaper([page(
    item('results.', 120.1, { x: 113, w: 38 }),
    item('lied', 121, { x: 61, w: 18 }),
    item('Introduction', 100),
    item('App', 120, { w: 16 }),
    item('the', 124.9, { x: 90, w: 14 }),
    item('Next line adds detail.', 125, { x: 45 }),
  )]);
  assert.deepEqual(blocksOf(result).map(originalBlock), [{ type: 'p', text: 'Applied the results. Next line adds detail.' }]);
  const [{ page: pageIndex, col, fs, bold }] = blocksOf(result);
  assert.deepEqual({ page: pageIndex, col, fs, bold }, { page: 0, col: 1, fs: 10, bold: false });
  assert.equal(result.title, '');
});

test('keeps nonadjacent fragments on a shared baseline separate', () => {
  const result = paper(
    item('Results', 140),
    item('Fig. 2: A separate panel.', 160, { x: 327, w: 114 }),
    item('Normal body text.', 160, { x: 45, w: 94 }),
  );
  assert.deepEqual(blocksOf(result).map(originalBlock), [
    { type: 'p', text: 'Normal body text.' },
    { type: 'caption', text: 'Fig. 2: A separate panel.', label: 'Figure 2' },
  ]);
});

function columnRows(label, x, start, count = 5, width = 210) {
  return Array.from({ length: count }, (_, index) =>
    item(label + ' line ' + (index + 1), start + index * 12, { x, w: width }));
}

test('reads two aligned columns left to right beneath spanning front matter', () => {
  const result = parsePaper([page(
    ...columnRows('east', 330, 226),
    item('Abstract: The spanning abstract stays above both columns.', 160, { x: 85, w: 415 }),
    item('A Title That Spans Both Columns', 80, { x: 55, w: 485, h: 24 }),
    ...columnRows('west', 45, 226),
    item('Marie Curie', 125, { x: 340 }),
    item('Introduction', 207, { x: 45 }),
  )]);
  assert.equal(result.authors, 'Marie Curie');
  assert.equal(result.abstract, 'The spanning abstract stays above both columns.');
  assert.equal(blocksOf(result)[0].text,
    'west line 1 west line 2 west line 3 west line 4 west line 5 east line 1 east line 2 east line 3 east line 4 east line 5');
});

test('retains y order when either column has fewer than five lines', () => {
  const result = parsePaper([page(
    item('Introduction', 161),
    ...columnRows('west', 45, 180, 5),
    ...columnRows('east', 330, 181, 4),
  )]);
  const text = blocksOf(result).map(block => block.text).join(' ');
  assert.ok(text.indexOf('east line 1') < text.indexOf('west line 2'));
});

test('requires both column boundaries to fit the page proportions', () => {
  const result = parsePaper([page(
    item('Introduction', 160),
    ...columnRows('broad west', 45, 180, 5, 295),
    ...columnRows('far east', 368, 181, 5, 180),
  )]);
  const text = blocksOf(result).map(block => block.text).join(' ');
  assert.ok(text.indexOf('far east line 1') < text.indexOf('broad west line 2'));
});

test('removes repeated edge lines after normalizing numbers and removes pure page numbers', () => {
  const parsed = parsePaper([
    page(item('Journal Issue 17', 26), item('Print copy 2023', 776), item('1', 793),
      item('Introduction', 100), item('A paragraph on page one.', 130)),
    page(item('Journal Issue 18', 29), item('Print copy 2024', 776), item('2', 793),
      item('A paragraph on page two.', 160), item('Science Note 3', 200)),
    page(item('Science Note 3', 34), item('Print copy 2025', 776), item('3', 793),
      item('A paragraph on page three.', 160)),
    page(item('Unrepeated edge note.', 29), item('Editorial copy.', 751), item('4', 793),
      item('A paragraph on page four.', 100)),
  ]);
  const text = JSON.stringify(parsed);
  assert.doesNotMatch(text, /Journal Issue|Print copy|"(?:1|2|3|4)"/);
  assert.match(text, /Unrepeated edge note/);
  assert.match(text, /Editorial copy/);
  assert.equal(text.match(/Science Note 3/g).length, 2);
  assert.equal(parsed.stats.pages, 4);
});

test('counts margin repetitions by distinct page and same y position', () => {
  const result = parsePaper([
    page(item('Introduction', 100), item('Margin note.', 16), item('Margin note.', 17, { x: 350 }),
      item('Footer label.', 745)),
    page(item('Footer label.', 780), item('Body prose continues.', 125)),
  ]);
  const text = JSON.stringify(result);
  assert.equal(text.match(/Margin note\./g).length, 2);
  assert.equal(text.match(/Footer label\./g).length, 2);
});

test('splits paragraphs on larger leading, a new indent or a short sentence-ending line', () => {
  const result = paper(
    item('Introduction', 140),
    item('This is the first long line', 160, { w: 470 }),
    item('and its continuation', 172, { w: 465 }),
    item('A larger gap starts a new paragraph', 190, { w: 466 }),
    item('A new indent also starts a paragraph', 202, { x: 56, w: 450 }),
    item('This last line is short.', 214, { w: 120 }),
    item('The next paragraph has a long first line', 226, { w: 465 }),
  );
  assert.deepEqual(blocksOf(result).map(block => block.text), [
    'This is the first long line and its continuation',
    'A larger gap starts a new paragraph',
    'A new indent also starts a paragraph This last line is short.',
    'The next paragraph has a long first line',
  ]);
});

test('joins wrapped hyphens by the case of the next character', () => {
  assert.equal(dehyphenate('an algo-  ', '  rithm'), 'an algorithm');
  assert.equal(dehyphenate('input-', 'Output'), 'input-Output');
  assert.equal(dehyphenate('IL-', '2 receptor'), 'IL-2 receptor');
  assert.equal(dehyphenate('well formed', 'text'), 'well formed text');
  assert.equal(dehyphenate('inter-', 'échange'), 'interéchange');
  const result = paper(item('Methods', 140), item('We use an algo-', 160), item('rithm that works.', 172));
  assert.equal(blocksOf(result)[0].text, 'We use an algorithm that works.');
});

test('recognizes three Arabic numbering levels and retains the original number', () => {
  const result = paper(
    item('3. Method', 140), item('We evaluate the inputs.', 160),
    item('3.2 Training', 184), item('The model learns a mapping.', 205),
    item('3.2.1. Loss', 230), item('The objective uses these data.', 248),
  );
  assert.deepEqual(result.outline, [
    { id: 's1', level: 1, number: '3.', title: 'Method' },
    { id: 's2', level: 2, number: '3.2', title: 'Training' },
    { id: 's3', level: 3, number: '3.2.1.', title: 'Loss' },
  ]);
  assert.deepEqual(result.sections.map(({ blocks, ...entry }) => entry), result.outline);
});

test('handles Roman chapters and lettered subsections in their chapter context', () => {
  const result = paper(
    item('I. Introduction', 140), item('Literature is reviewed.', 160),
    item('A. Prior Models', 184), item('Prior models are assessed.', 204),
    item('B. Open Problems', 228), item('We identify gaps.', 248),
    item('II. Experiments', 272), item('We test the approach.', 292),
    item('3 Results', 316), item('A. This prose is outside the Roman chapter.', 336),
  );
  assert.deepEqual(result.outline.map(({ number, level }) => [number, level]),
    [['I.', 1], ['A.', 2], ['B.', 2], ['II.', 1], ['3', 1]]);
});

test('recognizes known headings, a short bold heading and a heading at 115 percent of body size', () => {
  const result = paper(
    item('iNtRoDuCtIoN', 140), item('This is ordinary prose.', 160),
    item('Evaluation Protocol', 184, { h: 11.5 }), item('We describe the protocol.', 204),
    item('Model Ablations', 228, { bold: true }), item('We report the ablations.', 248),
    item('Bold prose with enough words to exceed the heading limit and stay here', 260, { bold: true }),
    item('acknowledgments', 284), item('We thank our collaborators.', 304),
    item('Conclusion', 328), item('We finish the paper.', 348),
  );
  assert.deepEqual(result.outline.map(entry => entry.title),
    ['iNtRoDuCtIoN', 'Evaluation Protocol', 'Model Ablations', 'acknowledgments', 'Conclusion']);
});

test('rejects numeric table rows, figure labels, equation numbers, terminal periods and long headings', () => {
  const result = paper(
    item('Introduction', 140), item('1 0.85 0.92', 158, { bold: true }),
    item('Figure 1: A data plot.', 182, { bold: true }),
    item('(3)', 202, { bold: true }),
    item('4 text that ends in a period.', 226, { bold: true }),
    item('5 ' + 'long '.repeat(24).trim(), 250, { bold: true }),
    item('Results', 280),
  );
  assert.deepEqual(result.outline.map(entry => entry.title), ['Introduction', 'Results']);
  assert.deepEqual(blocksOf(result).map(block => block.type), ['p', 'caption', 'equation', 'p', 'p']);
});

test('joins the largest consecutive title lines and keeps only author names without footnotes', () => {
  const result = parsePaper([page(
    item('Reconstructing Reading Order', 70, { h: 24, bold: true }),
    item('from Portable Documents', 98, { h: 24, bold: true }),
    item('Ada Lovelace¹,²*, Alan Turing2†', 133),
    item('Marie Curie‡', 147),
    item('{ada,alan}@example.edu', 161),
    item('Department of Computing, Example University', 175),
    item('Abstract—We restore reading order.', 205),
    item('1 Introduction', 260),
    item('We define the task.', 277),
  )]);
  assert.equal(result.title, 'Reconstructing Reading Order from Portable Documents');
  assert.equal(result.authors, 'Ada Lovelace, Alan Turing, Marie Curie');
  assert.equal(result.abstract, 'We restore reading order.');
});

test('limits collected authors to 300 characters', () => {
  const name = 'Ada Lovelace, Alan Turing, Marie Curie, Grace Hopper';
  const authors = Array.from({ length: 9 }, (_, index) => item(name, 125 + index * 12));
  const result = paper(...authors, item('Abstract. A short abstract.', 248), item('Introduction', 280));
  assert.equal(result.authors.length, 300);
});

test('separates both standalone and inline abstracts from the outline and body', () => {
  for (const label of ['Abstract', 'Abstract—', 'Abstract.', 'Abstract:']) {
    const inline = label === 'Abstract' ? label : label + ' We propose a new algo-';
    const content = label === 'Abstract' ? [item('We propose a new algo-', 152)] : [];
    const result = paper(item(inline, 140), ...content, item('rithm for sorting.', 164),
      item('1 Introduction', 200), item('This is ordinary body text.', 219));
    assert.equal(result.abstract, 'We propose a new algorithm for sorting.');
    assert.deepEqual(result.outline.map(entry => entry.title), ['Introduction']);
    assert.equal(result.stats.words, 5);
  }
});

test('extracts keyword spellings and delimiters without including them in body word counts', () => {
  for (const label of ['Keywords:', 'Index Terms—', 'Key words.']) {
    const result = paper(
      item('Abstract. We study documents.', 145),
      item(label + ' parsing, reading order;', 173),
      item('PDF·layout—reflow.', 185),
      item('1 Introduction', 217),
      item('We test the method.', 235),
    );
    assert.deepEqual(result.keywords, ['parsing', 'reading order', 'PDF', 'layout', 'reflow']);
    assert.equal(result.stats.words, 4);
    assert.equal(result.abstract, 'We study documents.');
  }
});

test('keeps unheaded body after the abstract and keyword area in a preamble', () => {
  const result = paper(
    item('Abstract: We study parsing.', 140),
    item('Keywords: reflow, reading order.', 165),
    item('This introductory note belongs in the body.', 200),
    item('1 Introduction', 245), item('We describe the problem.', 263),
  );
  assert.deepEqual(result.outline, [
    { id: 's0', level: 1, number: '', title: 'Preamble' },
    { id: 's1', level: 1, number: '1', title: 'Introduction' },
  ]);
  assert.deepEqual(blocksOf(result).map(originalBlock), [{ type: 'p', text: 'This introductory note belongs in the body.' }]);
});

test('classifies Figure, Fig. and Table captions, with wrapped text', () => {
  const result = paper(
    item('Results', 147), item('Figure 1: The first comparison', 170),
    item('across three settings.', 182), item('Fig. 2. A later result.', 207),
    item('Table 3: Measured values.', 230), item('Prose follows the captions.', 262),
  );
  assert.deepEqual(blocksOf(result).map(originalBlock), [
    { type: 'caption', text: 'Figure 1: The first comparison across three settings.', label: 'Figure 1' },
    { type: 'caption', text: 'Fig. 2. A later result.', label: 'Figure 2' },
    { type: 'caption', text: 'Table 3: Measured values.', label: 'Table 3' },
    { type: 'p', text: 'Prose follows the captions.' },
  ]);
});

test('recognizes equations by math density or a terminal number', () => {
  const result = paper(
    item('Methods', 145), item('We discuss α among several coefficients in the model.', 160),
    item('α + β = γ ≤ λ', 183), item('f(x) = x² (12)', 206),
    item('An identity (13)', 229), item('We next derive the bound.', 251),
  );
  assert.deepEqual(blocksOf(result).map(block => block.type), ['p', 'equation', 'equation', 'equation', 'p']);
});

test('joins numbered and author-year references with their hanging continuations', () => {
  const result = paper(
    item('Results', 144), item('The values were compared.', 163),
    item('References', 210),
    item('[1] Chen, H. (2018). A first reference.', 228),
    item('Journal of Documents.', 240, { x: 62 }),
    item('2. Ito, Y. (2020). A second reference.', 256),
    item('Proceedings of Parsing.', 268, { x: 62 }),
    item('Müller, J., 2021. A third reference.', 284),
    item('Oxford, 2022 edition cited in the subtitle.', 296, { x: 62 }),
    item('Smith et al., 2024. A fourth reference.', 312),
  );
  assert.deepEqual(result.references, [
    '[1] Chen, H. (2018). A first reference. Journal of Documents.',
    '2. Ito, Y. (2020). A second reference. Proceedings of Parsing.',
    'Müller, J., 2021. A third reference. Oxford, 2022 edition cited in the subtitle.',
    'Smith et al., 2024. A fourth reference.',
  ]);
  assert.deepEqual(result.outline.map(entry => entry.title), ['Results']);
});

test('resumes body after Bibliography at an appendix and keeps its numbered subheadings', () => {
  const result = paper(
    item('Methods', 140), item('A regular body paragraph.', 160),
    item('Bibliography', 190), item('[1] Name. A cited work.', 210),
    item('Appendix A', 253), item('Additional material follows here.', 271),
    item('A.1 Proofs', 304), item('Here we prove our claim.', 323),
    item('A.1.1 Extra Lemmas', 350), item('This is a supplemental paragraph.', 370),
    item('Appendix B: Details', 395), item('This section gives details.', 415),
  );
  assert.deepEqual(result.outline.map(({ number, level, title }) => [number, level, title]), [
    ['', 1, 'Methods'], ['A', 1, 'Appendix'], ['A.1', 2, 'Proofs'],
    ['A.1.1', 3, 'Extra Lemmas'], ['B', 1, 'Details'],
  ]);
  assert.equal(result.references.length, 1);
  assert.equal(blocksOf(result, 2)[0].text, 'Here we prove our claim.');
});

test('does not mutate the input items or change the result on repeated calls', () => {
  const items = Object.freeze([
    Object.freeze(item('A closing sentence.', 105)),
    Object.freeze(item('Conclusion', 80)),
  ]);
  const pages = Object.freeze([Object.freeze({ width: WIDTH, height: HEIGHT, items })]);
  assert.deepEqual(parsePaper(pages), parsePaper(pages));
  assert.equal(items[0].str, 'A closing sentence.');
});

test('keeps a wide figure caption in the body of a two-column page', () => {
  const result = parsePaper([page(
    item('1 Results', 150, { x: 45 }),
    ...columnRows('left', 45, 168),
    ...columnRows('right', 325, 168),
    item('Figure 1: A full-width illustration.', 245, { x: 45, w: 480 }),
  )]);
  assert.equal(result.outline[0].title, 'Results');
  assert.deepEqual(originalBlock(blocksOf(result).find(block => block.type === 'caption')),
    { type: 'caption', text: 'Figure 1: A full-width illustration.', label: 'Figure 1' });
});

test('keeps narrow abstract lines between spanning lines in their original order', () => {
  const result = parsePaper([page(
    item('A Full Width Title', 82, { h: 24, x: 60, w: 450 }),
    item('Abstract:', 120, { x: 170 }),
    item('This is the first abstract line', 135, { x: 65, w: 415 }),
    item('and this is the short middle line', 147, { x: 45, w: 200 }),
    item('before the final abstract line.', 159, { x: 65, w: 415 }),
    item('Introduction', 191),
    ...columnRows('left', 45, 208),
    ...columnRows('right', 325, 208),
  )]);
  assert.equal(result.abstract,
    'This is the first abstract line and this is the short middle line before the final abstract line.');
});

test('counts Latin-script words in body blocks, including captions and hyphenated words', () => {
  const result = paper(
    item('Ada Lovelace', 115), item('Abstract: These words are excluded.', 136),
    item('Introduction', 162),
    item('A naïve case-sensitive parser reads PDF2 and Greek α.', 185),
    item('Fig. 1: An example.', 210),
    item('References', 235),
    item('[1] Reference words are excluded.', 252),
  );
  assert.equal(result.stats.words, 10);
});

test('parses a complete two-page double-column paper end to end', () => {
  const left = 45;
  const right = 325;
  const p1 = page(
    item('Transactions on Document Science 1', 28, { x: left }),
    item('Restoring the Reading Order of Scientific Papers', 78, { x: 55, h: 23, w: 490, bold: true }),
    item('Ada Lovelace¹ and Alan Turing†', 112, { x: 200 }),
    item('Institute of Document Science', 127, { x: 207 }),
    item('Abstract', 150, { x: 265, bold: true }),
    item('We reconstruct the order of text blocks in scientific articles.', 166, { x: 72, w: 440 }),
    item('Our method uses coordinates alone and requires no training.', 178, { x: 72, w: 420 }),
    item('Keywords: reading order; document analysis', 199, { x: 72, w: 390 }),
    item('1 Introduction', 230, { x: left, bold: true }),
    item('Scientific articles often use multiple columns', 248, { x: left, w: 215 }),
    item('and other structures that obscure reading order.', 260, { x: left, w: 220 }),
    item('Extracted lines may arrive in arbitrary order', 281, { x: left, w: 215 }),
    item('and need to be rearranged before displaying text.', 293, { x: left, w: 222 }),
    item('2 Methods', 230, { x: right, bold: true }),
    item('The parser first groups fragments by position', 248, { x: right, w: 215 }),
    item('and uses line starts to detect the columns.', 260, { x: right, w: 215 }),
    item('Then it sorts the lines in each column', 272, { x: right, w: 208 }),
    item('and detects and labels the headings.', 284, { x: right, w: 210 }),
    item('Figure 1: The reconstruction pipeline.', 308, { x: right, w: 204 }),
    item('1', 770, { x: 295 }),
  );
  const p2 = page(
    item('Transactions on Document Science 2', 29, { x: left }),
    item('3 Results', 88, { x: left, bold: true }),
    item('The method recovers the order of both columns', 104, { x: left, w: 215 }),
    item('and preserves the reading sequence in our study.', 116, { x: left, w: 219 }),
    item('Each method stage contributes a different signal', 128, { x: left, w: 214 }),
    item('and these signals are combined across pages.', 140, { x: left, w: 218 }),
    item('The result is suitable for reading in a browser.', 152, { x: left, w: 215 }),
    item('References', 88, { x: right, bold: true }),
    item('[1] Lovelace, A. (1843). Notes on computing.', 104, { x: right, w: 215 }),
    item('In a collected volume of scientific work.', 116, { x: right + 10, w: 200 }),
    item('[2] Turing, A. (1950). Computing machinery.', 132, { x: right, w: 213 }),
    item('An article in a journal of philosophy.', 144, { x: right + 10, w: 186 }),
    item('Academic press, London.', 156, { x: right + 10 }),
    item('2', 770, { x: 295 }),
  );
  p1.items.reverse();
  p2.items.reverse();
  const result = parsePaper([p1, p2]);
  assert.equal(result.title, 'Restoring the Reading Order of Scientific Papers');
  assert.equal(result.authors, 'Ada Lovelace and Alan Turing');
  assert.equal(result.abstract,
    'We reconstruct the order of text blocks in scientific articles. Our method uses coordinates alone and requires no training.');
  assert.deepEqual(result.keywords, ['reading order', 'document analysis']);
  assert.equal(result.outline.length, 3);
  assert.deepEqual(result.outline.map(entry => entry.title), ['Introduction', 'Methods', 'Results']);
  assert.deepEqual(result.sections.map(({ blocks, ...entry }) => entry), result.outline);
  assert.equal(result.references.length, 2);
  assert.match(result.references[1], /Academic press, London\.$/);
  assert.deepEqual(originalBlock(result.sections[1].blocks.at(-1)), {
    type: 'caption', text: 'Figure 1: The reconstruction pipeline.', label: 'Figure 1',
  });
  assert.match(result.sections[2].blocks[0].text, /^The method recovers/);
  assert.equal(result.stats.pages, 2);
  assert.doesNotMatch(JSON.stringify(result), /Transactions on Document Science/);
});

test('table rows and sentence fragments that start with numbers are not headings', () => {
  const mk = (str, y, h = 10) => ({ str, x: 72, y, w: str.length * 5, h, font: 'Times', bold: false });
  const page = { width: 612, height: 792, items: [
    mk('1 Introduction', 100, 12),
    mk('Body text that is long enough to be a paragraph line in this paper.', 120),
    mk('2.3· 1019 1.4 · 1020', 140),
    mk('0.1 100K 4.92', 155),
    mk('2014 English-French dataset consisting of 36M sentences and split tokens into a 32000 word-piece', 170),
    mk('2 Method', 200, 12),
    mk('More body text that keeps going for a while in the method section.', 220),
  ] };
  const out = parsePaper([page]);
  assert.deepEqual(out.outline.map(o => o.title), ['Introduction', 'Method']);
});

test('filters ACS publication furniture and normalizes uppercase section headings', () => {
  const result = paper(
    item('Journal of the American Chemical Society', 24),
    item('pubs.acs.org/JACS', 36),
    item('Article', 49),
    item('Cite This: J. Am. Chem. Soc. 2025, 147, 2501–2509', 119),
    item('Read Online', 132),
    item('ACCESS | Metrics & More | Article Recommendations', 144),
    item('ABSTRACT: We study a reaction pathway', 169),
    item('that gives two distinct products.', 181),
    item('Received: May 28, 2025 Revised: June 9, 2025', 190, { x: 326, h: 8 }),
    item('Accepted June 10, 2025', 199, { x: 326, h: 8 }),
    item('Published: June 12, 2025', 208, { x: 326, h: 8 }),
    item('■ INTRODUCTION', 230),
    item('The reaction had a practical application.', 252, { w: 300 }),
    item('● RESULTS AND DISCUSSION', 276),
    item('The two products were isolated.', 298, { w: 270 }),
    item('CONCLUSIONS', 325),
    item('The reaction gave an unambiguous outcome.', 347),
    item('▪ ASSOCIATED CONTENT', 370),
    item('Supporting data accompany the article.', 391),
    item('■ AUTHOR INFORMATION', 421),
    item('Correspondence goes to the authors.', 447),
    item('■ ACKNOWLEDGMENTS', 478),
    item('The authors acknowledge support.', 500),
    item('■ REFERENCES', 526),
    item('[1] An example reference.', 548),
    item('Downloaded via UNIVERSITY on June 12, 2025.', 724),
    item('© 2025 American Chemical Society', 748),
    item('https://doi.org/10.1021/example', 762),
    item('J. Am. Chem. Soc. 2025, 147, 2501–2509', 774),
  );
  assert.equal(result.abstract, 'We study a reaction pathway that gives two distinct products.');
  assert.deepEqual(result.outline.map(({ title }) => title),
    ['Introduction', 'Results and Discussion', 'Conclusions', 'Associated Content', 'Author Information', 'Acknowledgments']);
  assert.deepEqual(result.references, ['[1] An example reference.']);
  assert.doesNotMatch(JSON.stringify(result), /(?:Received|Revised|Accepted|Published|Cite This|Metrics|Downloaded|doi.org|©)/);
});

test('uses size and font changes and links only plausible across-page continuations', () => {
  const result = parsePaper([
    page(item('Introduction', 70),
      item('A complete statement ends here!”', 725, { w: 420 })),
    page(item('a lower-case label starts a different paragraph here', 70, { w: 420 }),
      { ...item('The font changes for this paragraph!', 82, { w: 420 }), font: 'Other-Regular' },
      { ...item('The size changes for a new paragraph', 94, { h: 13, w: 420 }), font: 'Other-Regular' },
      item('The long paragraph continues onto the next page', 725, { w: 420 })),
    page(item('with the remainder of the same sentence.', 70, { w: 420 }),
      item('Next topic starts with a capital', 725, { w: 420 })),
    page(item('Capitalized text opens another paragraph.', 70, { w: 420 })),
  ]);
  assert.deepEqual(blocksOf(result).map(block => block.text), [
    'A complete statement ends here!”',
    'a lower-case label starts a different paragraph here',
    'The font changes for this paragraph!',
    'The size changes for a new paragraph',
    'The long paragraph continues onto the next page with the remainder of the same sentence.',
    'Next topic starts with a capital',
    'Capitalized text opens another paragraph.',
  ]);
});

test('places labeled and unlabeled figures and discards interior text items', () => {
  const data = page(
    item('Introduction', 90),
    item('A paragraph before the two illustrations.', 115),
    item('axis label', 165, { x: 60, h: 8 }),
    item('Scheme 2. The proposed process', 258),
    item('in the diagram.', 269),
    item('This is the next body paragraph.', 281, { h: 12 }),
    item('atom label', 338, { x: 72, h: 8 }),
    item('Chart 3. Other values.', 428, { x: 330 }),
    item('Fig. 4 More measurements.', 463),
  );
  const scheme = { id: 'p0-f1', page: 0, bbox: [45, 145, 200, 100], label: 'Scheme 2' };
  const unlabeled = { id: 'p0-f2', page: 0, bbox: [45, 307, 195, 105], label: null };
  data.figures = [{ ...scheme, caption: 'The proposed process' }, { ...unlabeled, caption: null }];
  assert.deepEqual(blocksOf(parsePaper([data])).map(originalBlock), [
    { type: 'p', text: 'A paragraph before the two illustrations.' },
    { type: 'figure', figure: scheme },
    { type: 'caption', text: 'Scheme 2. The proposed process in the diagram.', label: 'Scheme 2', figureId: scheme.id },
    { type: 'p', text: 'This is the next body paragraph.' },
    { type: 'figure', figure: unlabeled },
    { type: 'caption', text: 'Chart 3. Other values.', label: 'Chart 3' },
    { type: 'caption', text: 'Fig. 4 More measurements.', label: 'Figure 4' },
  ]);
});

test('keeps ACS section symbols with their uppercase heading and out of the preceding line', () => {
  const result = paper(
    item('Abstract: An overview starts on this line', 120),
    item('and ends right here.', 132),
    item('-', 146.8, { h: 32, w: 10 }),
    item('INTRODUCTION', 160, { x: 62, h: 10.5, bold: true }),
    item('The experiment gave a clear result.', 182),
    item('▪', 208, { w: 9 }),
    item('FUTURE DIRECTIONS', 208, { x: 61 }),
    item('We plan to test more samples.', 228),
  );
  assert.equal(result.abstract, 'An overview starts on this line and ends right here.');
  assert.deepEqual(result.outline.map(({ title }) => title), ['Introduction', 'Future Directions']);
  assert.equal(blocksOf(result)[0].text, 'The experiment gave a clear result.');
});

test('keeps bold compound numbers with lowercase, unfinished, or run-in prose', () => {
  const result = paper(
    item('1 Introduction', 110),
    item('The reaction in this example was described with compound', 130, { w: 300 }),
    item('10', 142, { w: 10, bold: true }),
    item('Proposed operating conditions', 142, { x: 58 }),
    item('11 The sample was prepared by', 154, { bold: true }),
    item('12 gave the isolated product.', 166, { bold: true }),
    item('2 Methods', 199),
    item('We recorded the results.', 220),
  );
  assert.deepEqual(result.outline.map(({ title }) => title), ['Introduction', 'Methods']);
  const prose = blocksOf(result).map(({ text }) => text).join(' ');
  assert.match(prose, /10 Proposed operating conditions 11 The sample was prepared by 12 gave/);
});

test('continues a paragraph across columns, a figure caption and a page break', () => {
  const left = Array.from({ length: 5 }, (_, i) =>
    item('The protocol was tested on a separate sample.', 110 + 12 * i, { w: 222 }));
  const right = Array.from({ length: 4 }, (_, i) =>
    item('The analysis also found measurable changes', 165 + 12 * i, { x: 325, w: 222 }));
  const first = page(
    item('Introduction', 92),
    ...left,
    item('The treatment affects the cell', 172, { w: 216 }),
    item('Figure 1. A pilot measurement.', 126, { x: 325, h: 8, w: 183 }),
    item('membrane, causing secondary effects.', 153, { x: 325, w: 205 }),
    ...right,
  );
  const figure = { id: 'p0-f1', page: 0, bbox: [325, 55, 222, 62], label: 'Figure 1' };
  first.figures = [figure];
  const result = parsePaper([first, page(
    item('(including the changes in', 65, { w: 190 }),
    item('Ca2+pump activity).3,4) The effect was reversible.', 93, { w: 210 }),
  )]);
  const blocks = blocksOf(result);
  assert.ok(blocks.some(block => block.type === 'p' &&
    block.text.includes('affects the cell membrane, causing secondary effects.')));
  assert.ok(blocks.some(block => block.type === 'p' &&
    block.text.includes('changes (including the changes in Ca2+pump activity).')));
  const caption = blocks.findIndex(block => block.type === 'caption');
  assert.deepEqual(blocks[caption - 1], { type: 'figure', figure });
});

test('repairs repeated internal D and evidenced missing ffi without changing mixed-case words', () => {
  const result = paper(
    item('Introduction', 110),
    item('The eDect and diDerence were determined effciently.', 130),
    item('The affliation matches the affiliation on file.', 150),
    item('McDonald, LeDoux, cDNA, pDNA, and iPhone all retain their spelling.', 170),
  );
  const text = blocksOf(result).map(block => block.text).join(' ');
  assert.match(text, /effect and difference were determined efficiently/);
  assert.match(text, /affiliation matches the affiliation/);
  assert.match(text, /McDonald, LeDoux, cDNA, pDNA, and iPhone/);
  const single = paper(item('Introduction', 110), item('We observed a single eDect.', 130));
  assert.equal(blocksOf(single)[0].text, 'We observed a single eDect.');
});

test('keeps compound hyphens based on suffixes, capitals, digits and document spelling', () => {
  const result = paper(
    item('Introduction', 110),
    item('We exam-', 130),
    item('ined a six-', 142),
    item('membered ring with ACCeL-', 154),
    item('based and calculation-', 166),
    item('based methods, including 3-', 178),
    item('water clusters and spin-', 190),
    item('labeled probes for real-time imaging.', 202),
    item('Spin-labeled probes appear elsewhere.', 230),
  );
  assert.equal(blocksOf(result)[0].text,
    'We examined a six-membered ring with ACCeL-based and calculation-based methods, ' +
    'including 3-water clusters and spin-labeled probes for real-time imaging.');
});

test('keeps a left-column abstract out of same-height text across a narrow gutter', () => {
  const result = paper(
    item('Ada Lovelace and Alan Turing', 120, { x: 125, w: 340 }),
    item('Abstract', 153, { x: 52, h: 10, bold: true }),
    item('This compact abstract reports the initial results', 169, { x: 52, h: 9, w: 240 }),
    item('and ends with the practical implications.', 181, { x: 52, h: 9, w: 210 }),
    item('Introduction', 210, { x: 45, bold: true }),
    ...columnRows('West prose', 45, 226, 6, 247),
    item('Other prose starts in the east column.', 169, { x: 303, w: 236 }),
    ...columnRows('East prose', 303, 181, 11, 236),
  );
  assert.equal(result.abstract, 'This compact abstract reports the initial results and ends with the practical implications.');
  assert.ok(blocksOf(result).some(block => block.text.includes('Other prose starts in the east column.')));
  assert.ok(!blocksOf(result).some(block => block.text.includes('compact abstract')));
});

test('decodes legacy math runs and joins decorated heading lines while preserving prose letters', () => {
  const result = paper(
    item('\uE003 Molecular Structures and Their', 138, { h: 13, bold: true, w: 223 }),
    item('Biological Functions', 153, { x: 55, h: 13, bold: true }),
    item('The sample contained Ca2þ and we recorded the Icelandic words þing and bæði.', 180),
    item('Other values were written as ¼ in the source.', 198),
    item('Labels 1 À propos and 3 Äpfel were retained\x02.', 211),
    item('ð NR 2 ¼ NH2Þ À þ Â Ã Ä', 225, { font: 'XYZABC+MathPi' }),
    item('-', 250, { font: 'XYZABC+Dingbats', w: 6 }),
    item('Further Measurements', 250, { x: 54, h: 13, bold: true }),
  );
  assert.deepEqual(result.outline.map(({ title, level }) => [title, level]), [
    ['Molecular Structures and Their Biological Functions', 1],
    ['Further Measurements', 1],
  ]);
  const text = JSON.stringify(result);
  assert.match(text, /Ca2\+.*þing and bæði/);
  assert.match(text, /¼ in the source/);
  assert.match(text, /1 À propos and 3 Äpfel were retained\./);
  assert.ok(!text.includes('\\u0002'));
  assert.match(text, /\( NR 2 = NH2\) − \+ · × ÷/);
  assert.doesNotMatch(text, /[\uE000-\uF8FF]/u);
});

test('keeps a ruled affiliation block out of prose at the same height in another column', () => {
  const result = parsePaper([{
    ...page(
      item('Introduction', 105),
      ...columnRows('West prose', 45, 126, 7, 232),
      ...columnRows('East prose', 315, 126, 7, 234),
      item('Dr. Ada Lovelace', 664, { font: 'Affiliation-Italic' }),
      item('Research Center for Molecular Studies', 676, { font: 'Affiliation-Italic' }),
      item('E-mail: contact@example.org', 688, { font: 'Affiliation-Italic' }),
      item('This measurement belongs to the body.', 688, { x: 315 }),
    ),
    rules: [[45, 655, 280]],
  }]);
  const text = JSON.stringify(result);
  assert.match(text, /This measurement belongs to the body/);
  assert.doesNotMatch(text, /Ada Lovelace|Research Center|E-mail/);
});

test('omits clustered structure labels from prose and preserves labeled and unlabeled figures', async () => {
  const labels = top => [
    item('41Me', top, { x: 95, h: 6 }),
    item('HN', top + 8, { x: 152, h: 6 }),
    item('COO −', top + 16, { x: 225, h: 6 }),
    item('OH O 28 OH', top + 28, { x: 73, h: 6 }),
    item('Me', top + 30, { x: 190, h: 6 }),
    item('O', top + 39, { x: 115, h: 6 }),
    item('N', top + 47, { x: 190, h: 6 }),
    item('NH2', top + 58, { x: 209, h: 6 }),
  ];
  const source = page(
    item('Introduction', 119),
    item('The following diagram presents the structures.', 140),
    ...labels(176),
    item('Figure 1. Structures in the initial experiment.', 254),
    item('These measurements determine the next step.', 282),
    ...labels(330),
    item('The remaining observations are discussed here.', 420),
  );
  const proxy = {
    getViewport: () => ({ width: WIDTH, height: HEIGHT, transform: [1, 0, 0, -1, 0, HEIGHT] }),
    getOperatorList: async () => ({ fnArray: [], argsArray: [] }),
  };
  const figures = await findFigures(proxy, source.items, 0);
  const blocks = blocksOf(parsePaper([{ ...source, figures }]));
  assert.deepEqual(blocks.filter(block => block.type === 'figure').map(block => block.figure.label).sort(),
    ['Figure 1', null]);
  assert.doesNotMatch(blocks.filter(block => block.type === 'p').map(block => block.text).join(' '), /41Me|COO|28 OH/);
  assert.ok(blocks.some(block => block.text === 'The remaining observations are discussed here.'));
});

test('recognizes "References and Notes" and keeps numbered entries out of the outline', () => {
  for (const label of ['References and Notes', 'Notes and References', 'Literature Cited', 'Cited Literature']) {
    const result = paper(
      item('Results', 144), item('The values were compared.', 163),
      item(label, 210),
      item('1 Y. Shimizu, Chem. Rev., 93, 1685 (1993).', 228),
      item('25 K. Yamaguchi, T. Hayama, and T. Tsuji, J. Bone', 246),
    );
    assert.deepEqual(result.outline.map(entry => entry.title), ['Results'], label);
    assert.equal(result.references.length, 2, label);
  }
});

test('keeps Notes and Acknowledgments in the body before References', () => {
  const reference = '[1] A. Author, Journal 10, 123 (2025).';
  const result = paper(
    item('Results', 145),
    item('The values were compared.', 163),
    item('Notes', 200, { bold: true }),
    item('The authors declare no competing interests.', 218),
    item('Acknowledgments', 250),
    item('We thank the reviewers for their comments.', 268),
    item('References', 300),
    item(reference, 318),
  );
  const body = result.sections.flatMap(section => section.blocks).map(block => block.text).join(' ');
  assert.match(body, /declare no competing interests/);
  assert.match(body, /thank the reviewers/);
  assert.deepEqual(result.references, [reference]);
});

test('retains row order in a six-row two-column table within single-column prose', () => {
  const prose = 'This line of the surrounding prose crosses the middle of the page.';
  const body = start => Array.from({ length: 8 }, (_, i) => item(prose, start + i * 12, { w: 485 }));
  const left = columnRows('west cell', 45, 280, 6, 245);
  const right = columnRows('east cell', 311, 280, 6, 220);
  const layout = page(...body(170), ...right, ...left, ...body(375));
  const groups = readingGroups(paperLines(layout, 1));
  assert.equal(groups.length, 1);
  assert.deepEqual(groups[0].filter(line => line.text.includes('cell')).map(line => line.text),
    left.flatMap((item, i) => [item.str, right[i].str]));
});

test('keeps left-column bottom prose beside an email in a right-column reference', () => {
  const body = 'The measured values were 10 and';
  const lines = paperLines(page(
    ...columnRows('West prose', 45, 500, 8),
    ...columnRows('East prose', 315, 500, 8),
    item(body, 670, { x: 45, h: 8, w: 239 }),
    item('12.', 670, { x: 291, h: 8, w: 8 }),
    item('author@example.org (editor), Proceedings (2025).', 670, { x: 307, h: 8, w: 233 }),
  ), 1);
  assert.ok(lines.some(line => line.text.includes(body + ' 12.')));
});

test('uses the closest affiliation rule and retains first-page authors above their affiliation', () => {
  const lines = paperLines({
    ...page(
      item('Ada Lovelace and Alan Turing', 88, { w: 165 }),
      item('Department of Chemical Sciences', 100, { w: 200 }),
      item('A nearby table line remains part of the body.', 635, { w: 235 }),
      item('E-mail: contact@example.org', 675, { w: 125 }),
    ),
    rules: [[45, 123, 270], [45, 115, 270], [45, 628, 270], [45, 665, 270]],
  }, 0).map(line => line.text);
  assert.deepEqual(lines, ['Ada Lovelace and Alan Turing', 'A nearby table line remains part of the body.']);
});

test('marks blocks by math-font character share, private-use glyphs and isolated operators', () => {
  const result = paper(
    item('1. Methods', 140, { h: 13, bold: true }),
    item('We computed', 170, { w: 56 }),
    item('abcdef', 170, { x: 105, w: 27, font: 'ABCDEF+CMMI10' }),
    item('under ordinary conditions.', 170, { x: 137 }),
    item('We confirmed the sampled estimates under ordinary conditions.', 205, { w: 300 }),
    item('x', 205, { x: 350, w: 5, font: 'CMSY10' }),
    item('This block contains an internal \uE125 glyph and ordinary prose.', 240),
    item('The measured labels x = y + z were entered in the form.', 275),
  );
  const blocks = result.sections.flatMap(section => section.blocks);
  assert.equal(blocks.find(block => block.text.includes('We computed')).mathHint, true);
  assert.equal(blocks.find(block => block.text.includes('sampled estimates')).mathHint, undefined);
  assert.equal(blocks.find(block => block.text.includes('internal')).mathHint, true);
  assert.equal(blocks.find(block => block.text.includes('measured labels')).mathHint, true);
});
