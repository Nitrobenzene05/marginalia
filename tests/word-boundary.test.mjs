import assert from 'node:assert/strict'
import { test } from 'node:test'
import { wordBoundsAt } from '../public/core/word-boundary.js'

function wordAt(text, index) {
  const bounds = wordBoundsAt(text, index)
  return bounds && text.slice(bounds.start, bounds.end)
}

test('expands across internal hyphens, apostrophes and digits with UTF-16 offsets', () => {
  const text = '📄 “B2B-model’s” and x‑ray'
  const start = text.indexOf('B2B')
  const end = text.indexOf('”')
  for (let index = start; index < end; index++) {
    assert.deepEqual(wordBoundsAt(text, index), { start, end })
  }
  assert.equal(wordAt(text, text.indexOf('ray')), 'x‑ray')
  assert.equal(wordAt("don't", 3), "don't")
  assert.equal(wordAt('cafe\u0301', 4), 'cafe\u0301')
})

test('excludes outer punctuation, whitespace, non-Latin text and purely numeric tokens', () => {
  const text = "'model-' 中文model 123 3D"
  assert.equal(wordAt(text, 0), null)
  assert.equal(wordAt(text, 1), 'model')
  assert.equal(wordAt(text, text.indexOf('-')), null)
  assert.equal(wordAt(text, text.indexOf(' ')), null)
  assert.equal(wordAt(text, text.indexOf('中')), null)
  assert.equal(wordAt(text, text.indexOf('文') + 1), 'model')
  assert.equal(wordAt(text, text.indexOf('123')), null)
  assert.equal(wordAt(text, text.indexOf('3D')), '3D')
  assert.equal(wordAt(text, text.length), null)
})
