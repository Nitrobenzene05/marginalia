import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { pathToFileURL } from 'node:url';

const localFetch = globalThis.fetch;
const fakeKey = randomUUID();
const secretFile = 'outside the static roots';
const assets = {
  'index.html': ['text/html', '<h1>Marginalia</h1>'],
  'app.js': ['text/javascript', 'export {};'],
  'app.mjs': ['text/javascript', 'export {};'],
  'app.css': ['text/css', 'body { margin: 0; }'],
  'icon.svg': ['image/svg+xml', '<svg/>'],
  'image.png': ['image/png', 'test image'],
  'font.woff2': ['font/woff2', 'test font'],
  'data.json': ['application/json', '{}'],
  'app.js.map': ['application/json', '{}'],
};

let fixture;
let server;
let base;
let upstream;
let upstreamBase;
let upstreamRequests = [];
let releaseStream;
let mockRemote;
const previousDataDir = process.env.MARGINALIA_DATA;

async function listen(instance) {
  await new Promise((resolve, reject) => {
    instance.once('error', reject);
    instance.listen(0, '127.0.0.1', resolve);
  });
  return 'http://127.0.0.1:' + instance.address().port;
}

async function close(instance) {
  if (!instance?.listening) return;
  await new Promise(resolve => {
    instance.close(resolve);
    instance.closeAllConnections();
  });
}

before(async () => {
  // Keep the tests independent of files being built by the other tasks.
  fixture = await mkdtemp(path.join(tmpdir(), 'marginalia-server-'));
  const publicDir = path.join(fixture, 'public');
  const vendorDir = path.join(fixture, 'node_modules', 'pdfjs-dist', 'build');
  await Promise.all([mkdir(publicDir), mkdir(vendorDir, { recursive: true })]);
  await Promise.all([
    copyFile(new URL('../server.mjs', import.meta.url), path.join(fixture, 'server.mjs')),
    writeFile(path.join(fixture, 'pdf-resolve.mjs'),
      'export { createPdfService } from ' + JSON.stringify(new URL('../pdf-resolve.mjs', import.meta.url).href) + ';\n'),
    copyFile(new URL('../google.mjs', import.meta.url), path.join(fixture, 'google.mjs')),
    copyFile(new URL('../folder-sync.mjs', import.meta.url), path.join(fixture, 'folder-sync.mjs')),
    writeFile(path.join(fixture, 'package.json'), secretFile),
    writeFile(path.join(vendorDir, '..', 'package.json'), secretFile),
    writeFile(path.join(vendorDir, 'pdf.mjs'), 'export const vendor = true;'),
    symlink(path.join(fixture, 'node_modules'), path.join(publicDir, 'outside'), 'junction'),
    ...Object.entries(assets).map(([name, [, body]]) => writeFile(path.join(publicDir, name), body)),
  ]);

  upstream = http.createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = Buffer.concat(chunks).toString();
    const { model, stream } = JSON.parse(body);
    upstreamRequests.push({
      url: request.url,
      method: request.method,
      hasAuthorization: request.headers.authorization === 'Bearer ' + fakeKey,
      body,
    });

    if (stream) {
      response.writeHead(200, { 'Content-Type': 'text/event-stream' });
      response.write('data: {"piece":1}\n\n');
      await new Promise(resolve => { releaseStream = resolve; });
      response.end('data: [DONE]\n\n');
      return;
    }

    if (model === 'upstream-error') {
      response.writeHead(429, { 'Content-Type': 'text/plain' }).end('upstream rate limit');
      return;
    }

    response.writeHead(200, { 'Content-Type': 'application/json' }).end('{"choices":[]}');
  });
  upstreamBase = await listen(upstream);

  globalThis.fetch = (input, init) => {
    const url = new URL(input);
    if (url.origin === upstreamBase) return localFetch(input, init);
    if (mockRemote) return mockRemote(url, init);
    throw new Error('Unexpected remote request in offline test');
  };

  const { createServer } = await import(pathToFileURL(path.join(fixture, 'server.mjs')).href);
  process.env.MARGINALIA_DATA = path.join(fixture, 'data');
  server = createServer({
    pdfFetch: (url, init) => globalThis.fetch(url, init),
    pdfLookup: async () => [{ address: '8.8.8.8', family: 4 }],
  });
  assert.equal(server.listening, false);
  base = await listen(server);
});

after(async () => {
  globalThis.fetch = localFetch;
  if (previousDataDir === undefined) delete process.env.MARGINALIA_DATA;
  else process.env.MARGINALIA_DATA = previousDataDir;
  releaseStream?.();
  await Promise.all([close(server), close(upstream)]);
  if (fixture) await rm(fixture, { recursive: true, force: true });
});

test('serves the index and static assets with their content types', async () => {
  for (const [name, [type, body]] of Object.entries(assets)) {
    const pathname = name === 'index.html' ? '/' : '/' + name;
    const response = await localFetch(base + pathname + '?cache=1');
    assert.equal(response.status, 200, pathname);
    assert.equal(response.headers.get('content-type').split(';')[0], type);
    assert.equal(await response.text(), body);
  }

  const response = await localFetch(base + '/missing.js');
  assert.equal(response.status, 404);
  await response.text();
});

test('blocks paths outside public and the vendor directory', async () => {
  for (const pathname of [
    '/../package.json',
    '/%2e%2e%2fpackage.json',
    '/..%5cpackage.json',
    '/vendor/pdfjs/%2e%2e%2fpackage.json',
    '/outside/pdfjs-dist/package.json',
  ]) {
    const response = await localFetch(base + pathname);
    assert.ok([403, 404].includes(response.status), pathname);
    assert.ok(!(await response.text()).includes(secretFile), pathname);
  }
});

test('maps PDF.js assets to its build directory', async () => {
  const response = await localFetch(base + '/vendor/pdfjs/pdf.mjs');
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /^text\/javascript/);
  assert.equal(await response.text(), 'export const vendor = true;');
});

function chat(options = {}) {
  const { headers, body = '{}', signal } = options;
  return localFetch(base + '/api/chat', { method: 'POST', headers, body, signal });
}

async function assertApiError(response, status) {
  assert.equal(response.status, status);
  assert.match(response.headers.get('content-type'), /^application\/json/);
  const payload = await response.json();
  assert.deepEqual(Object.keys(payload), ['error']);
  assert.match(payload.error, /[\u3400-\u9fff]/u);
  return payload.error;
}

test('validates chat credentials, base URL, and JSON', async () => {
  assert.equal(await assertApiError(await chat(), 401), '缺少 API Key');
  for (const invalidBase of ['not-a-url', 'file:///tmp/api', 'ftp://localhost']) {
    const headers = { 'x-llm-key': fakeKey, 'x-llm-base': invalidBase };
    await assertApiError(await chat({ headers }), 400);
  }
  const headers = { 'x-llm-key': fakeKey, 'x-llm-base': upstreamBase };
  await assertApiError(await chat({ headers, body: '{' }), 400);
});

test('forwards unchanged chat JSON with Bearer authorization and normalizes the base path', async () => {
  const body = '{ "model": "fixture",\n  "messages": [] }';
  upstreamRequests = [];
  for (const suffix of ['/', '/v1', '/v1/']) {
    const headers = { 'x-llm-key': fakeKey, 'x-llm-base': upstreamBase + suffix };
    const response = await chat({ headers, body });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { choices: [] });
  }

  assert.deepEqual(upstreamRequests.map(request => request.url), [
    '/chat/completions', '/v1/chat/completions', '/v1/chat/completions',
  ]);
  for (const request of upstreamRequests) {
    assert.equal(request.method, 'POST');
    assert.equal(request.hasAuthorization, true, 'upstream received Bearer authorization');
    assert.equal(request.body, body);
  }
});

test('uses the DeepSeek endpoint when the chat base is omitted', async t => {
  const requested = [];
  mockRemote = (url, init) => {
    requested.push(url.href);
    assert.equal(init.headers.Authorization === 'Bearer ' + fakeKey, true);
    return new Response('{"choices":[]}', { headers: { 'Content-Type': 'application/json' } });
  };
  t.after(() => { mockRemote = undefined; });

  const response = await chat({ headers: { 'x-llm-key': fakeKey } });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { choices: [] });
  assert.deepEqual(requested, ['https://api.deepseek.com/chat/completions']);
});

test('lists models through the proxy and lets only local servers skip the key', async t => {
  const requested = [];
  mockRemote = (url, init) => {
    requested.push([url.href, init.headers.Authorization, init.headers['x-api-key']]);
    const body = url.hostname === 'generativelanguage.googleapis.com'
      ? { data: [{ id: 'models/gemini-b' }, { id: 'models/gemini-a' }] }
      : { data: [{ id: 'm-2' }, { id: 'm-1' }, { id: 'm-1' }] };
    return new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });
  };
  t.after(() => { mockRemote = undefined; });
  const models = headers => localFetch(base + '/api/models', { method: 'POST', headers });

  let response = await models({ 'x-llm-key': fakeKey, 'x-llm-base': 'https://api.example.com/v1/' });
  assert.deepEqual(await response.json(), { models: ['m-1', 'm-2'] });
  response = await models({ 'x-llm-key': fakeKey, 'x-llm-base': 'https://generativelanguage.googleapis.com/v1beta/openai' });
  assert.deepEqual(await response.json(), { models: ['gemini-a', 'gemini-b'] });
  response = await models({ 'x-llm-key': fakeKey, 'x-llm-base': 'https://api.anthropic.com/v1' });
  assert.equal(response.status, 200);
  await response.json();
  assert.deepEqual(requested, [
    ['https://api.example.com/v1/models', 'Bearer ' + fakeKey, undefined],
    ['https://generativelanguage.googleapis.com/v1beta/openai/models', 'Bearer ' + fakeKey, undefined],
    ['https://api.anthropic.com/v1/models', 'Bearer ' + fakeKey, fakeKey],
  ]);

  await assertApiError(await models({ 'x-llm-base': 'https://api.example.com/v1' }), 401);
  // The fixture upstream listens on 127.0.0.1, standing in for Ollama / LM Studio.
  upstreamRequests = [];
  response = await chat({ headers: { 'x-llm-base': upstreamBase + '/v1' }, body: '{"model":"local"}' });
  assert.equal(response.status, 200);
  await response.json();
  assert.equal(upstreamRequests.at(-1).url, '/v1/chat/completions');
});

test('preserves the upstream error status and response body', async () => {
  const headers = { 'x-llm-key': fakeKey, 'x-llm-base': upstreamBase };
  const response = await chat({ headers, body: '{"model":"upstream-error"}' });
  assert.equal(response.status, 429);
  assert.equal(response.headers.get('content-type'), 'text/plain');
  assert.equal(await response.text(), 'upstream rate limit');
});

test('streams SSE events before the upstream ends', async () => {
  const headers = { 'x-llm-key': fakeKey, 'x-llm-base': upstreamBase };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await chat({ headers, body: '{"stream":true}', signal: controller.signal });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), 'text/event-stream');

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let received = '';
    while (!received.includes('\n\n')) {
      const { value, done } = await reader.read();
      assert.equal(done, false);
      received += decoder.decode(value, { stream: true });
    }
    assert.equal(received, 'data: {"piece":1}\n\n');
    releaseStream();
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      received += decoder.decode(value, { stream: true });
    }
    assert.equal(received + decoder.decode(), 'data: {"piece":1}\n\ndata: [DONE]\n\n');
  } finally {
    clearTimeout(timer);
    releaseStream?.();
  }
});

test('rejects a non-HTTPS PDF URL and an invalid arXiv ID', async () => {
  await assertApiError(await localFetch(base + '/api/fetch?url=http://example.test/paper.pdf'), 400);
  await assertApiError(await localFetch(base + '/api/arxiv?id=invalid'), 400);
  await assertApiError(await localFetch(base + '/api/chat'), 405);
  await assertApiError(await localFetch(base + '/api/unknown'), 404);
});

test('rewrites arXiv PDF links and follows HTTPS redirects', async t => {
  const followed = [];
  mockRemote = url => {
    followed.push(url.href);
    if (url.hostname === 'arxiv.org') {
      return new Response(null, { status: 302, headers: { Location: 'https://example.test/paper' } });
    }
    return new Response('%PDF-test', { headers: { 'Content-Type': 'application/octet-stream' } });
  };
  t.after(() => { mockRemote = undefined; });

  const response = await localFetch(base + '/api/fetch?url=https://arxiv.org/abs/2401.12345v2');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'application/pdf');
  assert.equal(await response.text(), '%PDF-test');
  assert.deepEqual(followed, ['https://arxiv.org/pdf/2401.12345v2', 'https://example.test/paper']);
});

test('rejects invalid PDFs, HTTP redirects, and oversized PDF responses', async t => {
  const oneMiB = new Uint8Array(1024 * 1024);
  oneMiB.set(Buffer.from('%PDF-'));
  mockRemote = url => {
    switch (url.pathname) {
      case '/html':
        return new Response('<h1>Not a PDF</h1>', { headers: { 'Content-Type': 'text/html' } });
      case '/downgrade':
        return new Response(null, { status: 302, headers: { Location: 'http://example.test/target' } });
      case '/declared-size':
        return new Response(null, { headers: { 'Content-Length': String(oneMiB.length * 60 + 1) } });
      case '/actual-size': {
        let chunks = 0;
        const body = new ReadableStream({
          pull(controller) {
            if (++chunks <= 61) controller.enqueue(oneMiB);
            else controller.close();
          },
        });
        return new Response(body, { headers: { 'Content-Type': 'application/pdf' } });
      }
      default:
        throw new Error('Unexpected URL after redirect');
    }
  };
  t.after(() => { mockRemote = undefined; });

  for (const [pathname, status] of [['/html', 422], ['/downgrade', 400], ['/declared-size', 413], ['/actual-size', 413]]) {
    await assertApiError(await localFetch(base + '/api/fetch?url=https://example.test' + pathname), status);
  }
});

test('parses arXiv metadata and distinguishes missing papers from invalid IDs', async t => {
  const xml = '<feed xmlns="http://www.w3.org/2005/Atom"><entry>' +
    '<id>http://arxiv.org/abs/hep-th/9901001v2</id>' +
    '<title> Test &amp; \n Notes </title><summary>A result &#x3B1;.</summary>' +
    '<author><name>Ada &amp; Co.</name></author><author><name>Lin</name></author>' +
    '<published>1999-01-01T00:00:00Z</published>' +
    "<arxiv:primary_category scheme='https://arxiv.org' term='hep-th'/>" +
    '<category term="hep-th"/><category term="math.GT"/>' +
    '<link href="http://arxiv.org/pdf/hep-th/9901001v2" title="pdf"/>' +
    '</entry></feed>';
  const requested = [];
  mockRemote = url => {
    assert.equal(url.origin + url.pathname, 'https://export.arxiv.org/api/query');
    const id = url.searchParams.get('id_list');
    requested.push(id);
    if (id === 'hep-th/9901001') return new Response(xml);
    return new Response('<feed/>');
  };
  t.after(() => { mockRemote = undefined; });

  const response = await localFetch(base + '/api/arxiv?id=hep-th%2F9901001');
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    id: 'hep-th/9901001v2',
    title: 'Test & Notes',
    authors: ['Ada & Co.', 'Lin'],
    summary: 'A result α.',
    categories: ['hep-th', 'math.GT'],
    primary: 'hep-th',
    published: '1999-01-01T00:00:00Z',
    pdfUrl: 'https://arxiv.org/pdf/hep-th/9901001v2',
  });
  await assertApiError(await localFetch(base + '/api/arxiv?id=2401.12345v2'), 404);
  await assertApiError(await localFetch(base + '/api/arxiv?id=2401.12345'), 404);
  assert.deepEqual(requested, ['hep-th/9901001', '2401.12345v2', '2401.12345']);
});
