import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  applySyncState, exportSyncState, getPaper, listPapers, mergeFromDatabase, savePaper, savePaperFromSync, touchPaper, useDatabase,
} from '../public/core/store.js'
import { assistKey, assistedReflow, rawReflow, withReflowAssist } from '../public/core/reflow-assist.js'

function useTestDatabases(t, fixtures) {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB')
  useDatabase('account')
  t.after(() => {
    useDatabase('marginalia')
    if (original) Object.defineProperty(globalThis, 'indexedDB', original)
    else delete globalThis.indexedDB
  })
  const databases = new Map(Object.entries(fixtures).map(([name, { papers, vocab = [] }]) => [name, {
    papers: new Map(papers.map(paper => [paper.id, structuredClone(paper)])),
    vocab: new Map(vocab.map(word => [word.word, structuredClone(word)])),
  }]))
  globalThis.indexedDB = {
    open(name) {
      const tables = databases.get(name)
      const request = {
        result: {
          close() {},
          transaction(_stores, mode) {
            const tx = {
              objectStore(table) {
                const records = tables[table]
                return {
                  getAll: () => ({ result: structuredClone([...records.values()]) }),
                  get(key) {
                    const request = { result: structuredClone(records.get(key)) }
                    queueMicrotask(() => request.onsuccess?.())
                    return request
                  },
                  put(record) {
                    assert.equal(mode, 'readwrite')
                    records.set(record.id ?? record.word, structuredClone(record))
                  },
                }
              },
              abort() {},
            }
            setImmediate(() => tx.oncomplete())
            return tx
          },
        },
      }
      queueMicrotask(() => request.onsuccess())
      return request
    },
  }
}

test('keeps trials available locally while excluding them from the shelf and sync export', async t => {
  const pdf = new Uint8Array([1, 2, 3]).buffer
  const papers = [
    { id: 'trial', title: 'Trial', trial: true, openedAt: 10, progress: 0.7, pdf },
    { id: 'legacy', title: 'Legacy', updatedAt: 11, pdf },
    { id: 'promoted', title: 'Promoted', trial: false, folders: ['Reading'], updatedAt: 12, pdf },
    { id: 'deleted', deletedAt: 13, updatedAt: 13 },
  ]
  const vocab = [{ word: 'method', paperId: 'trial' }]
  useTestDatabases(t, { account: { papers, vocab } })

  assert.deepEqual((await listPapers()).map(paper => paper.id), ['promoted', 'legacy'])
  const local = await listPapers({ includeTrials: true })
  assert.equal(local.find(paper => paper.id === 'trial').progress, 0.7)
  const exported = await exportSyncState()
  assert.deepEqual(exported.papers.map(paper => paper.id), ['legacy', 'promoted', 'deleted'])
  assert.deepEqual(exported.papers[1].folders, ['Reading'])
  assert.equal(exported.papers[0].hasPdf, true)
  assert.equal(exported.papers[2].deletedAt, 13)
  assert.deepEqual(exported.words, vocab)
})

const pdf = new Uint8Array([1, 2, 3]).buffer
const sections = [{ title: 'Local reflow' }]
const trialPaper = id => ({ id, title: 'Trial', trial: true, updatedAt: 30, contentUpdatedAt: 30, pdf, sections, parseVersion: 5 })

test('cloud index promotes a newer local trial without losing cached PDF or reflow', async t => {
  useTestDatabases(t, { account: { papers: [trialPaper('live'), trialPaper('deleted')] } })
  await applySyncState({ papers: [
    { id: 'live', title: 'Cloud title', folders: ['Reading'], updatedAt: 10 },
    { id: 'deleted', deletedAt: 40, updatedAt: 40 },
  ] })

  const promoted = await getPaper('live')
  assert.equal(promoted.trial, false)
  assert.equal(promoted.title, 'Cloud title')
  assert.deepEqual(promoted.folders, ['Reading'])
  assert.deepEqual(promoted.pdf, pdf)
  assert.deepEqual(promoted.sections, sections)
  assert.equal(promoted.contentUpdatedAt, 0)
  assert.deepEqual(await getPaper('deleted'), trialPaper('deleted'))
  assert.deepEqual((await listPapers()).map(paper => paper.id), ['live'])
  assert.equal((await touchPaper('deleted', { progress: 0.7 })).trial, true)
  assert.equal((await getPaper('deleted')).progress, 0.7)
});

test('cloud body can promote a local trial and retains its local cache', async t => {
  useTestDatabases(t, { account: { papers: [trialPaper('body')] } })
  await savePaperFromSync({ id: 'body', title: 'Cloud body', sections: ['Cloud reflow'], updatedAt: 10 })

  const promoted = await getPaper('body')
  assert.equal(promoted.trial, false)
  assert.equal(promoted.title, 'Cloud body')
  assert.deepEqual(promoted.pdf, pdf)
  assert.deepEqual(promoted.sections, sections)
});

test('merging guest papers promotes newer target trials and leaves target trials beside tombstones', async t => {
  useTestDatabases(t, {
    account: { papers: [trialPaper('live'), trialPaper('deleted')] },
    guest: { papers: [
      { id: 'live', title: 'Guest shelf', updatedAt: 10, stub: true },
      { id: 'deleted', deletedAt: 40, updatedAt: 40 },
      trialPaper('guest-trial'),
    ] },
  })
  assert.deepEqual(await mergeFromDatabase('guest'), { papers: 1, words: 0 })
  const promoted = await getPaper('live')
  assert.equal(promoted.trial, false)
  assert.equal(promoted.title, 'Guest shelf')
  assert.equal(promoted.stub, undefined)
  assert.deepEqual(promoted.pdf, pdf)
  assert.deepEqual(promoted.sections, sections)
  assert.deepEqual(await getPaper('deleted'), trialPaper('deleted'))
  assert.equal(await getPaper('guest-trial'), undefined)
});

test('round-trips the original view and its front matter through paper storage and sync metadata', async t => {
  const paper = {
    id: 'layout', title: 'Journal', abstract: 'Original abstract', parseVersion: 6,
    sections: [{ id: 's1', title: 'Intro', blocks: [
      { type: 'p', text: 'Corrected title' }, { type: 'p', text: 'Author' },
    ] }],
  }
  const proof = { key: assistKey(paper), frontVersion: 2, at: 20, ops: { title: ['b3'], authors: ['b4'] } }
  useTestDatabases(t, { account: { papers: [withReflowAssist(paper, proof)] } })
  assert.equal((await getPaper(paper.id)).title, 'Corrected title')

  await savePaper({ id: paper.id }, { existingOnly: true, update: fresh =>
    withReflowAssist(fresh, { ...fresh.assist, showOriginal: true, updatedAt: 30 }),
  })
  const saved = JSON.parse(JSON.stringify(await getPaper(paper.id)))
  assert.equal(saved.assist.showOriginal, true)
  assert.equal(saved.title, 'Journal')
  assert.equal(saved.authors, '')
  assert.equal(saved.abstract, 'Original abstract')
  assert.equal((await exportSyncState()).papers[0].title, 'Journal')

  const restored = withReflowAssist(saved, { ...saved.assist, showOriginal: false })
  assert.equal(restored.title, 'Corrected title')
  assert.equal(restored.authors, 'Author')
  assert.equal(rawReflow(restored).authors, '')
  assert.equal(assistedReflow(rawReflow(restored), restored.assist).sections[0].blocks.length, 0)
})

test('cloud assist and its parse replace a trial cache together', async t => {
  useTestDatabases(t, { account: { papers: [trialPaper('body')] } })
  const body = {
    id: 'body', title: 'Cloud title', sections: ['Cloud reflow'], parseVersion: 6,
    reflowOriginal: { title: 'Raw cloud title' }, updatedAt: 10,
  }
  body.assist = { key: assistKey(body), showOriginal: false }
  await savePaperFromSync(body)
  const saved = await getPaper(body.id)
  assert.deepEqual(saved.sections, body.sections)
  assert.deepEqual(saved.assist, body.assist)
  assert.deepEqual(saved.reflowOriginal, body.reflowOriginal)
  assert.deepEqual(saved.pdf, pdf)
})
