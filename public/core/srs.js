const day = 24 * 60 * 60 * 1000
const tenMinutes = 10 * 60 * 1000
const minimumEase = 1.3

export function newCard(now = Date.now()) {
  return { ease: 2.5, interval: 0, reps: 0, lapses: 0, due: now }
}

export function review(card, grade, now = Date.now()) {
  if (grade === 0) {
    return {
      ...card,
      ease: Math.max(minimumEase, card.ease - 0.2),
      interval: 0,
      reps: 0,
      lapses: card.lapses + 1,
      due: now + tenMinutes,
    }
  }

  let { ease, interval } = card
  switch (grade) {
    case 1:
      interval = Math.max(1, Math.round(interval * 1.2))
      ease = Math.max(minimumEase, ease - 0.15)
      break
    case 2:
    case 3:
      if (card.reps === 0) interval = 1
      else if (card.reps === 1) interval = 3
      else interval = Math.round(interval * ease)
      if (grade === 3) {
        interval = Math.max(interval + 1, Math.round(interval * 1.3)) // "很熟" is always at least a day longer than "记得"
        ease += 0.15
      }
      break
    default:
      throw new RangeError('Review grade must be 0, 1, 2, or 3')
  }

  return { ...card, ease, interval, reps: card.reps + 1, due: now + interval * day }
}

export function isDue(card, now = Date.now()) {
  return card.due <= now
}

export function sortForReview(cards, now = Date.now()) {
  return cards.filter(card => isDue(card, now)).sort((a, b) => a.due - b.due)
}
