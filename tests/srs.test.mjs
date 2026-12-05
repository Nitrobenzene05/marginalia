import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isDue, newCard, review, sortForReview } from '../public/core/srs.js'

const day = 86_400_000
const now = 1_000_000

test('a new card is due immediately', () => {
  const card = newCard(now)
  assert.deepEqual(card, { ease: 2.5, interval: 0, reps: 0, lapses: 0, due: now })
  assert.equal(isDue(card, now - 1), false)
  assert.equal(isDue(card, now), true)
})

test('grade 0 restarts repetitions and schedules a ten-minute retry', () => {
  const card = { ...newCard(now), interval: 8, reps: 3, lapses: 1 }
  assert.deepEqual(review(card, 0, now), {
    ease: 2.3, interval: 0, reps: 0, lapses: 2, due: now + 600_000,
  })
})

test('grade 1 lowers ease and grows the interval with a minimum of one day', () => {
  assert.deepEqual(review(newCard(now), 1, now), {
    ease: 2.35, interval: 1, reps: 1, lapses: 0, due: now + day,
  })
  const card = { ...newCard(now), interval: 8, reps: 3 }
  assert.deepEqual(review(card, 1, now), {
    ease: 2.35, interval: 10, reps: 4, lapses: 0, due: now + 10 * day,
  })
})

test('grade 2 schedules one day, three days, then multiplies by ease', () => {
  const first = review(newCard(now), 2, now)
  const second = review(first, 2, first.due)
  const third = review(second, 2, second.due)
  assert.deepEqual([first.interval, second.interval, third.interval], [1, 3, 8])
  assert.deepEqual(third, { ease: 2.5, interval: 8, reps: 3, lapses: 0, due: now + 12 * day })
})

test('grade 3 extends the grade 2 interval and raises ease', () => {
  const initial = newCard(now)
  assert.equal(review(initial, 3, now).interval, 2)
  assert.equal(review({ ...initial, reps: 1 }, 3, now).interval, 4)
  const card = { ...initial, interval: 3, reps: 2 }
  assert.deepEqual(review(card, 3, now), {
    ease: 2.65, interval: 10, reps: 3, lapses: 0, due: now + 10 * day,
  })
})

test('grades 0 and 1 respect the ease floor', () => {
  const card = { ...newCard(now), ease: 1.35 }
  assert.equal(review(card, 0, now).ease, 1.3)
  assert.equal(review(card, 1, now).ease, 1.3)
})

test('review returns a new card for each grade without modifying the original', () => {
  const original = { ...newCard(now), interval: 4, reps: 2, lapses: 1 }
  const card = Object.freeze({ ...original })
  for (const grade of [0, 1, 2, 3]) assert.notEqual(review(card, grade, now), card)
  assert.deepEqual(card, original)
})

test('sortForReview returns only due cards, from earliest to latest', () => {
  const future = newCard(now + 1)
  const current = newCard(now)
  const earlier = newCard(now - 1)
  const earliest = newCard(now - 2)
  const cards = Object.freeze([future, earlier, earliest, current])
  assert.deepEqual(sortForReview(cards, now), [earliest, earlier, current])
  assert.deepEqual(sortForReview([future], now), [])
})
