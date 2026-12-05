import { assistKey } from './reflow-assist.js'

export const FILES = {
  library: 'library.json',
  vocab: 'vocab.json',
  settings: 'settings.json',
  paper: id => `paper-${id}.json`,
}

export const TOMBSTONE_TTL = 90 * 24 * 3600 * 1000

function sameRecord(a, b) {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length &&
      a.every((value, index) => sameRecord(value, b[index]))
  }

  // Drive JSON omits undefined object properties.
  const keys = Object.keys(a).filter(key => a[key] !== undefined)
  const otherKeys = Object.keys(b).filter(key => b[key] !== undefined)
  return keys.length === otherKeys.length &&
    keys.every(key => Object.hasOwn(b, key) && sameRecord(a[key], b[key]))
}

function compareRecords(local, remote, key, now) {
  const localByKey = new Map(local.map(record => [record[key], record]))
  const remoteByKey = new Map(remote.map(record => [record[key], record]))
  const keys = new Set([...localByKey.keys(), ...remoteByKey.keys()])
  const merged = []
  const toLocal = []
  let pushed = 0

  for (const id of keys) {
    const localRecord = localByKey.get(id)
    const remoteRecord = remoteByKey.get(id)
    const remoteWins = remoteRecord &&
      (!localRecord || (remoteRecord.updatedAt ?? 0) > (localRecord.updatedAt ?? 0))
    const winner = remoteWins ? remoteRecord : localRecord

    // Apply even an expired winning tombstone locally before dropping it from Drive.
    if (remoteWins && !sameRecord(winner, localRecord)) toLocal.push(winner)
    if (winner.deletedAt != null && winner.deletedAt < now - TOMBSTONE_TTL) continue

    merged.push(winner)
    if (!sameRecord(winner, remoteRecord)) pushed++
  }

  return { merged, toLocal, remoteChanged: pushed > 0 || merged.length !== remote.length, pushed }
}

export function mergeRecords(local, remote, key, now = Date.now()) {
  const { merged, toLocal, remoteChanged } = compareRecords(local, remote, key, now)
  return { merged, toLocal, remoteChanged }
}

// Account settings (API settings and key, interests, folder names) travel as one record whose sections each
// carry their own time. settings = { get(): { updatedAt, data } | null,
//   apply(remote) → { pulled, localNewer } } — apply takes the newer remote sections and reports local ones.
async function syncSettings(api, settings, remote) {
  const local = settings.get()
  if (!remote?.data) {
    if (!local) return null
    await api.put(FILES.settings, { version: 1, ...local })
    return 'pushed'
  }
  if (local && local.updatedAt === remote.updatedAt) return null
  const { pulled = false, localNewer = false } = (await settings.apply(remote)) || {}
  if (localNewer) {
    await api.put(FILES.settings, { version: 1, ...settings.get() })
    return pulled ? 'merged' : 'pushed'
  }
  return pulled ? 'pulled' : null
}

const bodyClock = paper => paper?.contentUpdatedAt ?? paper?.updatedAt ?? 0
const assistClock = paper => paper.assist?.updatedAt ?? paper.assist?.at ?? 0
const indexOnly = ['openedAt', 'progress', 'folders', 'hasPdf', 'addedAt', 'updatedAt']
const parseFields = ['title', 'authors', 'abstract', 'trustedMetadata', 'pdfFront', 'keywords',
  'outline', 'sections', 'references', 'stats', 'parseVersion', 'assist', 'reflowOriginal']

function highlightsForParse(paper, parseVersion) {
  const highlights = paper.highlights
  // Older highlights belong to the parse version of the paper that carried them.
  return (highlights?.parseVersion ?? paper.parseVersion ?? 1) === parseVersion ? highlights : undefined
}

function bodyForDrive({ pdf, syncBody, syncTrialParse, assistUpdatedAt, ...paper }) {
  if (!highlightsForParse(paper, paper.parseVersion ?? 1)) delete paper.highlights
  if (paper.wordCache && Object.values(paper.wordCache).some(entry => entry && Object.hasOwn(entry, 'reusedFromPaper'))) {
    paper.wordCache = Object.fromEntries(Object.entries(paper.wordCache).map(([key, entry]) => {
      if (!entry || !Object.hasOwn(entry, 'reusedFromPaper')) return [key, entry]
      const { reusedFromPaper, ...definition } = entry
      return [key, definition]
    }))
  }
  return paper
}

function contentForCompare(paper) {
  const body = bodyForDrive(paper)
  for (const field of indexOnly) delete body[field]
  return body
}

function withNewerIndex(paper, meta) {
  if ((meta.updatedAt ?? 0) <= (paper.updatedAt ?? 0)) return paper
  const { assistUpdatedAt, ...index } = meta
  if (assistUpdatedAt != null || paper.assist) {
    delete index.title
    delete index.authors
  }
  return { ...paper, ...index }
}

function mergePaperBody(local, remote, meta) {
  if (!local || local.stub || local.trial) {
    const paper = { ...remote }
    if (!highlightsForParse(paper, paper.parseVersion ?? 1)) delete paper.highlights
    return withNewerIndex(paper, meta)
  }
  const remoteLayout = remote.parseVersion ?? 1
  const localLayout = local.parseVersion ?? 1
  const [older, newer] = bodyClock(remote) > bodyClock(local) ? [local, remote] : [remote, local]

  // Keep instructions, original front matter, and their block IDs on one parse.
  const validAssist = paper => paper.assist?.key === assistKey(paper)
  let layout = newer
  if (remoteLayout !== localLayout) layout = remoteLayout > localLayout ? remote : local
  else if (validAssist(older) && (!validAssist(newer) || assistClock(older) > assistClock(newer))) layout = older
  if (local.syncTrialParse) layout = validAssist(remote) ? remote : local

  const merged = { ...newer }
  for (const field of parseFields) {
    if (layout[field] === undefined) delete merged[field]
    else merged[field] = layout[field]
  }
  if (older.analysis && !newer.analysis) {
    for (const field of ['analysis', 'analysisMeta', 'disciplinesLLM']) merged[field] = older[field]
  }
  // A lookup or overview edit on another device can advance the paper body independently.
  const parseVersion = layout.parseVersion ?? 1
  const oldHighlights = highlightsForParse(older, parseVersion)
  const newHighlights = highlightsForParse(newer, parseVersion)
  const highlights = oldHighlights && (!newHighlights || oldHighlights.at > newHighlights.at) ? oldHighlights : newHighlights
  if (highlights) merged.highlights = highlights
  else delete merged.highlights
  if (older.wordCache || newer.wordCache) merged.wordCache = { ...older.wordCache, ...newer.wordCache }
  if (local.syncTrialParse) {
    merged.trial = false
    if (layout === local) merged.contentUpdatedAt = local.contentUpdatedAt
  }
  delete merged.syncTrialParse

  const latestIndex = (local.updatedAt ?? 0) > (meta.updatedAt ?? 0)
    ? Object.fromEntries(indexOnly.filter(field => local[field] !== undefined).map(field => [field, local[field]]))
    : meta
  // A later shelf-index edit can change the title only for unassisted records.
  return withNewerIndex(merged, latestIndex)
}

export async function syncNow({ api, store, settings, onProgress }) {
  onProgress?.({ step: 'merge', done: 0, total: 1 })
  const [library, vocab, remoteSettings] = await Promise.all([
    api.get(FILES.library), api.get(FILES.vocab), settings ? api.get(FILES.settings) : null,
  ])
  const settingsResult = settings ? await syncSettings(api, settings, remoteSettings) : null
  const local = await store.exportSyncState()
  const now = Date.now()
  const papers = compareRecords(local.papers, library?.papers ?? [], 'id', now)
  const words = compareRecords(local.words, vocab?.words ?? [], 'word', now)

  if (papers.toLocal.length || words.toLocal.length) {
    await store.applySyncState({ papers: papers.toLocal, words: words.toLocal })
  }
  if (papers.remoteChanged) await api.put(FILES.library, { version: 1, papers: papers.merged })
  if (words.remoteChanged) await api.put(FILES.vocab, { version: 1, words: words.merged })
  onProgress?.({ step: 'merge', done: 1, total: 1 })

  const { files } = await api.list()
  const filesByName = new Map(files.map(file => [file.name, file]))
  const activePapers = papers.merged.filter(paper => paper.deletedAt == null)
  const total = activePapers.length
  let downloaded = 0
  let uploaded = 0
  let done = 0
  let indexNeedsCorrection = false

  onProgress?.({ step: 'papers', done, total })
  for (const meta of activePapers) {
    const name = FILES.paper(meta.id)
    const file = filesByName.get(name)
    const localPaper = await store.getPaper(meta.id)

    const incomplete = !localPaper || localPaper.stub || localPaper.trial
    const modified = Date.parse(file?.modifiedTime)
    let record = localPaper
    let needsUpload = !file || localPaper?.syncBody?.pending ||
      (localPaper?.syncBody ? bodyClock(localPaper) > localPaper.syncBody.contentAt : bodyClock(localPaper) > modified)
    if (file && (incomplete || (file.modifiedTime !== localPaper.syncBody?.modifiedTime &&
        (localPaper.syncBody || modified !== bodyClock(localPaper) || (meta.assistUpdatedAt ?? 0) > assistClock(localPaper))))) {
      const remote = await api.get(name)
      if (remote) {
        record = await store.savePaperFromSync(remote, { merge: (fresh, body) => {
          const merged = mergePaperBody(fresh, body, meta)
          const published = !fresh?.syncTrialParse || Boolean(merged.assist)
          const pending = published && !sameRecord(contentForCompare(merged), contentForCompare(withNewerIndex(body, meta)))
          return { ...merged, syncBody: { modifiedTime: file.modifiedTime, contentAt: bodyClock(merged), pending } }
        } })
        needsUpload = record?.syncBody?.pending
        if (record && (incomplete || !sameRecord(contentForCompare(record), contentForCompare(localPaper)))) downloaded++
      }
    }
    if (record && !record.stub && !record.trial && needsUpload) {
      await api.put(name, bodyForDrive(record))
      if (record.syncBody) {
        await store.savePaperFromSync(record, { merge: fresh => {
          if (!fresh || !sameRecord(contentForCompare(fresh), contentForCompare(record))) return
          return { ...fresh, syncBody: { ...record.syncBody, contentAt: bodyClock(record), pending: false } }
        } })
      }
      uploaded++
    }
    if (record?.assist && assistClock(record) >= (meta.assistUpdatedAt ?? 0)) {
      const front = { title: record.title, authors: record.authors, assistUpdatedAt: assistClock(record) }
      if (Object.keys(front).some(field => meta[field] !== front[field])) {
        Object.assign(meta, front)
        indexNeedsCorrection = true
      }
    }

    done++
    onProgress?.({ step: 'papers', done, total })
  }

  if (indexNeedsCorrection) await api.put(FILES.library, { version: 1, papers: papers.merged })
  return {
    papers: { pulled: papers.toLocal.length, pushed: papers.pushed },
    words: { pulled: words.toLocal.length, pushed: words.pushed },
    files: { downloaded, uploaded },
    ...(settings ? { settings: settingsResult } : {}),
  }
}
