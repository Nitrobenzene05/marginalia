import test from 'node:test';
import assert from 'node:assert/strict';
import { masonryGroups } from '../public/core/flow-modes.js';

test('masonry groups front matter, section prose, illustrations, formulas and references', () => {
  const blocks = ['title', 'authors', 'abstract', 'heading', 'para', 'para', 'para', 'para',
    'figure', 'caption', 'eq', 'heading', 'para', 'para', 'references'].map(type => Object.freeze({ type }));
  const groups = masonryGroups(Object.freeze(blocks));
  assert.deepEqual(groups.map(group => group.map(block => block.type)), [
    ['title', 'authors', 'abstract'],
    ['heading', 'para', 'para'],
    ['para', 'para'],
    ['figure', 'caption'],
    ['eq'],
    ['heading', 'para', 'para'],
    ['references'],
  ]);
  assert.ok(groups.flat().every((block, i) => block === blocks[i]));
});

test('masonry honors section IDs, retains lone headings and accepts empty papers', () => {
  const blocks = [
    { type: 'para', sectionId: 'a' },
    { type: 'para', sectionId: 'b' },
    { type: 'heading', sectionId: 'c' },
    { type: 'figure', sectionId: 'd' },
    { type: 'caption', sectionId: 'e' },
  ];
  assert.deepEqual(masonryGroups(blocks), blocks.map(block => [block]));
  assert.deepEqual(masonryGroups([]), []);
});
