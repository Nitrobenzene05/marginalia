import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { cropFigure, findFigures } from '../public/core/figures.js';
import { parsePaper, paperLines, readingGroups } from '../public/core/parse.js';
import { extractPages } from '../public/core/pdf.js';

const viewport = {
  width: 600, height: 800, transform: [1, 0, 0, -1, 0, 800],
  convertToViewportPoint: (x, y) => [x, 800 - y],
};

function pageProxy(operations) {
  return {
    getViewport: () => viewport,
    async getOperatorList() {
      return { fnArray: operations.map(([op]) => OPS[op]), argsArray: operations.map(([, ...args]) => args) };
    },
  };
}

function textItem(str, x, y, w, h = 10) {
  return { str, x, y, w, h, font: 'Test', bold: false };
}

test('maps nested drawing transforms, merges image panels and pairs same-column captions', async () => {
  const page = pageProxy([
    ['save'],
    ['transform', 1, 0, 0, 1, 40, 450],
    ['paintFormXObjectBegin', [1, 0, 0, 1, 10, 0], [0, 0, 200, 120]],
    ['save'],
    ['transform', 90, 0, 0, 120, 0, 0],
    ['paintImageXObject', 'left'],
    ['restore'],
    ['save'],
    ['transform', 90, 0, 0, 120, 96, 0],
    ['paintInlineImageXObject', {}],
    ['restore'],
    ['paintFormXObjectEnd'],
    ['restore'],
    ['save'],
    ['transform', 130, 0, 0, 100, 340, 428],
    ['paintImageMaskXObject', {}],
    ['restore'],
    ['save'],
    ['transform', 180, 0, 0, 42, 30, 750],
    ['paintImageXObject', 'masthead'],
    ['restore'],
    ['save'],
    ['transform', 25, 0, 0, 25, 40, 50],
    ['paintImageXObject', 'icon'],
    ['restore'],
  ]);
  const paragraphs = Array.from({ length: 5 }, (_, i) => [
    textItem('The previous left-column paragraph continues.', 50, 100 + 12 * i, 220),
    textItem('The previous right-column paragraph continues.', 340, 100 + 12 * i, 210),
  ]).flat();
  const items = paragraphs.concat([
    textItem('Figure 1. An illustration', 50, 363, 190),
    textItem('comprising two panels.', 50, 375, 120),
    textItem('Chart 2. A second illustration.', 340, 380, 205),
  ]);
  assert.deepEqual(await findFigures(page, items, 2), [
    { id: 'p2-f1', page: 2, bbox: [50, 230, 186, 120], label: 'Figure 1',
      caption: 'Figure 1. An illustration comprising two panels.' },
    { id: 'p2-f2', page: 2, bbox: [340, 272, 130, 100], label: 'Chart 2',
      caption: 'Chart 2. A second illustration.' },
  ]);
});

test('stops a vector-only illustration at introductory prose and short headings in its column', async () => {
  const items = [
    textItem('The previous prose block describes the experiment.', 50, 150, 225),
    textItem('H', 110, 235, 6, 8),
    textItem('Scheme 1. A vector illustration.', 50, 320, 220),
    textItem('Table 1. Values obtained.', 50, 420, 155),
    textItem('The right column is unrelated prose.', 335, 185, 220),
    ...Array.from({ length: 5 }, (_, i) => [
      textItem('Text below the vector illustration and table.', 50, 454 + 12 * i, 215),
      textItem('Text in a separate column.', 335, 454 + 12 * i, 215),
    ]).flat(),
  ];
  for (const [text, width] of [
    ['It ends here.', 53], ['as shown below:', 60], ['INTRODUCTION', 70],
    ['2.1 Method', 50], ['Title Case Words', 84],
  ]) {
    const heading = textItem(text, 50, 162, width);
    assert.deepEqual(await findFigures(pageProxy([]), [...items, heading], 0), [
      { id: 'p0-f1', page: 0, bbox: [50, 176, 225, 140], label: 'Scheme 1',
        caption: 'Scheme 1. A vector illustration.' },
    ], text);
  }
});

test('uses structural labels below a caption when the gap above has no labels', async () => {
  const items = [
    textItem('The previous paragraph finishes well above the caption.', 50, 120, 245),
    textItem('Scheme 1. Structures used in the comparison.', 50, 240, 232),
    textItem('Me', 86, 269, 12, 7),
    textItem('HN', 120, 279, 12, 7),
    textItem('COO −', 163, 293, 24, 7),
    textItem('OH O 28 OH', 92, 306, 40, 7),
    textItem('The next paragraph begins after the structures.', 50, 360, 243),
  ];
  const [figure, ...other] = await findFigures(pageProxy([]), items, 0);
  assert.deepEqual(other, []);
  assert.equal(figure.label, 'Scheme 1');
  assert.ok(figure.bbox[1] >= 250 && figure.bbox[1] < 269);
  assert.ok(figure.bbox[1] + figure.bbox[3] >= 313 && figure.bbox[1] + figure.bbox[3] < 360);
});

test('extractPages uses a horizontal drawing rule to exclude full-size footnotes', async () => {
  const proxy = pageProxy([['constructPath', [OPS.moveTo, OPS.lineTo], [45, 152, 290, 152], [45, 152, 290, 152]]]);
  proxy.getTextContent = async () => ({
    items: [
      { str: 'The measurement belongs to the body.', transform: [10, 0, 0, 10, 320, 132], width: 220, fontName: 'Main' },
      { str: 'Graduate School of Science', transform: [10, 0, 0, 10, 45, 132], width: 150, fontName: 'Note' },
      { str: 'E-mail: person@example.org', transform: [10, 0, 0, 10, 45, 119], width: 145, fontName: 'Note' },
    ],
  });
  proxy.cleanup = () => {};
  const [page] = await extractPages({ numPages: 1, getPage: async () => proxy });
  assert.deepEqual(page.items.map(item => item.str), ['The measurement belongs to the body.']);
});

test('extractPages keeps text when PDF.js cannot provide drawing operators', async () => {
  const proxy = {
    getViewport: () => ({ ...viewport, convertToViewportPoint: (x, y) => [x, 800 - y] }),
    getTextContent: async () => ({ items: [{ str: 'Still readable.', transform: [10, 0, 0, 10, 40, 690], width: 65 }] }),
    getOperatorList: async () => { throw new Error('no drawing operators'); },
    cleanup() {},
  };
  const progress = [];
  const pages = await extractPages({ numPages: 1, getPage: async () => proxy }, (...args) => progress.push(args));
  assert.deepEqual(pages[0].figures, []);
  assert.equal(pages[0].items[0].str, 'Still readable.');
  assert.deepEqual(progress, [[1, 1]]);
});

test('crops with four points of padding and uses the canvas PNG fallback', async t => {
  const canvases = [];
  const encodings = [];
  let cropArgs;
  const originalDocument = globalThis.document;
  globalThis.document = {
    createElement() {
      const canvas = {
        getContext: () => ({ drawImage: (...args) => { cropArgs = args; } }),
        toBlob: (callback, type, quality) => {
          encodings.push([type, quality]);
          callback(new Blob(['png'], { type: 'image/png' }));
        },
      };
      canvases.push(canvas);
      return canvas;
    },
  };
  t.after(() => {
    if (originalDocument === undefined) delete globalThis.document;
    else globalThis.document = originalDocument;
  });
  const doc = { getPage: async number => {
    assert.equal(number, 2);
    return {
      getViewport: ({ scale }) => ({ width: 600 * scale, height: 800 * scale }),
      render: ({ viewport: rendered }) => {
        assert.equal(rendered.width, 1200);
        return { promise: Promise.resolve() };
      },
    };
  } };
  const blob = await cropFigure(doc, { page: 1, bbox: [2, 10, 100, 60] });
  assert.equal(blob.type, 'image/png');
  assert.deepEqual(cropArgs, [canvases[0], 0, 12, 212, 136, 0, 0, 212, 136]);
  assert.deepEqual(encodings, [['image/webp', 0.85]]);
});

const papers = [
  {
    fixture: 'acs-omega-4c11390.pdf',
    pageCount: 9,
    headings: ['Introduction', 'Experimental Section', 'Results and Discussion', 'Conclusions'],
    abstract: /^Point-of-care \(POC\) diagnostics/,
    introduction: /^Point-of-care \(POC\) diagnostics have dramatically changed/,
    figurePage: 1,
    figureText: /hydrophobic barrier creating microchannels.*wax printer\./,
  },
  {
    fixture: 'arxiv-2606.15837v3.pdf',
    pageCount: 32,
    headings: ['Introduction', 'Related Works in Image Segmentation'],
    abstract: /^Deep neural networks \(DNNs\) frequently fail/,
    introduction: /^Deep\s*neural networks \(DNNs\) exhibit significant/,
    figurePage: 1,
    figureText: /UMAP.*projections of InceptionV3 features/,
  },
];

for (const paper of papers) {
  test('reflows and locates figures in ' + paper.fixture, async () => {
    const data = await readFile(new URL('./fixtures/' + paper.fixture, import.meta.url));
    const standardFontDataUrl = fileURLToPath(new URL('../node_modules/pdfjs-dist/standard_fonts/', import.meta.url));
    const doc = await getDocument({ data: new Uint8Array(data), standardFontDataUrl, isEvalSupported: false }).promise;
    try {
      const pages = await extractPages(doc);
      assert.equal(pages.length, paper.pageCount);
      const parsed = parsePaper(pages);
      for (const title of paper.headings) assert.ok(parsed.outline.some(heading => heading.title === title), title);
      assert.match(parsed.abstract, paper.abstract);
      assert.doesNotMatch(parsed.abstract, /Received:|Revised:|Accepted:|Published:|©|Cite This:/i);

      const intro = parsed.sections.find(section => section.title === 'Introduction');
      const paragraphs = intro.blocks.filter(block => block.type === 'p');
      assert.ok(paragraphs.length >= 3 && paragraphs.length < 100);
      assert.match(paragraphs[0].text, paper.introduction);
      assert.ok(paragraphs.some(block => block.text.split(' ').length > 35));
      const groups = readingGroups(paperLines(pages[paper.figurePage], paper.figurePage));
      assert.ok(groups.filter(group => group.length >= 5).length >= 2, 'double-column reading order');

      for (const [index, page] of pages.entries()) {
        for (const figure of page.figures) {
          const [x, y, width, height] = figure.bbox;
          assert.equal(figure.page, index);
          assert.ok(x >= 0 && y >= 0 && width > 0 && height > 0 && x + width <= page.width && y + height <= page.height);
        }
      }
      const figure = pages[paper.figurePage].figures.find(candidate => candidate.label === 'Figure 1');
      assert.ok(figure);
      assert.match(figure.caption, paper.figureText);
      const blocks = parsed.sections.flatMap(section => section.blocks);
      const index = blocks.findIndex(block => block.type === 'caption' && block.figureId === figure.id);
      assert.ok(index > 0);
      assert.equal(blocks[index].label, figure.label);
      assert.match(blocks[index].text, paper.figureText);
      assert.deepEqual(blocks[index - 1], {
        type: 'figure',
        figure: { id: figure.id, page: figure.page, bbox: figure.bbox, label: figure.label },
      });
      assert.ok(!blocks.some(block => block.type === 'p' && paper.figureText.test(block.text)));
    } finally {
      await doc.destroy();
    }
  });
}

test('crops a table from its aligned cells and places it immediately before the caption', async () => {
  const items = [
    textItem('Introduction', 45, 90, 70),
    textItem('Table 1 Recorded values', 45, 180, 134),
    ...['a', 'b', 'c'].flatMap((row, i) => [
      textItem(row, 45, 230 + i * 12, 8),
      textItem('7.8', 115, 230 + i * 12, 17),
      textItem('9.6', 180, 230 + i * 12, 17),
    ]),
    textItem('The next paragraph returns to the results.', 45, 285, 213),
  ];
  const figures = await findFigures(pageProxy([]), items, 0);
  assert.deepEqual(figures, [{
    id: 'p0-f1', page: 0, bbox: [45, 190, 152, 74], label: 'Table 1',
    caption: 'Table 1 Recorded values',
  }]);
  const [{ blocks }] = parsePaper([{ width: 600, height: 800, items, figures }]).sections;
  assert.deepEqual(blocks.map(block => block.type), ['figure', 'caption', 'p']);
});
