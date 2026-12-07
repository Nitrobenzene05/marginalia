import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { cloudFolders, createFolderSyncHandler } from '../folder-sync.mjs';
import { folderSettings, pdfName, syncPdfs } from '../public/core/folder.js';

let root, server, base;

before(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'marginalia-folder-'));
  const handle = createFolderSyncHandler({ dataDir: path.join(root, 'data'), suggest: async () => [] });
  server = http.createServer((req, res) => handle(req, res, req.url.split('?', 1)[0]));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  base = 'http://127.0.0.1:' + server.address().port;
});
after(async () => {
  await new Promise(resolve => server.close(resolve));
  await rm(root, { recursive: true, force: true });
});

const call = (url, { method = 'GET', body, type = 'application/json', marker = true } = {}) => fetch(base + url, {
  method, body: body === undefined ? undefined : typeof body === 'string' || body instanceof Uint8Array ? body : JSON.stringify(body),
  headers: { ...(marker ? { 'X-Marginalia': '1' } : {}), ...(body !== undefined ? { 'Content-Type': type } : {}) },
});

test('folder sync refuses requests without the Marginalia marker and before a folder is chosen', async () => {
  assert.equal((await call('/api/folder/status', { marker: false })).status, 403);
  assert.deepEqual(await (await call('/api/folder/status')).json(), { folder: null, available: false });
  assert.equal((await call('/api/folder/list')).status, 409);
});

test('choosing a folder validates it, creates it on request, and remembers it', async () => {
  assert.equal((await call('/api/folder/config', { method: 'POST', body: { folder: 'relative/path' } })).status, 400);
  const missing = path.join(root, 'nope');
  assert.equal((await call('/api/folder/config', { method: 'POST', body: { folder: missing } })).status, 400);
  const dir = path.join(root, 'drive', 'Marginalia');
  const res = await call('/api/folder/config', { method: 'POST', body: { folder: dir, create: true } });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { folder: dir, available: true });
  assert.deepEqual(await readdir(dir), [], 'the write probe leaves nothing behind');
  // A fresh handler on the same data directory reads the saved choice.
  const again = createFolderSyncHandler({ dataDir: path.join(root, 'data') });
  const fake = { headers: { 'x-marginalia': '1' }, url: '/api/folder/status', method: 'GET' };
  const out = await new Promise(resolve => {
    const response = { writeHead() {}, setHeader() {}, end: text => resolve(JSON.parse(text)), headersSent: false };
    again(fake, response, '/api/folder/status');
  });
  assert.equal(out.folder, dir);
});

test('JSON and PDF files round-trip, and bad names or bodies are refused', async () => {
  const lib = { version: 1, papers: [{ id: 'a1', updatedAt: 5 }] };
  assert.equal((await call('/api/folder/file?name=library.json', { method: 'PUT', body: lib })).status, 200);
  assert.deepEqual(await (await call('/api/folder/file?name=library.json')).json(), lib);
  assert.equal((await call('/api/folder/file?name=missing.json')).status, 404);
  assert.equal((await call('/api/folder/file?name=../evil.json', { method: 'PUT', body: lib })).status, 400);
  assert.equal((await call('/api/folder/file?name=notes.txt', { method: 'PUT', body: lib })).status, 400);
  assert.equal((await call('/api/folder/file?name=bad.json', { method: 'PUT', body: '{nope', type: 'application/json' })).status, 400);

  const pdf = new TextEncoder().encode('%PDF-1.7 test');
  assert.equal((await call('/api/folder/file?name=pdf-a1.pdf', { method: 'PUT', body: pdf, type: 'application/octet-stream' })).status, 200);
  assert.equal((await call('/api/folder/file?name=pdf-a2.pdf', { method: 'PUT', body: 'not a pdf', type: 'application/octet-stream' })).status, 400);
  const back = new Uint8Array(await (await call('/api/folder/file?name=pdf-a1.pdf')).arrayBuffer());
  assert.deepEqual(back, pdf);

  const { files } = await (await call('/api/folder/list')).json();
  assert.deepEqual(files.map(f => f.name).sort(), ['library.json', 'pdf-a1.pdf']);
  assert.ok(files.every(f => !Number.isNaN(Date.parse(f.modifiedTime))));
  const dir = (await (await call('/api/folder/status')).json()).folder;
  assert.ok((await readdir(dir)).every(name => !name.endsWith('.tmp')), 'no temporary files remain');
  assert.equal((await readFile(path.join(dir, 'library.json'), 'utf8')), JSON.stringify(lib));
});

test('stopping folder sync forgets the folder but keeps its files', async () => {
  const dir = (await (await call('/api/folder/status')).json()).folder;
  const res = await call('/api/folder/config', { method: 'POST', body: { folder: '' } });
  assert.deepEqual(await res.json(), { folder: null, available: false });
  assert.ok((await readdir(dir)).includes('library.json'));
});

test('cloudFolders finds drive folders that exist and suggests a Marginalia subfolder', async () => {
  const home = path.join(root, 'home');
  await mkdir(path.join(home, 'Dropbox'), { recursive: true });
  const oneDrive = path.join(root, 'OneDrive');
  await mkdir(oneDrive);
  const found = await cloudFolders({ env: { OneDrive: oneDrive }, home, platform: 'linux' });
  assert.deepEqual(found.map(f => f.label), ['OneDrive', 'Dropbox']);
  assert.equal(found[1].folder, path.join(home, 'Dropbox', 'Marginalia'));
});

// Spec: plans/20261207-v80-spec.md §5
test('cloudFolders on macOS finds Google Drive, OneDrive and Dropbox under ~/Library/CloudStorage', async () => {
  const home = path.join(root, 'machome');
  const cloud = path.join(home, 'Library', 'CloudStorage');
  await mkdir(path.join(cloud, 'GoogleDrive-me@example.com', 'マイドライブ'), { recursive: true });
  await mkdir(path.join(cloud, 'OneDrive-Personal'), { recursive: true });
  await mkdir(path.join(cloud, 'Dropbox'), { recursive: true });
  const found = await cloudFolders({ env: {}, home, platform: 'darwin' });
  const roots = found.map(f => f.root);
  assert.ok(roots.includes(path.join(cloud, 'GoogleDrive-me@example.com', 'マイドライブ')));
  assert.ok(roots.includes(path.join(cloud, 'OneDrive-Personal')));
  assert.ok(roots.includes(path.join(cloud, 'Dropbox')));
  assert.equal(found.find(f => f.root.endsWith('Dropbox')).label, 'Dropbox');
  assert.equal(found.find(f => f.root.endsWith('OneDrive-Personal')).label, 'OneDrive');
});

test('folderSettings leaves the API key out unless allowed', () => {
  const record = { updatedAt: 3, data: { llm: { at: 3, value: { base: 'b', model: 'm', key: 'secret', syncKey: true } }, interests: { at: 1, value: [] } } };
  const safe = folderSettings(record, false);
  assert.equal(safe.data.llm.value.key, undefined);
  assert.equal(safe.data.llm.value.model, 'm');
  assert.equal(record.data.llm.value.key, 'secret', 'the original record is not changed');
  assert.equal(folderSettings(record, true), record);
  assert.equal(folderSettings(null, false), null);
});

test('syncPdfs uploads local PDFs once and downloads missing ones', async () => {
  const pdf = new TextEncoder().encode('%PDF local').buffer;
  const remotePdf = new TextEncoder().encode('%PDF remote').buffer;
  const papers = {
    a: { id: 'a', pdf },
    b: { id: 'b' },
    c: { id: 'c' },
    d: { id: 'd', pdf, deletedAt: 1 },
  };
  const remote = new Map([['pdf-b.pdf', remotePdf]]);
  const puts = [];
  const api = {
    list: async () => ({ files: [...remote.keys()].map(name => ({ name })) }),
    getBytes: async name => remote.get(name) ?? null,
    putBytes: async (name, bytes) => { puts.push(name); remote.set(name, bytes); },
  };
  const store = {
    currentDatabase: () => 'test-db',
    exportSyncState: async () => ({ papers: Object.values(papers).map(({ pdf, ...p }) => p) }),
    getPaper: async id => papers[id],
    savePaperFromSync: async ({ id, pdf: bytes }, { merge }) => { papers[id] = { ...merge(papers[id]), pdf: bytes }; },
  };
  assert.deepEqual(await syncPdfs({ api, store }), { uploaded: 1, downloaded: 1 });
  assert.deepEqual(puts, ['pdf-a.pdf']);
  assert.equal(papers.b.hasPdf, true);
  assert.equal(new TextDecoder().decode(papers.b.pdf), '%PDF remote');
  assert.deepEqual(await syncPdfs({ api, store }), { uploaded: 0, downloaded: 0 });
  assert.equal(pdfName('../x'), null);
});
