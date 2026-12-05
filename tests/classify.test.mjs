import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DISCIPLINES, classify, fromArxiv } from '../public/core/classify.js'

test('classifies a Transformer language-model abstract as AI', () => {
  const abstract = 'We train a Transformer architecture with self-attention for language models. '
    + 'The neural network improves natural language processing after fine-tuning.'
  assert.equal(classify({ abstract })[0].id, 'cs-ai')
})

test('classifies a protein-folding and gene-expression abstract as biology', () => {
  const abstract = 'We study protein folding and gene expression using single-cell sequencing. '
    + 'Protein structure and conserved residues correlate with gene regulation.'
  assert.equal(classify({ abstract })[0].id, 'biology')
})

test('classifies a DSGE and monetary policy abstract as economics', () => {
  const abstract = 'We estimate a DSGE model of monetary policy and the business cycle. '
    + 'Our central bank interest rate rule responds to inflation expectations and the output gap.'
  assert.equal(classify({ abstract })[0].id, 'economics')
})

test('returns no results without whole-word keyword matches', () => {
  assert.deepEqual(classify({}), [])
  assert.deepEqual(classify({ text: 'microtransformer, exogene expression, protein foldings' }), [])
})

test('matches case-insensitive phrases across spaces, line breaks and dashes', () => {
  assert.equal(classify({ title: 'GENE–EXPRESSION and PROTEIN\nFOLDING' })[0].id, 'biology')
  assert.deepEqual(classify({ keywords: ['protein', 'folding'] }), [])
})

test('uses field weights and apportions 100 points across the three strongest disciplines', () => {
  const results = classify({
    title: 'Protein folding',
    keywords: ['DSGE'],
    abstract: 'Quantum entanglement',
    text: 'Linguistic typology. Linguistic typology.',
  })
  assert.deepEqual(results, [
    { ...DISCIPLINES.find(({ id }) => id === 'biology'), score: 38 },
    { ...DISCIPLINES.find(({ id }) => id === 'economics'), score: 37 },
    { ...DISCIPLINES.find(({ id }) => id === 'physics'), score: 25 },
  ])
  assert.deepEqual(classify({
    title: 'Protein folding',
    text: 'DSGE DSGE DSGE DSGE',
  }).map(({ score }) => score), [75, 25])
})

test('stops looking for matches after the first 6000 body words', () => {
  assert.equal(classify({ text: 'filler '.repeat(5998) + 'protein folding' })[0].id, 'biology')
  assert.deepEqual(classify({ text: 'filler '.repeat(5999) + 'protein folding' }), [])
})

test('ignores unknown arXiv codes and combines codes mapped to the same discipline', () => {
  assert.deepEqual(fromArxiv(['unknown']), [])
  assert.deepEqual(fromArxiv(['cs.CL', 'cs.LG']), [
    { ...DISCIPLINES.find(({ id }) => id === 'cs-ai'), score: 100 },
  ])
  assert.deepEqual(
    fromArxiv(['unknown', 'cs.AI', 'stat.ML', 'astro-ph.GA', 'q-fin.MF'])
      .map(({ id, score }) => [id, score]),
    [['cs-ai', 74], ['astronomy', 13], ['finance', 13]],
  )
})

test('maps representative arXiv families to their discipline ids', () => {
  const categories = {
    'math.AG': 'math',
    'physics.atom-ph': 'physics',
    'astro-ph.CO': 'astronomy',
    'q-bio.GN': 'biology',
    'q-fin.TR': 'finance',
    'econ.EM': 'economics',
    'eess.SP': 'electrical',
    'cond-mat.str-el': 'physics',
    'quant-ph': 'physics',
    'hep-th': 'physics',
    'gr-qc': 'physics',
    'nlin.CD': 'physics',
  }
  for (const [category, id] of Object.entries(categories)) {
    assert.deepEqual(fromArxiv([category]), [
      { ...DISCIPLINES.find(discipline => discipline.id === id), score: 100 },
    ])
  }
})
