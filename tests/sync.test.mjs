import assert from 'node:assert/strict'
import { test } from 'node:test'
import { FILES, TOMBSTONE_TTL, mergeRecords, syncNow } from '../public/core/sync.js'
import { assistKey } from '../public/core/reflow-assist.js'

const now = 2 * TOMBSTONE_TTL
const meta = (id, updatedAt, fields = {}) => ({ id, updatedAt, hasPdf: false, ...fields })
const word = (spelling, updatedAt, fields = {}) => ({ word: spelling, updatedAt, ...fields })

function makeStore({ papers = [], words = [] } = {}) {
  const library = new Map(papers.map(paper => [paper.id, structuredClone(paper)]))
  const vocab = new Map(words.map(entry => [entry.word, structuredClone(entry)]))
  return {
    async exportSyncState() {
      return structuredClone({
        papers: [...library.values()].filter(paper => !paper.trial).map(paper => {
          const fields = ['id', 'title', 'authors', 'updatedAt', 'openedAt', 'progress', 'folders', 'deletedAt']
          const index = Object.fromEntries(fields.filter(field => paper[field] !== undefined).map(field => [field, paper[field]]))
          const assistUpdatedAt = paper.stub ? paper.assistUpdatedAt : paper.assist?.updatedAt ?? paper.assist?.at
          return { ...index, hasPdf: Boolean(paper.pdf || paper.hasPdf),
            ...(assistUpdatedAt == null ? {} : { assistUpdatedAt }) }
        }),
        words: [...vocab.values()],
      })
    },
    async applySyncState(state) {
      for (const paper of state.papers ?? []) {
        const existing = library.get(paper.id)
        if (existing?.trial && paper.deletedAt != null) continue
        const base = existing?.trial
          ? { ...existing, trial: false, contentUpdatedAt: 0, syncTrialParse: Boolean(existing.sections) }
          : existing && existing.deletedAt == null ? existing : { stub: true }
        const index = { ...paper }
        if (existing && !existing.stub && !existing.trial && (existing.assist || index.assistUpdatedAt != null)) {
          delete index.title
          delete index.authors
        }
        const record = paper.deletedAt != null ? paper : { ...base, ...index }
        library.set(paper.id, structuredClone(record))
      }
      for (const entry of state.words ?? []) vocab.set(entry.word, structuredClone(entry))
    },
    async getPaper(id) {
      const paper = library.get(id)
      return paper?.deletedAt == null ? structuredClone(paper) : undefined
    },
    async savePaperFromSync(paper, { merge } = {}) {
      const { stub, ...body } = structuredClone(paper)
      const existing = library.get(body.id)
      const record = merge ? merge(existing, body) : body
      if (!record) return
      if (existing?.hasPdf && record.hasPdf === undefined) record.hasPdf = true
      if (existing?.pdf) record.pdf = existing.pdf
      library.set(record.id, structuredClone(record))
      return record
    },
  }
}

function makeApi(seed = {}, modifiedAt = now) {
  const files = new Map()
  const gets = []
  const puts = []
  function set(name, body, time = modifiedAt) {
    files.set(name, { body: JSON.parse(JSON.stringify(body)), modifiedTime: new Date(time).toISOString() })
  }
  for (const [name, body] of Object.entries(seed)) set(name, body)

  return {
    gets,
    puts,
    set,
    async list() {
      return { files: [...files].map(([name, { modifiedTime }]) => ({ name, modifiedTime })) }
    },
    async get(name) {
      gets.push(name)
      return structuredClone(files.get(name)?.body ?? null)
    },
    async put(name, body) {
      puts.push({ name, body: structuredClone(body) })
      set(name, body)
    },
  }
}

test('mergeRecords combines new records from both sides', () => {
  const local = meta('local', 10)
  const remote = meta('remote', 20)
  assert.deepEqual(mergeRecords([local], [remote], 'id', now), {
    merged: [local, remote], toLocal: [remote], remoteChanged: true,
  })
  assert.deepEqual(mergeRecords([], [remote], 'id', now), {
    merged: [remote], toLocal: [remote], remoteChanged: false,
  })
})

test('mergeRecords takes the later edit and keeps the local record on ties', () => {
  const local = [word('a', 10), word('b', 20), word('c', 10, { definition: 'local' }), { word: 'd' }]
  const remote = [
    word('a', 20), word('b', 10), word('c', 10, { definition: 'remote' }), word('d', 1),
  ]
  assert.deepEqual(mergeRecords(local, remote, 'word', now), {
    merged: [remote[0], local[1], local[2], remote[3]],
    toLocal: [remote[0], remote[3]],
    remoteChanged: true,
  })
  assert.deepEqual(mergeRecords([{ word: 'e' }], [word('e', 0)], 'word', now).merged, [{ word: 'e' }])
})

test('mergeRecords compares record contents independently of array and object key order', () => {
  const local = [word('a', 10, { srs: { reps: 1, history: [1, 2] }, example: undefined }), word('b', 20)]
  const remote = [word('b', 20), { srs: { history: [1, 2], reps: 1 }, updatedAt: 10, word: 'a' }]
  const result = mergeRecords(local, remote, 'word', now)
  assert.equal(result.remoteChanged, false)
  assert.deepEqual(result.toLocal, [])
  remote[1].srs.history.reverse()
  assert.equal(mergeRecords(local, remote, 'word', now).remoteChanged, true)
})

test('a recent tombstone wins over old data and a newer live entry revives a tombstone', () => {
  const deletedAt = now - 5
  const tombstone = word('gone', deletedAt, { deletedAt })
  const oldTombstone = word('back', deletedAt, { deletedAt })
  const restored = word('back', deletedAt + 1)
  assert.deepEqual(mergeRecords([word('gone', 10), restored], [tombstone, oldTombstone], 'word', now), {
    merged: [tombstone, restored], toLocal: [tombstone], remoteChanged: true,
  })
})

test('expired tombstones leave the merged index and still delete stale local records', () => {
  const expiredAt = now - TOMBSTONE_TTL - 1
  const expired = meta('expired', expiredAt, { deletedAt: expiredAt })
  const boundary = meta('boundary', expiredAt + 1, { deletedAt: expiredAt + 1 })
  assert.deepEqual(mergeRecords([meta('expired', 10)], [expired, boundary], 'id', now), {
    merged: [boundary], toLocal: [expired, boundary], remoteChanged: true,
  })
  assert.deepEqual(mergeRecords([expired], [], 'id', now), {
    merged: [], toLocal: [], remoteChanged: false,
  })
})

test('syncNow uploads new metadata, vocab and paper bodies on the first sync', async () => {
  const paper = meta('p1', now - 1, {
    title: 'Paper', sections: [{ heading: 'Intro' }], pdf: new Uint8Array([1, 2]).buffer,
  })
  const entry = word('term', now - 1, { srs: { reps: 3 } })
  const store = makeStore({ papers: [paper], words: [entry] })
  const api = makeApi()
  const progress = []

  assert.deepEqual(await syncNow({ api, store, onProgress: event => progress.push(event) }), {
    papers: { pulled: 0, pushed: 1 },
    words: { pulled: 0, pushed: 1 },
    files: { downloaded: 0, uploaded: 1 },
  })
  assert.deepEqual(api.puts, [
    { name: FILES.library, body: { version: 1, papers: [meta('p1', now - 1, { title: 'Paper', hasPdf: true })] } },
    { name: FILES.vocab, body: { version: 1, words: [entry] } },
    { name: FILES.paper('p1'), body: meta('p1', now - 1, { title: 'Paper', sections: paper.sections }) },
  ])
  assert.equal(Object.hasOwn(api.puts[2].body, 'pdf'), false)
  assert.deepEqual(progress, [
    { step: 'merge', done: 0, total: 1 },
    { step: 'merge', done: 1, total: 1 },
    { step: 'papers', done: 0, total: 1 },
    { step: 'papers', done: 1, total: 1 },
  ])
})

test('syncNow pulls both indexes and fills a stub when the body exists', async () => {
  const paper = meta('p1', now - 1, { title: 'Remote', hasPdf: true })
  const body = { ...paper, sections: [{ heading: 'Remote intro' }] }
  const pending = meta('p2', now - 1)
  const entry = word('term', now - 1, { srs: { reps: 5 } })
  const api = makeApi({
    [FILES.library]: { version: 1, papers: [paper, pending] },
    [FILES.vocab]: { version: 1, words: [entry] },
    [FILES.paper('p1')]: body,
  })
  const store = makeStore()
  const save = store.savePaperFromSync
  store.savePaperFromSync = async (paper, options) => {
    assert.equal((await store.getPaper(paper.id)).stub, true)
    return save(paper, options)
  }

  assert.deepEqual(await syncNow({ api, store }), {
    papers: { pulled: 2, pushed: 0 },
    words: { pulled: 1, pushed: 0 },
    files: { downloaded: 1, uploaded: 0 },
  })
  const { syncBody, ...stored } = await store.getPaper('p1')
  assert.equal(syncBody.pending, false)
  assert.deepEqual(stored, body)
  assert.equal((await store.getPaper('p2')).stub, true)
  assert.deepEqual((await store.exportSyncState()).words, [entry])
  assert.deepEqual(api.gets, [FILES.library, FILES.vocab, FILES.paper('p1')])
  assert.deepEqual(api.puts, [])
})

test('syncNow keeps newer metadata when the downloaded body lags the index', async () => {
  const newerMeta = meta('p1', now, { title: 'New title', openedAt: now, progress: 0.5 })
  const olderBody = meta('p1', now - 1, { title: 'Old title', progress: 0, sections: ['Body'] })
  const api = makeApi({
    [FILES.library]: { version: 1, papers: [newerMeta] },
    [FILES.paper('p1')]: olderBody,
  })
  const store = makeStore()
  await syncNow({ api, store })
  const { syncBody, ...stored } = await store.getPaper('p1')
  assert.equal(syncBody.pending, false)
  assert.deepEqual(stored, { ...olderBody, ...newerMeta })
})

test('syncNow reuploads a locally updated full paper and skips a current file', async () => {
  const original = meta('p1', now - 1)
  const edited = meta('p1', now + 1, { title: 'Edited', sections: ['New body'] })
  const unchanged = meta('p2', now, { sections: ['Same body'] })
  const api = makeApi({
    [FILES.library]: { version: 1, papers: [original, meta('p2', now)] },
    [FILES.paper('p1')]: original,
    [FILES.paper('p2')]: unchanged,
  })
  const store = makeStore({ papers: [edited, unchanged] })

  assert.deepEqual(await syncNow({ api, store }), {
    papers: { pulled: 0, pushed: 1 },
    words: { pulled: 0, pushed: 0 },
    files: { downloaded: 0, uploaded: 1 },
  })
  assert.deepEqual(api.puts.map(({ name }) => name), [FILES.library, FILES.paper('p1')])
  assert.deepEqual(api.puts[1].body, edited)
})

test('syncNow clears expired remote tombstones without reading deleted paper files', async () => {
  const deletedAt = Date.now() - TOMBSTONE_TTL - 1000
  const tombstone = meta('gone', deletedAt, { deletedAt })
  const api = makeApi({
    [FILES.library]: { version: 1, papers: [tombstone] },
    [FILES.paper('gone')]: { id: 'gone', sections: ['Old body'] },
  })
  const store = makeStore({ papers: [{ id: 'gone', sections: ['Old body'] }] })

  const result = await syncNow({ api, store })
  assert.deepEqual(result.papers, { pulled: 1, pushed: 0 })
  assert.deepEqual(result.files, { downloaded: 0, uploaded: 0 })
  assert.equal(await store.getPaper('gone'), undefined)
  assert.deepEqual(api.gets, [FILES.library, FILES.vocab])
  assert.deepEqual(api.puts, [{ name: FILES.library, body: { version: 1, papers: [] } }])
})

test('syncNow propagates failures and retries a missing body after the index write succeeds', async () => {
  const store = makeStore({ papers: [meta('p1', now, { sections: ['Body'] })] })
  const api = makeApi()
  const put = api.put
  const failure = new Error('paper upload failed')
  api.put = async (name, body) => {
    if (name === FILES.paper('p1')) throw failure
    await put(name, body)
  }

  await assert.rejects(syncNow({ api, store }), error => error === failure)
  assert.deepEqual(api.puts.map(({ name }) => name), [FILES.library])

  api.put = put
  const result = await syncNow({ api, store })
  assert.deepEqual(result.papers, { pulled: 0, pushed: 0 })
  assert.deepEqual(result.files, { downloaded: 0, uploaded: 1 })
  assert.deepEqual(api.puts.map(({ name }) => name), [FILES.library, FILES.paper('p1')])
})

test('syncNow carries account settings with last-write-wins', async () => {
  const store = makeStore()
  let local = { updatedAt: 5, data: { llm: { key: 'local-key' } } }
  const settings = { get: () => local, apply: value => { const newer = local.updatedAt > value.updatedAt; if (!newer) local = value; return { pulled: !newer, localNewer: newer } } }

  const api = makeApi()
  let result = await syncNow({ api, store, settings })
  assert.equal(result.settings, 'pushed')
  assert.deepEqual(api.puts.find(({ name }) => name === FILES.settings).body, { version: 1, ...local })

  api.set(FILES.settings, { version: 1, updatedAt: 9, data: { llm: { key: 'other-machine' } } })
  result = await syncNow({ api, store, settings })
  assert.equal(result.settings, 'pulled')
  assert.equal(local.data.llm.key, 'other-machine')

  result = await syncNow({ api, store, settings })
  assert.equal(result.settings, null)
  result = await syncNow({ api, store })
  assert.equal('settings' in result, false)
})

test('syncNow pushes local sections that are newer than the account copy', async () => {
  const store = makeStore()
  let local = { updatedAt: 20, data: { folders: { at: 20, value: ['精读'] } } }
  const settings = { get: () => local, apply: () => ({ pulled: true, localNewer: true }) }
  const api = makeApi({ [FILES.settings]: { version: 1, updatedAt: 10, data: { llm: { at: 10, value: { key: 'k' } } } } })
  const result = await syncNow({ api, store, settings })
  assert.equal(result.settings, 'merged')
  assert.equal(api.puts.filter(({ name }) => name === FILES.settings).length, 1)
})

test('promotes a local trial without overwriting the existing cloud body', async () => {
  const paper = meta('same-id', 10, { title: 'Cloud title', hasPdf: true })
  const remoteBody = { ...paper, sections: ['cloud body'] }
  const api = makeApi({
    [FILES.library]: { version: 1, papers: [paper] },
    [FILES.paper(paper.id)]: remoteBody,
  }, 10)
  const pdf = new Uint8Array([3, 2, 1]).buffer
  const sections = ['trial body']
  const store = makeStore({ papers: [{ ...paper, title: 'Trial title', trial: true, contentUpdatedAt: 20, sections, pdf }] })
  const result = await syncNow({ api, store })
  assert.deepEqual(result.files, { uploaded: 0, downloaded: 0 })
  const promoted = await store.getPaper(paper.id)
  assert.equal(promoted.trial, false)
  assert.equal(promoted.title, 'Cloud title')
  assert.deepEqual(promoted.pdf, pdf)
  assert.deepEqual(promoted.sections, sections)
  assert.deepEqual(await api.get(FILES.paper(paper.id)), remoteBody)
})

test('pulls the cloud tombstone while keeping a local trial out of sync', async t => {
  t.mock.method(Date, 'now', () => now)
  const deleted = { id: 'same-id', deletedAt: now - 1, updatedAt: now - 1, hasPdf: false }
  const trial = { ...meta(deleted.id, now), trial: true, sections: ['trial body'] }
  const api = makeApi({ [FILES.library]: { version: 1, papers: [deleted] } })
  const store = makeStore({ papers: [trial] })
  const result = await syncNow({ api, store })
  assert.equal(result.papers.pulled, 1)
  assert.deepEqual(await store.getPaper(trial.id), trial)
  assert.deepEqual((await store.exportSyncState()).papers, [])
  assert.deepEqual(api.puts, [])
});

test('downloads a newer assist and original view into a device that already has the paper', async () => {
  const local = meta('p1', now - 20, { title: 'Parsed title', contentUpdatedAt: now - 20, sections: ['Local'] })
  const remote = { ...local, title: 'Original cloud title', updatedAt: now - 10, contentUpdatedAt: now - 10,
    sections: ['Cloud parse'], assist: { key: assistKey(local), showOriginal: true, at: now - 15, updatedAt: now - 10 },
    reflowOriginal: { title: 'Original cloud title' } }
  const api = makeApi({
    [FILES.library]: { papers: [meta(local.id, remote.updatedAt, { title: remote.title, assistUpdatedAt: now - 10 })] },
    [FILES.paper(local.id)]: remote,
  })
  const store = makeStore({ papers: [local] })
  assert.deepEqual((await syncNow({ api, store })).files, { downloaded: 1, uploaded: 0 })
  const saved = await store.getPaper(local.id)
  assert.equal(saved.title, remote.title)
  assert.deepEqual(saved.sections, remote.sections)
  assert.deepEqual(saved.assist, remote.assist)
  assert.deepEqual(saved.reflowOriginal, remote.reflowOriginal)
  api.gets.length = 0
  assert.deepEqual((await syncNow({ api, store })).files, { downloaded: 0, uploaded: 0 })
  assert.ok(!api.gets.includes(FILES.paper(local.id)))
})

test('keeps the newest highlights when a separate edit advances the body clock', async () => {
  const olderAnalysis = { version: 1, at: now - 30, model: 'model', data: { metrics: [] } }
  const highlights = { ...olderAnalysis, at: now - 10, data: { metrics: [{ blockId: 'b2', quote: 'Nine samples' }] } }
  const local = meta('p1', now, { title: 'Paper', sections: ['Body'], contentUpdatedAt: now, highlights: olderAnalysis })
  const remote = { ...local, updatedAt: now - 5, contentUpdatedAt: now - 5, highlights }
  const api = makeApi({ [FILES.paper(local.id)]: remote }, now + 1)
  const store = makeStore({ papers: [local] })
  await syncNow({ api, store })
  assert.deepEqual((await store.getPaper(local.id)).highlights, highlights)
  assert.deepEqual((await api.get(FILES.paper(local.id))).highlights, highlights)
})

test('sync only keeps highlights anchored to the selected parse and omits lookup UI state', async () => {
  const currentHighlights = { version: 1, parseVersion: 6, at: now - 20, data: { metrics: [] } }
  const local = meta('p1', now, { title: 'Paper', sections: ['New parse'], parseVersion: 6,
    contentUpdatedAt: now, highlights: currentHighlights,
    wordCache: { means: { meaning: 'method', reusedFromPaper: true } } })
  const remote = { ...local, sections: ['Old parse'], parseVersion: 5, contentUpdatedAt: now + 5,
    highlights: { ...currentHighlights, parseVersion: 5, at: now + 5 } }
  const api = makeApi({ [FILES.paper(local.id)]: remote }, now + 10)
  const store = makeStore({ papers: [local] })
  await syncNow({ api, store })
  assert.deepEqual((await store.getPaper(local.id)).highlights, currentHighlights)
  const uploaded = await api.get(FILES.paper(local.id))
  assert.deepEqual(uploaded.highlights, currentHighlights)
  assert.deepEqual(uploaded.wordCache, { means: { meaning: 'method' } })

  const reparsed = { ...uploaded, parseVersion: 7, sections: ['Third parse'], contentUpdatedAt: now + 15 }
  api.set(FILES.paper(local.id), reparsed, now + 20)
  await syncNow({ api, store })
  const saved = await store.getPaper(local.id)
  assert.equal(saved.parseVersion, 7)
  assert.equal(saved.highlights, undefined)
})

test('merges a remote undo with newer local caches and retries the merged body upload', async () => {
  const local = meta('p1', now + 10, { title: 'Corrected title', parseVersion: 6, contentUpdatedAt: now + 10,
    sections: ['Local parse'], progress: 0.7, analysis: { oneLine: 'Local analysis' },
    wordCache: { local: { meaning: 'local' } } })
  local.assist = { key: assistKey(local), at: now - 20, showOriginal: false }
  local.reflowOriginal = { title: 'Local raw title' }
  const remote = { ...local, title: 'Cloud raw title', sections: ['Cloud parse'],
    reflowOriginal: { title: 'Cloud raw title' }, assist: { ...local.assist, updatedAt: now - 5, showOriginal: true },
    analysis: null, wordCache: { remote: { meaning: 'remote' } }, contentUpdatedAt: now - 5, updatedAt: now - 5 }
  const api = makeApi({ [FILES.paper(local.id)]: remote })
  const store = makeStore({ papers: [local] })
  const put = api.put
  api.put = async (name, value) => {
    if (name === FILES.paper(local.id)) throw Error('upload interrupted')
    await put(name, value)
  }
  await assert.rejects(syncNow({ api, store }), /upload interrupted/)
  const saved = await store.getPaper(local.id)
  assert.equal(saved.syncBody.pending, true)
  assert.equal(saved.title, 'Cloud raw title')
  assert.equal(saved.assist.showOriginal, true)
  assert.deepEqual(saved.reflowOriginal, remote.reflowOriginal)
  assert.deepEqual(saved.sections, remote.sections)
  assert.deepEqual(saved.wordCache, { ...remote.wordCache, ...local.wordCache })
  assert.deepEqual(saved.analysis, local.analysis)
  assert.equal(saved.progress, local.progress)
  api.put = put
  assert.equal((await syncNow({ api, store })).files.uploaded, 1)
  const pushed = await api.get(FILES.paper(local.id))
  assert.deepEqual(pushed.assist, saved.assist)
  assert.equal(pushed.syncBody, undefined)
  assert.equal((await api.get(FILES.library)).papers[0].title, 'Cloud raw title')
  assert.equal((await syncNow({ api, store })).files.uploaded, 0)
})
