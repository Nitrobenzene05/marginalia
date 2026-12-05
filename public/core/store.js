let database = { name: 'marginalia' }

const paperMetaFields = [
  'id', 'title', 'authors', 'disciplines', 'source', 'addedAt',
  'openedAt', 'progress', 'updatedAt', 'deletedAt', 'hasPdf', 'folders', 'assistUpdatedAt',
]

function openDatabase(name) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 1)
    request.onupgradeneeded = () => {
      const db = request.result
      db.createObjectStore('papers', { keyPath: 'id' })
      db.createObjectStore('vocab', { keyPath: 'word' })
    }
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const db = request.result
      db.onversionchange = () => db.close()
      resolve(db)
    }
  })
}

function databaseConnection(selection) {
  if (!selection.promise) {
    const clear = () => {
      if (selection.promise === promise) selection.promise = undefined
    }
    const promise = openDatabase(selection.name).then(db => {
      db.onclose = clear
      db.onversionchange = () => {
        db.close()
        clear()
      }
      return db
    }).catch(error => {
      clear()
      throw error
    })
    selection.promise = promise
  }
  return selection.promise
}

export function useDatabase(name) {
  if (name === database.name) return
  const previous = database
  database = { name }
  previous.promise?.then(db => db.close(), () => {})
}

export function currentDatabase() {
  return database.name
}

function transact(stores, mode, start) {
  return runTransaction(databaseConnection(database), stores, mode, start)
}

async function runTransaction(connection, stores, mode, start) {
  const db = await connection
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(stores, mode)
    let requests
    transaction.oncomplete = () => resolve(requests?.map(request => request.result))
    transaction.onabort = () => reject(transaction.error ?? new Error('IndexedDB transaction aborted'))

    function abort(error) {
      reject(error)
      transaction.abort()
    }

    try {
      requests = start(transaction, abort)
    } catch (error) {
      abort(error)
    }
  })
}

function guard(abort, callback) {
  return () => {
    try {
      callback()
    } catch (error) {
      abort(error)
    }
  }
}

function readRecord(table, key, abort, useRecord) {
  const request = table.get(key)
  request.onsuccess = guard(abort, () => useRecord(request.result))
}

function readAllRecords(transaction) {
  return [transaction.objectStore('papers').getAll(), transaction.objectStore('vocab').getAll()]
}

function writeWords(transaction, entries, abort) {
  const vocab = transaction.objectStore('vocab')
  const iterator = entries[Symbol.iterator]()

  // Keep each read-modify-write in the same active IndexedDB transaction.
  function writeNext() {
    const { value: entry, done } = iterator.next()
    if (done) return
    const { word: spelling, srs, createdAt, ...fields } = entry
    const word = spelling.toLowerCase()
    readRecord(vocab, word, abort, existing => {
      const record = existing && existing.deletedAt == null
        ? { ...existing, ...fields, word }
        : { ...entry, word }
      record.updatedAt = Date.now()
      vocab.put(record).onsuccess = guard(abort, writeNext)
    })
  }

  writeNext()
}

function paperSummaries(papers) {
  return papers
    .filter(paper => paper.deletedAt == null)
    .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
    .map(({ pdf, ...paper }) => paper)
}

function sortWords(words) {
  return words
    .filter(word => word.deletedAt == null)
    .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))
}

function pickPaperMetadata(paper) {
  const meta = {}
  for (const field of paperMetaFields) {
    if (paper[field] !== undefined) meta[field] = paper[field]
  }
  return meta
}

function syncPaperMetadata(paper) {
  if (paper.deletedAt != null) {
    return { id: paper.id, deletedAt: paper.deletedAt, updatedAt: paper.updatedAt, hasPdf: false }
  }
  return pickPaperMetadata({
    ...paper,
    source: paper.source === undefined ? paper.sourceUrl : paper.source,
    addedAt: paper.addedAt === undefined ? paper.createdAt : paper.addedAt,
    hasPdf: Boolean(paper.pdf || paper.hasPdf),
    assistUpdatedAt: paper.stub ? paper.assistUpdatedAt : paper.assist?.updatedAt ?? paper.assist?.at,
  })
}

export async function savePaper(paper, { existingOnly = false, ifMissing = false, update } = {}) {
  // Only changes to the paper body advance its content timestamp.
  const now = Date.now()
  let record = { ...paper, updatedAt: now, contentUpdatedAt: now }
  let saved = record
  await transact('papers', 'readwrite', (tx, abort) => {
    const papers = tx.objectStore('papers')
    if (!existingOnly && !ifMissing) return [papers.put(record)]
    readRecord(papers, paper.id, abort, existing => {
      const live = existing?.deletedAt == null ? existing : undefined
      if (ifMissing && live) { saved = live; return }
      if (existingOnly && !live) { saved = undefined; return }
      if (update) {
        const next = update(live)
        if (!next) { saved = undefined; return }
        const at = Math.max(now, (live.contentUpdatedAt ?? 0) + 1, live.updatedAt ?? 0)
        record = saved = { ...next, updatedAt: at, contentUpdatedAt: at }
      }
      if (existingOnly) {
        // A delayed cache write must respect promotion, progress and folder changes.
        for (const field of ['trial', 'folders', 'openedAt', 'progress']) {
          if (live[field] === undefined) delete record[field]
          else record[field] = live[field]
        }
      }
      papers.put(record)
    })
  })
  return saved
}

export async function getPaper(id) {
  const [paper] = await transact('papers', 'readonly', tx => [tx.objectStore('papers').get(id)])
  return paper?.deletedAt == null ? paper : undefined
}

export async function listPapers({ includeTrials = false } = {}) {
  const [papers] = await transact('papers', 'readonly', tx => [tx.objectStore('papers').getAll()])
  return paperSummaries(includeTrials ? papers : papers.filter(paper => !paper.trial))
}

export async function deletePaper(id, { trialOnly = false } = {}) {
  let deleted = false
  await transact('papers', 'readwrite', (tx, abort) => {
    const papers = tx.objectStore('papers')
    readRecord(papers, id, abort, paper => {
      if (paper?.trial) {
        papers.delete(id)
        deleted = true
      } else if (!trialOnly) {
        const now = Date.now()
        papers.put({ id, deletedAt: now, updatedAt: now })
        deleted = true
      }
    })
  })
  return deleted
}

export async function promoteTrialPaper(id, folders) {
  const clean = [...new Set((folders || []).map(f => String(f).trim()).filter(Boolean))]
  let promoted
  await transact('papers', 'readwrite', (tx, abort) => {
    const papers = tx.objectStore('papers')
    readRecord(papers, id, abort, paper => {
      if (!paper || paper.deletedAt != null) return
      if (paper.trial) {
        paper.trial = false
        paper.folders = clean
        paper.updatedAt = paper.contentUpdatedAt = Date.now()
        papers.put(paper)
      }
      promoted = paper
    })
  })
  return promoted
}

// Folder membership is library metadata: it syncs in library.json without re-uploading the paper body.
export async function setPaperFolders(id, folders) {
  const clean = [...new Set((folders || []).map(f => String(f).trim()).filter(Boolean))]
  await transact('papers', 'readwrite', (tx, abort) => {
    const papers = tx.objectStore('papers')
    readRecord(papers, id, abort, paper => {
      if (!paper || paper.deletedAt != null) return
      paper.folders = clean
      paper.updatedAt = Date.now()
      papers.put(paper)
    })
  })
}

export async function touchPaper(id, fields) {
  let updated
  await transact('papers', 'readwrite', (tx, abort) => {
    const papers = tx.objectStore('papers')
    readRecord(papers, id, abort, paper => {
      if (!paper || paper.deletedAt != null) return
      if (Number.isFinite(fields.openedAt)) paper.openedAt = fields.openedAt
      if (Number.isFinite(fields.progress)) paper.progress = Math.min(1, Math.max(0, fields.progress))
      paper.updatedAt = Date.now()
      papers.put(paper)
      updated = paper
    })
  })
  return updated
}

export async function saveWord(entry) {
  await transact('vocab', 'readwrite', (tx, abort) => writeWords(tx, [entry], abort))
}

/** Replace an entry, including its SRS state, when recording a review or undoing a deletion. */
export async function updateWord(entry) {
  const record = { ...entry, word: entry.word.toLowerCase(), updatedAt: Date.now() }
  await transact('vocab', 'readwrite', tx => [tx.objectStore('vocab').put(record)])
}

export async function getWord(word) {
  const key = word.toLowerCase()
  const [entry] = await transact('vocab', 'readonly', tx => [tx.objectStore('vocab').get(key)])
  return entry?.deletedAt == null ? entry : undefined
}

export async function listWords() {
  const [vocab] = await transact('vocab', 'readonly', tx => [tx.objectStore('vocab').getAll()])
  return sortWords(vocab)
}

export async function deleteWord(word) {
  const key = word.toLowerCase()
  const now = Date.now()
  await transact('vocab', 'readwrite', tx => [
    tx.objectStore('vocab').put({ word: key, deletedAt: now, updatedAt: now }),
  ])
}

export async function exportAll() {
  const [papers, vocab] = await transact(['papers', 'vocab'], 'readonly', readAllRecords)
  return { papers: paperSummaries(papers.filter(paper => !paper.trial)), vocab: sortWords(vocab) }
}

export async function importVocab(list) {
  if (list.length === 0) return
  await transact('vocab', 'readwrite', (tx, abort) => writeWords(tx, list, abort))
}

export async function exportSyncState() {
  const [papers, words] = await transact(['papers', 'vocab'], 'readonly', readAllRecords)
  return { papers: papers.filter(paper => !paper.trial).map(syncPaperMetadata), words }
}

export async function applySyncState({ papers = [], words = [] }) {
  await transact(['papers', 'vocab'], 'readwrite', (tx, abort) => {
    const library = tx.objectStore('papers')
    const vocab = tx.objectStore('vocab')

    for (const paper of papers) {
      if (paper.trial) continue
      readRecord(library, paper.id, abort, existing => {
        if (!existing?.trial && (existing?.updatedAt ?? 0) > (paper.updatedAt ?? 0)) return
        if (paper.deletedAt != null) {
          if (!existing?.trial) library.put(paper)
          return
        }
        const meta = pickPaperMetadata(paper)
        const live = existing && existing.deletedAt == null
        if (live && !existing.stub && !existing.trial && (existing.assist || meta.assistUpdatedAt != null)) {
          // The body carries the matching front matter and instructions together.
          delete meta.title
          delete meta.authors
        }
        let record = live ? { ...existing, ...meta } : { ...meta, stub: true }
        if (live && !existing.stub && existing.contentUpdatedAt == null) record.contentUpdatedAt = existing.updatedAt ?? 0
        if (existing?.trial) {
          record = keepTrialCache(existing, meta)
          record.syncTrialParse = Boolean(record.sections)
          if (!record.sections) record.stub = true
        }
        library.put(record)
      })
    }
    for (const entry of words) vocab.put(entry)
  })
}

export async function savePaperFromSync(paper, { merge } = {}) {
  const { pdf, stub, ...body } = paper
  let saved
  await transact('papers', 'readwrite', (tx, abort) => {
    const papers = tx.objectStore('papers')
    readRecord(papers, body.id, abort, existing => {
      if (existing?.trial && body.deletedAt != null) return
      if (merge && existing?.deletedAt != null) return
      let record = merge ? merge(existing, body) : body
      if (!record) return
      if (existing?.trial && !body.trial) record = keepTrialCache(existing, record)
      if (body.trial && existing && !existing.trial) {
        if (existing.deletedAt != null) return
        record = existing
      }
      if (existing?.pdf != null) record.pdf = existing.pdf
      else if (pdf != null) record.pdf = pdf
      if (record.hasPdf === undefined && existing?.hasPdf !== undefined) record.hasPdf = existing.hasPdf
      papers.put(record)
      saved = record
    })
  })
  return saved
}

function keepTrialCache(trial, paper) {
  const record = { ...trial, ...paper, trial: false }
  if (trial.pdf != null) record.pdf = trial.pdf
  if (paper.assist && paper.sections) return { ...paper, trial: false, pdf: record.pdf }
  if (trial.reflowOriginal) {
    for (const field of ['title', 'authors']) if (paper[field] === undefined) record[field] = trial.reflowOriginal[field]
  }
  delete record.assist
  delete record.reflowOriginal
  if (trial.sections) {
    for (const field of ['abstract', 'keywords', 'outline', 'sections', 'references', 'stats', 'parseVersion', 'pdfFront']) {
      const value = trial.reflowOriginal?.[field] ?? trial[field]
      if (value !== undefined) record[field] = value
    }
    record.contentUpdatedAt = paper.contentUpdatedAt ?? 0
    delete record.stub
  }
  return record
}

export async function mergeFromDatabase(name) {
  const destination = database
  const counts = { papers: 0, words: 0 }
  if (name === destination.name) return counts

  const source = await openDatabase(name)
  let records
  try {
    records = await runTransaction(source, ['papers', 'vocab'], 'readonly', readAllRecords)
  } finally {
    source.close()
  }

  if (destination !== database) throw new Error('The active database changed during the merge')

  const [papers, words] = records
  await transact(['papers', 'vocab'], 'readwrite', (tx, abort) => {
    function mergeTable(table, entries, key, counter) {
      for (const entry of entries) {
        readRecord(table, entry[key], abort, existing => {
          if (counter === 'papers' && existing?.trial) {
            if (entry.deletedAt == null) {
              table.put(keepTrialCache(existing, entry))
              counts.papers++
            }
          } else if (!existing || (entry.updatedAt ?? 0) > (existing.updatedAt ?? 0)) {
            table.put(entry)
            counts[counter]++
          }
        })
      }
    }

    mergeTable(tx.objectStore('papers'), papers.filter(paper => !paper.trial), 'id', 'papers')
    mergeTable(tx.objectStore('vocab'), words, 'word', 'words')
  })
  return counts
}
