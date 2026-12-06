import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createServer } from '../server.mjs';
import { createPdfService, extractPdfLinks } from '../pdf-resolve.mjs';
import { resolvePdf } from '../public/core/pdf-resolve.js';
import { useLang, getLang } from '../public/core/i18n.js';
import { saveSettings } from '../public/core/llm.js';

const doi = '10.1234/test.paper';
const landing = 'https://journal.test/articles/work';
const pdfUrl = 'https://journal.test/files/work.pdf';
const pdf = '%PDF-1.7\nfixture';
const signal = () => new AbortController().signal;
const responsePdf = () => new Response(pdf, { headers: { 'Content-Type': 'application/octet-stream' } });
const html = body => new Response(body, { headers: { 'Content-Type': 'text/html' } });
const redirect = (location, cookies = []) => new Response(null, {
  status: 302, headers: [['Location', location], ...cookies.map(value => ['Set-Cookie', value])],
});
const lookup = async () => [{ address: '8.8.8.8', family: 4 }];

function service(mock, pdfLookup = lookup) {
  const calls = [];
  const pdfService = createPdfService({
    pdfLookup,
    pdfFetch(url, init) {
      assert.equal(init.redirect, 'manual');
      assert.equal(init.headers.Accept, 'application/pdf,text/html;q=0.9,*/*;q=0.8');
      assert.match(init.headers['User-Agent'], /Mozilla\/5\.0/);
      calls.push(url.href);
      return mock(url, init);
    },
  });
  return { ...pdfService, calls };
}

test('checks sources in order, skips Semantic Scholar 429 and Unpaywall without an email', async () => {
  const sources = [];
  const instance = service(url => {
    switch (url.hostname) {
      case 'arxiv.org': return new Response(null, { status: 404 });
      case 'api.openalex.org': return Response.json({
        best_oa_location: { pdf_url: 'https://repo.test/best.pdf' },
        locations: [{ pdf_url: 'https://repo.test/best.pdf' }, { pdf_url: 'https://repo.test/second.pdf' }],
      });
      case 'api.semanticscholar.org': return new Response(null, { status: 429 });
      case 'www.ebi.ac.uk': return Response.json({ resultList: { result: [{ doi, pmcid: 'PMC123' }] } });
      case 'europepmc.org': return responsePdf();
      default: return html('<html>not a PDF</html>');
    }
  });
  const result = await instance.resolve(new URLSearchParams({ pdf: pdfUrl, arxiv: '2401.12345', doi, landing }), {
    onStep: source => sources.push(source),
  });
  assert.deepEqual(sources, ['direct', 'arxiv', 'openalex', 'semantic-scholar', 'europe-pmc']);
  assert.deepEqual(instance.calls.map(href => new URL(href).hostname), [
    'journal.test', 'arxiv.org', 'api.openalex.org', 'repo.test', 'repo.test',
    'api.semanticscholar.org', 'www.ebi.ac.uk', 'europepmc.org',
  ]);
  assert.equal(result.source, 'europe-pmc');
  assert.equal(result.url, 'https://europepmc.org/articles/PMC123?pdf=render');
  assert.equal(result.tried[0].reason, 'not PDF');
  assert.equal(result.tried.find(step => step.source === 'semantic-scholar').reason, 'HTTP 429');
});

test('short-circuits on a genuine direct PDF and rejects a fake PDF MIME type', async () => {
  const instance = service(url => url.pathname === '/fake.pdf'
    ? new Response('<html>Paywall</html>', { headers: { 'Content-Type': 'application/pdf' } })
    : responsePdf());
  const result = await instance.resolve(new URLSearchParams({ pdf: pdfUrl, doi, landing }));
  assert.equal(result.source, 'direct');
  assert.deepEqual(instance.calls, [pdfUrl]);
  assert.equal(result.tried.length, 1);
  const fake = 'https://journal.test/fake.pdf';
  const invalid = await instance.resolve(new URLSearchParams({ pdf: fake }));
  assert.equal(invalid.tried[0].ok, false);
  await assert.rejects(instance.download(fake, signal()), { status: 422 });
});

test('arXiv resolves DOI IDs and requires an exact normalized title when searching', async () => {
  const instance = service(url => url.hostname === 'export.arxiv.org' ? new Response(
    '<feed><entry><id>http://arxiv.org/abs/2401.11111</id><title>Example Paper II</title></entry>' +
    '<entry><id>http://arxiv.org/abs/2401.22222v2</id><title>  Ｅxample \n PAPER </title></entry></feed>',
  ) : responsePdf());
  const fromDoi = await instance.resolve(new URLSearchParams({ doi: '10.48550/arXiv.2401.99999' }));
  const fromTitle = await instance.resolve(new URLSearchParams({ title: 'Example Paper' }));
  const withoutMatch = await instance.resolve(new URLSearchParams({ title: 'Sample Paper' }));
  assert.equal(fromDoi.url, 'https://arxiv.org/pdf/2401.99999');
  assert.equal(fromTitle.url, 'https://arxiv.org/pdf/2401.22222v2');
  assert.ok(!instance.calls.includes('https://arxiv.org/pdf/2401.11111'));
  assert.equal(withoutMatch.url, undefined);
});

test('uses DOI landing meta before alternate links and resolves relative URLs after redirects', async () => {
  const target = 'https://journal.test/articles/relative.pdf?x=1&y=2';
  const markup = "<META content='./relative.pdf?x=1&amp;y=2' name=CITATION_PDF_URL>" +
    '<link rel="alternate" type="application/pdf" href="/other">' +
    '<meta property="og:pdf" content="/ignored.pdf"><a href="/third.pdf">Read PDF</a>';
  const instance = service(url => {
    if (url.hostname === 'doi.org') return redirect(landing, ['doi=1; Path=/']);
    if (url.href === landing) return html(markup);
    if (url.href === target) return responsePdf();
    return new Response(null, { status: 404 });
  });
  const result = await instance.resolve(new URLSearchParams({ doi }));
  assert.equal(result.url, target);
  assert.equal(result.source, 'landing');
  assert.deepEqual(extractPdfLinks(markup, landing).map(link => link.href), [
    target, 'https://journal.test/other', 'https://journal.test/third.pdf',
  ]);
  assert.deepEqual(await instance.download(landing, signal()), Buffer.from(pdf));
  assert.equal(instance.calls.includes('https://journal.test/other'), false);
});

test('retains same-site cookies on redirects and from landing resolution to download', async () => {
  const start = 'https://www.journal.test/start';
  const moved = 'https://files.journal.test/articles/work';
  const token = randomUUID();
  let reads = 0;
  const instance = service((url, { headers }) => {
    if (url.href === start) return redirect(moved, [
      'visit=1; Domain=journal.test; Path=/', 'host=1; Path=/', 'invalid=1; Domain=test; Path=/',
    ]);
    if (url.href === moved) {
      assert.equal(headers.Cookie, 'visit=1');
      return new Response('<a href="' + pdfUrl + '">PDF</a>', {
        headers: { 'Content-Type': 'text/html', 'Set-Cookie': 'paper=1; Domain=journal.test; Path=/files' },
      });
    }
    if (url.href === pdfUrl) {
      reads++;
      if (!headers.Cookie?.includes('paper=1')) return html('<html>please visit the landing page</html>');
      assert.equal(headers.Cookie, 'paper=1; visit=1');
      return redirect('https://cdn.test/file.pdf');
    }
    assert.equal(headers.Cookie, undefined);
    return responsePdf();
  });
  const result = await instance.resolve(new URLSearchParams({ pdf: pdfUrl, landing: start }), { token });
  assert.equal(result.url, pdfUrl);
  assert.deepEqual(await instance.download(result.url, signal(), token), Buffer.from(pdf));
  assert.equal(reads, 3);
  await assert.rejects(instance.download(result.url, signal(), token), { status: 422 });
});

test('rejects HTTP, loopback, private and link-local addresses before connecting, including redirects', async () => {
  const instance = service(() => redirect('https://private.test/file'), async host => host === 'private.test'
    ? [{ address: '8.8.8.8', family: 4 }, { address: '192.168.10.1', family: 4 }]
    : [{ address: '2606:4700::1111', family: 6 }]);
  for (const target of [
    'http://journal.test/file', 'https://127.0.0.1/file', 'https://[::1]/file', 'https://[::ffff:127.0.0.1]/file',
    'https://169.254.169.254/file', 'https://[fe80::1]/file', 'https://private.test/file', 'https://localhost./file',
  ]) await assert.rejects(instance.download(target, signal()), { status: 400 });
  assert.deepEqual(instance.calls, []);
  await assert.rejects(instance.download(pdfUrl, signal()), { status: 400 });
  assert.deepEqual(instance.calls, [pdfUrl]);
});

test('Unpaywall sends a configured contact only to its API and keeps it out of tried', async () => {
  const contact = [randomUUID(), 'test.invalid'].join('@');
  const instance = service(url => {
    if (url.hostname === 'api.unpaywall.org') {
      assert.equal(url.searchParams.get('email'), contact);
      return Response.json({ best_oa_location: { url_for_pdf: pdfUrl } });
    }
    assert.equal(url.searchParams.has('email'), false);
    return url.href === pdfUrl ? responsePdf() : new Response(null, { status: 404 });
  });
  const result = await instance.resolve(new URLSearchParams({ doi }), { readConfig: async () => ({ unpaywallEmail: contact }) });
  assert.equal(result.source, 'unpaywall');
  assert.ok(result.tried.every(attempt => !new URL(attempt.url).searchParams.has('email')));
});

test('404 returns at most 60 ranked candidate links and enforces the local request marker', async t => {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'marginalia-pdf-'));
  const server = createServer({
    dataDir, pdfLookup: lookup,
    pdfFetch: url => url.href === landing
      ? html('<a href="/download">Full text</a>' + Array.from({ length: 85 }, (_, i) =>
        '<a href="/ref/' + i + '">Ref ' + i + '</a>').join('') +
        '<a href="/paper.pdf">Paper PDF</a><a href="http://invalid.test/x">Invalid PDF</a>')
      : html('<html>not a PDF</html>'),
  });
  t.after(async () => {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    await rm(dataDir, { recursive: true, force: true });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  const endpoint = base + '/api/resolve-pdf?' + new URLSearchParams({ landing });
  const headers = { 'x-marginalia': '1' };
  const settings = base + '/api/scholar/config';
  const contact = [randomUUID(), 'test.invalid'].join('@');
  const saved = await fetch(settings, { method: 'POST', headers, body: JSON.stringify({
    unpaywallEmail: contact, llmPdfAssist: false,
  }) });
  assert.equal(saved.status, 200);
  const clearKey = await fetch(settings, { method: 'POST', headers, body: JSON.stringify({ openalexKey: '' }) });
  assert.equal(clearKey.status, 200);
  const config = await (await fetch(settings, { headers })).json();
  assert.equal(config.unpaywallEmail === contact, true);
  assert.equal(config.llmPdfAssist, false);
  assert.equal((await fetch(endpoint)).status, 403);
  const missing = await fetch(endpoint, { headers });
  assert.equal(missing.status, 404);
  const { candidates, tried } = await missing.json();
  assert.equal(candidates.length, 60);
  assert.deepEqual(candidates.slice(0, 2), [
    { href: 'https://journal.test/paper.pdf', text: 'Paper PDF' },
    { href: 'https://journal.test/download', text: 'Full text' },
  ]);
  assert.equal(tried.at(-1).reason, 'not PDF');
  const stream = await fetch(endpoint, { headers: { ...headers, Accept: 'application/x-ndjson' } });
  const events = (await stream.text()).trim().split('\n').map(line => JSON.parse(line));
  assert.equal(events[0].source, 'landing');
  assert.equal(events.at(-1).status, 404);
});

test('the client sends only candidate href/text to LLM and validates the chosen download', async t => {
  const initialLang = getLang();
  useLang('zh-CN');
  t.after(() => useLang(initialLang));
  const storage = new Map();
  t.mock.method(globalThis, 'fetch', () => { throw new Error('Unexpected request'); });
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value),
  } });
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor);
    else delete globalThis.localStorage;
  });
  saveSettings({ base: 'http://localhost:11434/v1', model: 'test-model', key: randomUUID() });

  const tried = [{ source: 'landing', url: landing, ok: false, reason: 'not PDF' }];
  const candidate = { href: pdfUrl, text: 'Full text', ignored: 'PAGE BODY' };
  const labels = [];
  let selection = 0, downloads = 0, validPdf = true, chatCalls = 0;
  globalThis.fetch.mock.mockImplementation((input, init) => {
    const url = new URL(input, 'https://app.test');
    if (url.pathname === '/api/resolve-pdf') {
      assert.equal(init.headers['x-marginalia'], '1');
      assert.equal(url.searchParams.get('landing'), landing);
      const headers = { 'x-pdf-session': 'fixture-session' };
      const result = { candidates: [candidate], tried, html: 'PAGE BODY' };
      if (init.headers.Accept) return new Response(
        JSON.stringify({ source: 'semantic-scholar' }) + '\n' + JSON.stringify({ status: 404, result }) + '\n',
        { headers: { ...headers, 'Content-Type': 'application/x-ndjson' } },
      );
      return Response.json(result, { status: 404, headers });
    }
    if (url.pathname === '/api/chat') {
      chatCalls++;
      const { messages } = JSON.parse(init.body);
      assert.equal(messages.length, 2);
      assert.deepEqual(JSON.parse(messages[1].content), [{ href: pdfUrl, text: candidate.text }]);
      assert.doesNotMatch(init.body, /PAGE BODY/);
      return Response.json({ choices: [{ message: { content: JSON.stringify({ index: selection }) } }] });
    }
    assert.equal(url.pathname, '/api/fetch');
    assert.equal(init.headers['x-pdf-session'], 'fixture-session');
    assert.equal(url.searchParams.get('url'), pdfUrl);
    downloads++;
    return validPdf ? responsePdf() : html('<html>Only a page</html>');
  });
  const work = { oa: { landingUrl: landing } };
  const result = await resolvePdf(work, { llmAssist: true, onStep: label => labels.push(label) });
  assert.deepEqual(result, { url: pdfUrl, source: 'llm', bytes: new TextEncoder().encode(pdf) });
  assert.ok(labels.includes('正在查询 Semantic Scholar…'));
  assert.equal(downloads, 1);

  selection = -1;
  await assert.rejects(resolvePdf(work, { llmAssist: true }), { status: 404, tried });
  assert.equal(downloads, 1);

  selection = 0;
  validPdf = false;
  await assert.rejects(resolvePdf(work, { llmAssist: true }), { status: 422, tried });
  assert.equal(downloads, 2);
  await assert.rejects(resolvePdf(work), { status: 404, tried });
  assert.equal(chatCalls, 3);
});
