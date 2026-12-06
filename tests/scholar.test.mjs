import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createServer } from '../server.mjs';

const quotaNotice = 'OpenAlex 今日免费额度已用完，以下为 arXiv 结果。可在「API 设置」填写免费的 OpenAlex API Key。';

async function listen(t, server) {
  t.after(async () => {
    if (!server.listening) return;
    const closed = once(server, 'close');
    server.close();
    server.closeAllConnections();
    await closed;
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return 'http://127.0.0.1:' + server.address().port;
}

function json(response, status, body) {
  response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
}

function feedEntry(id, author = 'Marie &amp; Pierre', extra = '') {
  return '<entry><id>http://arxiv.org/abs/' + id + '</id>' +
    '<title> Light &amp; &#x3bb; </title><summary><![CDATA[A < B]]></summary>' +
    '<published>2025-11-03T12:30:00Z</published>' +
    '<author><name>' + author + '</name><arxiv:affiliation>Lab A</arxiv:affiliation></author>' +
    '<category term="cs.AI"/><arxiv:primary_category term="cs.LG"/>' +
    '<arxiv:journal_ref>Journal &amp; Proceedings</arxiv:journal_ref>' +
    extra + '</entry>';
}

function atom(response, entries, total = entries.length) {
  response.writeHead(200, { 'Content-Type': 'application/atom+xml' }).end(
    '<feed xmlns="http://www.w3.org/2005/Atom" xmlns:opensearch="http://a9.com/-/spec/opensearch/1.1/"' +
    ' xmlns:arxiv="http://arxiv.org/schemas/atom">' +
    '<opensearch:totalResults>' + total + '</opensearch:totalResults>' + entries.join('') + '</feed>',
  );
}

async function setup(t, { openalex, arxiv, secretStore } = {}) {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'marginalia-scholar-'));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  const openCalls = [];
  const arxivCalls = [];
  const upstream = http.createServer((request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1');
    if (url.pathname === '/atom') {
      arxivCalls.push(url);
      if (arxiv) return arxiv(response, url);
    } else {
      openCalls.push(url);
      if (openalex) return openalex(response, url);
    }
    json(response, 500, { error: 'Unexpected upstream request' });
  });
  const upstreamUrl = await listen(t, upstream);
  const options = {
    dataDir, secretStore,
    scholarEndpoints: { openalex: upstreamUrl + '/openalex/', arxiv: upstreamUrl + '/atom' },
  };
  async function start() {
    const base = await listen(t, createServer(options));
    return async (route, init = {}) => {
      const response = await fetch(base + '/api/scholar/' + route, {
        ...init,
        headers: { 'x-marginalia': '1', ...init.headers },
      });
      assert.match(response.headers.get('content-type'), /^application\/json\b/);
      const raw = await response.text();
      return { status: response.status, body: JSON.parse(raw), raw };
    };
  }
  return { request: await start(), start, dataDir, openCalls, arxivCalls };
}

function work(number, props = {}) {
  return { id: 'https://openalex.org/W' + number, title: 'Paper ' + number, ...props };
}

function authorship(number, name, institutions = []) {
  return {
    author: { id: number ? 'https://openalex.org/A' + number : null, display_name: name },
    institutions: institutions.map(display_name => ({ display_name })),
  };
}

function assertError({ status, body }, expected) {
  assert.equal(status, expected);
  assert.deepEqual(Object.keys(body), ['error']);
  assert.match(body.error, /\p{Script=Han}/u);
}

test('scholar routes require the Marginalia marker and return JSON errors', async t => {
  const { request, dataDir, openCalls, arxivCalls } = await setup(t);
  for (const route of ['config', 'entities', 'search', 'recommend', 'unknown']) {
    assertError(await request(route, { headers: { 'x-marginalia': '0' } }), 403);
  }
  const requestWithoutMarker = await listen(t, createServer({ dataDir }));
  const response = await fetch(requestWithoutMarker + '/api/scholar/search');
  assertError({ status: response.status, body: await response.json() }, 403);
  assertError(await request('config', { method: 'PUT' }), 405);
  assertError(await request('unknown'), 404);
  assertError(await request('search'), 400);
  assertError(await request('search?institution=I1,is_oa:false'), 400);
  assertError(await request('entities?type=author&q=personal%40example.com'), 400);
  assert.deepEqual(openCalls, []);
  assert.deepEqual(arxivCalls, []);
});

test('institution and author lists use short IDs, localized hints, and an eight-result cap', async t => {
  const types = ['education', 'company', 'facility', 'government', 'nonprofit', 'healthcare', 'archive', 'funder', 'education'];
  const { request, openCalls } = await setup(t, {
    openalex(response, url) {
      if (url.pathname.endsWith('/institutions')) {
        return json(response, 200, { results: types.map((type, i) => ({
          id: 'https://openalex.org/I' + (i + 60134161), display_name: 'Institution ' + i,
          country_code: 'JP', works_count: 12345, type,
        })) });
      }
      json(response, 200, { results: [{
        id: 'https://openalex.org/A5023888391', display_name: 'Example Name', works_count: 321,
        last_known_institutions: [{ display_name: 'Recent Lab', country_code: 'JP' }, { display_name: 'Other Lab' }],
      }] });
    },
  });
  const institution = await request('entities?type=institution&q=Nagoya');
  assert.equal(institution.status, 200);
  assert.deepEqual(institution.body.results.map(entity => entity.kind),
    ['university', 'company', 'institute', 'institute', 'institute', 'institute', 'institute', 'other']);
  assert.deepEqual(institution.body.results[0], {
    id: 'I60134161', name: 'Institution 0', kind: 'university', country: 'JP', hint: '日本 · 12,345 篇',
  });
  const author = await request('entities?type=author&q=Example+Name');
  assert.deepEqual(author.body, { results: [{
    id: 'A5023888391', name: 'Example Name', kind: 'author', country: 'JP', hint: 'Recent Lab · 321 篇',
  }] });
  assert.deepEqual(openCalls.map(url => [url.pathname, Object.fromEntries(url.searchParams)]), [
    ['/openalex/institutions', { search: 'Nagoya', 'per-page': '8' }],
    ['/openalex/authors', { search: 'Example Name', 'per-page': '8' }],
  ]);
});

test('search builds OpenAlex filters, sorting and pagination', async t => {
  const { request, openCalls } = await setup(t, {
    openalex: response => json(response, 200, { meta: { count: 107 }, results: [] }),
  });
  const first = await request('search?q=perovskite&institution=I42&author=A7&kind=company&sort=recent&page=3');
  assert.equal(first.status, 200);
  assert.deepEqual(first.body, { total: 107, page: 3, perPage: 20, results: [], notice: null });
  await request('search?q=photons&author=A7&kind=institute&sort=cited&oaOnly=0');
  await request('search?kind=university');
  await request('search?q=optics&kind=company');
  assert.deepEqual(openCalls.map(url => Object.fromEntries(url.searchParams)), [
    { search: 'perovskite', page: '3', 'per-page': '20', sort: 'publication_date:desc',
      filter: 'authorships.institutions.id:I42,authorships.author.id:A7,is_oa:true' },
    { search: 'photons', page: '1', 'per-page': '20', sort: 'cited_by_count:desc',
      filter: 'authorships.author.id:A7,authorships.institutions.type:facility|government|nonprofit' },
    { page: '1', 'per-page': '20', sort: 'publication_date:desc',
      filter: 'authorships.institutions.type:education,is_oa:true' },
    { search: 'optics', page: '1', 'per-page': '20', sort: 'relevance_score:desc',
      filter: 'authorships.institutions.type:company,is_oa:true' },
  ]);
});

test('OpenAlex Work assembles affiliations, topics, abstracts and open access links', async t => {
  const topic = { id: 'T1', display_name: 'Quantum Optics', field: { display_name: 'Physics' } };
  const { request } = await setup(t, {
    openalex: response => json(response, 200, { results: [
      work(1, {
        publication_year: 2025, publication_date: '2025-01-02', cited_by_count: 7,
        authorships: [authorship(88, 'First Author', ['One', 'Two']), authorship(null, 'Second Author', ['One', 'Three', 'Four', 'Five']),
          ...Array.from({ length: 7 }, (_, i) => authorship(i + 100, 'Author ' + i))],
        primary_topic: topic,
        topics: [topic, { display_name: 'Lasers' }, { display_name: 'Light' }, { display_name: 'Fourth' }],
        doi: 'https://doi.org/10.1234/AbC',
        primary_location: { source: { display_name: 'Example Journal' } },
        abstract_inverted_index: { optics: [1, 3], Quantum: [0], uses: [2] },
        best_oa_location: { pdf_url: 'http://example.org/download?id=1', landing_page_url: 'http://example.org/landing' },
        open_access: { is_oa: true, oa_status: 'gold', oa_url: 'http://example.org/fallback.pdf' },
      }),
      work(2, {
        abstract_inverted_index: { ['x'.repeat(1250)]: [0] },
        open_access: { is_oa: true, oa_url: 'http://example.org/file.PDF?download=1' },
      }),
      work(3, { open_access: { is_oa: true, oa_url: 'http://example.org/landing' } }),
      work(4, {
        best_oa_location: { pdf_url: 'http://example.org/publisher.pdf' },
        locations: [{ landing_page_url: 'http://arxiv.org/abs/hep-th/9901001v2' }],
      }),
      work(5, { ids: { arxiv: 'https://arxiv.org/pdf/2501.12345.pdf' } }),
      work(6, { ids: { doi: 'https://doi.org/10.48550/arXiv.2501.12345' } }),
    ] }),
  });
  const result = await request('search?q=optics');
  assert.equal(result.status, 200);
  const [first, second, third, fourth, fifth, sixth] = result.body.results;
  assert.deepEqual(first, {
    id: 'W1', title: 'Paper 1', year: 2025, date: '2025-01-02',
    authors: [{ name: 'First Author', id: 'A88' }, { name: 'Second Author', id: null },
      ...Array.from({ length: 6 }, (_, i) => ({ name: 'Author ' + i, id: 'A' + (i + 100) }))],
    institutions: ['One', 'Two', 'Three', 'Four'], venue: 'Example Journal', doi: '10.1234/AbC',
    abstract: 'Quantum optics uses optics',
    topics: [{ name: 'Quantum Optics', field: 'Physics' }, { name: 'Lasers', field: null }, { name: 'Light', field: null }],
    citedBy: 7, arxivId: null, source: 'openalex',
    oa: { isOa: true, status: 'gold', pdfUrl: 'https://example.org/download?id=1', landingUrl: 'https://example.org/landing' },
  });
  assert.equal(second.abstract.length, 1200);
  assert.equal(second.oa.pdfUrl, 'https://example.org/file.PDF?download=1');
  assert.equal(third.oa.pdfUrl, null);
  assert.equal(third.oa.landingUrl, 'https://example.org/landing');
  assert.equal(fourth.arxivId, 'hep-th/9901001v2');
  assert.equal(fourth.oa.pdfUrl, 'https://arxiv.org/pdf/hep-th/9901001v2');
  assert.equal(fifth.arxivId, '2501.12345');
  assert.equal(sixth.arxivId, '2501.12345');
});

test('429 falls back to paginated arXiv for keyword searches and responds 503 without keywords', async t => {
  const { request, arxivCalls } = await setup(t, {
    openalex: response => json(response, 429, { error: 'Rate limit exceeded' }),
    arxiv: response => atom(response, [feedEntry('2511.00123v2', undefined,
      '<arxiv:doi>https://doi.org/10.1234/test</arxiv:doi>')], 90),
  });
  const result = await request('search?q=optics&kind=university&page=2&sort=recent');
  assert.equal(result.status, 200);
  assert.deepEqual(result.body, {
    total: 90, page: 2, perPage: 20, notice: quotaNotice, results: [{
      id: 'arxiv:2511.00123v2', arxivId: '2511.00123v2', title: 'Light & λ', year: 2025, date: '2025-11-03',
      abstract: 'A < B', authors: [{ name: 'Marie & Pierre', id: null }], institutions: ['Lab A'],
      doi: '10.1234/test', venue: 'Journal & Proceedings', citedBy: 0,
      topics: [{ name: 'cs.LG', field: null }, { name: 'cs.AI', field: null }], source: 'arxiv',
      oa: { isOa: true, status: 'green', pdfUrl: 'https://arxiv.org/pdf/2511.00123v2',
        landingUrl: 'https://arxiv.org/abs/2511.00123v2' },
    }],
  });
  const withoutQuery = await request('search?institution=I42');
  assert.equal(withoutQuery.status, 503);
  assert.deepEqual(withoutQuery.body, { error: quotaNotice });
  assert.deepEqual(arxivCalls.map(url => Object.fromEntries(url.searchParams)), [{
    search_query: 'all:optics', start: '20', max_results: '20', sortBy: 'submittedDate', sortOrder: 'descending',
  }]);
});

test('quota errors in the response body fall back, and arXiv successes are cached', async t => {
  const { request, openCalls, arxivCalls } = await setup(t, {
    openalex: response => json(response, 403, { error: 'Daily quota exceeded' }),
    arxiv: response => atom(response, []),
  });
  const first = await request('search?q=laser');
  const second = await request('search?q=laser');
  assert.equal(first.status, 200);
  assert.equal(first.body.notice, quotaNotice);
  assert.deepEqual(first.body, second.body);
  assert.equal(openCalls.length, 2);
  assert.equal(arxivCalls.length, 1);
});

test('recommend reranks relevant open works by citation rank, then applies exclusions and first-author caps', async t => {
  const results = [
    work(1, { doi: 'https://doi.org/10.1000/ABC' }),
    work(2, { authorships: [authorship(9, 'Same Author')], cited_by_count: 99 }),
    work(3, { authorships: [authorship(9, 'Different Spelling')], cited_by_count: 98 }),
    work(4, { authorships: [authorship(9, 'Same Author')], cited_by_count: 97 }),
    work(5, { ids: { arxiv: '2501.12345v2' } }),
    work(6, { cited_by_count: 1 }),
    work(7, { cited_by_count: 500 }),
    ...Array.from({ length: 25 }, (_, i) => work(i + 8, { cited_by_count: i + 2 })),
  ];
  const { request, openCalls } = await setup(t, {
    openalex: response => json(response, 200, { results }),
  });
  const result = await request('recommend?fields=Physics,Chemistry,Math,Computing,Materials,Excluded' +
    '&keywords=optics,laser,photon,wave,spin,phase,ion,glass,excluded&exclude=10.1000/abc,2501.12345');
  assert.equal(result.status, 200);
  const ids = result.body.results.map(item => item.id);
  assert.equal(ids.length, 12);
  assert.deepEqual(ids.slice(0, 3), ['W2', 'W3', 'W7']);
  assert.equal(ids.some(id => ['W1', 'W4', 'W5', 'W31', 'W32'].includes(id)), false);
  const params = openCalls[0].searchParams;
  assert.equal(params.get('search'), 'optics OR laser OR photon OR wave OR spin OR phase OR ion OR glass OR Physics OR Chemistry OR Math OR Computing OR Materials');
  const date = new Date();
  date.setUTCFullYear(date.getUTCFullYear() - 3, date.getUTCMonth(), 1);
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(new Date().getUTCDate(), lastDay));
  assert.equal(params.get('filter'), 'is_oa:true,from_publication_date:' + date.toISOString().slice(0, 10));
  assert.equal(params.get('sort'), 'relevance_score:desc');
  assert.equal(params.get('per-page'), '30');
});

test('recommend falls back to recent arXiv keyword results and returns 502 if both providers fail', async t => {
  const { request, arxivCalls } = await setup(t, {
    openalex: response => json(response, 500, { error: 'offline' }),
    arxiv(response, url) {
      if (url.searchParams.get('search_query') === 'all:offline') {
        return response.end('invalid Atom');
      }
      atom(response, [
        feedEntry('2511.00001v2', 'Ada'), feedEntry('2511.00002', 'Ada'),
        feedEntry('2511.00003', 'ADA'), feedEntry('2511.00004', 'Ada'), feedEntry('2511.00005', 'Marie'),
      ]);
    },
  });
  const result = await request('recommend?fields=Physics&keywords=optics,laser&exclude=2511.00001');
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.results.map(item => item.arxivId), ['2511.00002', '2511.00003', '2511.00005']);
  assert.deepEqual(Object.fromEntries(arxivCalls[0].searchParams), {
    search_query: 'all:optics OR all:laser', start: '0', max_results: '30',
    sortBy: 'submittedDate', sortOrder: 'descending',
  });
  assertError(await request('recommend?keywords=offline'), 502);
});

test('OpenAlex cache hits across requests, expires after ten minutes and evicts least recently used URLs', async t => {
  const { request, openCalls } = await setup(t, {
    openalex: response => json(response, 200, { results: [work(1)] }),
  });
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const first = await request('search?q=paper0');
  assert.deepEqual(await request('search?q=paper0&oaOnly=1'), first);
  assert.equal(openCalls.length, 1);
  for (let i = 1; i < 200; i++) await request('search?q=paper' + i);
  await request('search?q=paper0');
  await request('search?q=paper200');
  await request('search?q=paper0');
  assert.equal(openCalls.length, 201);
  await request('search?q=paper1');
  assert.equal(openCalls.length, 202);
  now += 600000;
  await request('search?q=paper0');
  assert.equal(openCalls.length, 203);
});

test('config encrypts, persists and clears the key, which is only sent to OpenAlex', async t => {
  const fakeKey = 'mock-key-which-must-stay-private';
  const secretStore = {
    encrypt: text => Buffer.from(Buffer.from(text).toString('base64')),
    decrypt: bytes => Buffer.from(bytes.toString(), 'base64').toString(),
  };
  const { request, start, dataDir, openCalls, arxivCalls } = await setup(t, {
    secretStore,
    openalex(response, url) {
      if (url.searchParams.get('search') === 'fallback') return json(response, 429, { message: fakeKey });
      if (url.searchParams.get('search') === 'error') return json(response, 500, { message: fakeKey });
      json(response, 200, { results: [] });
    },
    arxiv: response => atom(response, []),
  });
  const get = await request('config');
  const invalid = await request('config', { method: 'POST', body: '{"openalexKey":7}' });
  const save = await request('config', { method: 'POST', body: JSON.stringify({ openalexKey: fakeKey }) });
  const saved = await readFile(path.join(dataDir, 'scholar-config.json'));
  const restarted = await start();
  const afterRestart = await restarted('config');
  const search = await restarted('search?q=test');
  const fallback = await restarted('search?q=fallback');
  const failure = await restarted('search?q=error');
  const clear = await restarted('config', { method: 'POST', body: '{"openalexKey":""}' });
  const cleared = await restarted('config');
  const cached = await restarted('search?q=test');
  const withoutKey = await restarted('search?q=another');
  assert.deepEqual(get.body, { hasKey: false, unpaywallEmail: '', llmPdfAssist: true });
  assertError(invalid, 400);
  assert.deepEqual(save.body, { ok: true });
  assert.equal(saved.includes(fakeKey), false);
  assert.equal(secretStore.decrypt(Buffer.from(JSON.parse(saved).openalexKey, 'base64')), fakeKey);
  assert.deepEqual(afterRestart.body, { hasKey: true, unpaywallEmail: '', llmPdfAssist: true });
  assert.equal(search.status, 200);
  assert.equal(fallback.body.notice, quotaNotice);
  assertError(failure, 502);
  assert.deepEqual(clear.body, { ok: true });
  assert.deepEqual(cleared.body, { hasKey: false, unpaywallEmail: '', llmPdfAssist: true });
  assert.deepEqual(cached, search);
  assert.equal(withoutKey.status, 200);
  assert.deepEqual(openCalls.map(url => url.searchParams.get('api_key')), [fakeKey, fakeKey, fakeKey, null]);
  assert.ok([...openCalls, ...arxivCalls].every(url => !url.searchParams.has('mailto')));
  assert.ok(arxivCalls.every(url => !url.searchParams.has('api_key')));
  for (const response of [get, invalid, save, afterRestart, search, fallback, failure, clear, cleared, cached, withoutKey]) {
    assert.equal(response.raw.includes(fakeKey), false);
  }
});
