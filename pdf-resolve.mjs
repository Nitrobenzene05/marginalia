import { randomUUID } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { request } from 'node:https';
import { BlockList, isIP } from 'node:net';
import { Readable } from 'node:stream';
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib';
import { CookieJar } from 'tough-cookie';
import { arxivId, xmlText } from './server.mjs';

const pdfLimit = 60 * 1024 * 1024;
const pageLimit = 2 * 1024 * 1024;
const pdfSignature = Buffer.from('%PDF-');
const redirects = new Set([301, 302, 303, 307, 308]);
const restrictedV4 = new BlockList();
const restrictedV6 = new BlockList();
for (const [address, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3],
]) restrictedV4.addSubnet(address, prefix, 'ipv4');
for (const [address, prefix] of [
  ['::', 3], ['4000::', 2], ['8000::', 1], ['2001::', 23], ['2001:db8::', 32],
  ['2002::', 16], ['3fff::', 20],
]) restrictedV6.addSubnet(address, prefix, 'ipv6');

const headers = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: 'application/pdf,text/html;q=0.9,*/*;q=0.8',
};

class RemoteError extends Error {
  constructor(reason, status = 502) {
    super(reason);
    this.status = status;
  }
}

function httpsUrl(value, base) {
  if (!value) return null;
  try {
    const url = new URL(value, base);
    if (url.protocol !== 'https:' || url.username || url.password) return null;
    url.hash = '';
    return url;
  } catch {
    return null;
  }
}

function publicAddress(address) {
  const family = isIP(address);
  return family === 4 ? !restrictedV4.check(address, 'ipv4')
    : family === 6 && !restrictedV6.check(address, 'ipv6');
}

function untilAborted(promise, signal) {
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) abort();
    Promise.resolve(promise).then(
      result => { signal.removeEventListener('abort', abort); resolve(result); },
      error => { signal.removeEventListener('abort', abort); reject(error); },
    );
  });
}

async function checkedAddresses(url, lookupHost, signal) {
  const host = url.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '');
  const family = isIP(host);
  if (/(^|\.)(localhost|local|internal|home\.arpa)$/i.test(host) || (!family && !host.includes('.'))) {
    throw new RemoteError('non-public address', 400);
  }
  const addresses = family ? [{ address: host, family }]
    : await untilAborted(lookupHost(host, { all: true, verbatim: true }), signal);
  if (!addresses.length || addresses.some(({ address }) => !publicAddress(address))) {
    throw new RemoteError('non-public address', 400);
  }
  return addresses;
}

function pinnedFetch(url, { headers: requestHeaders, signal, addresses }) {
  return new Promise((resolve, reject) => {
    const req = request(url, {
      agent: false, signal, headers: requestHeaders,
      // Reuse the checked DNS answers while keeping the original hostname for TLS and HTTP.
      lookup(_host, options, callback) {
        if (options.all) callback(null, addresses);
        else callback(null, addresses[0].address, addresses[0].family);
      },
    }, res => {
      const status = res.statusCode;
      const responseHeaders = new Headers();
      for (const [name, value] of Object.entries(res.headers)) {
        for (const item of [].concat(value ?? [])) responseHeaders.append(name, item);
      }
      const decompressor = ({
        __proto__: null, gzip: createGunzip, deflate: createInflate, br: createBrotliDecompress,
      })[responseHeaders.get('content-encoding')?.toLowerCase()]?.();
      const stream = decompressor || res;
      if (decompressor) {
        res.on('error', error => decompressor.destroy(error));
        decompressor.on('close', () => res.destroy());
        res.pipe(decompressor);
      }
      if ([204, 205, 304].includes(status)) res.resume();
      resolve(new Response([204, 205, 304].includes(status) ? null : Readable.toWeb(stream), {
        status, headers: responseHeaders,
      }));
    });
    req.on('error', reject);
    req.end();
  });
}

function createCookieJar() {
  return { store: new CookieJar(), stored: 0 };
}

function rememberCookies(jar, response, url) {
  for (const line of response.headers.getSetCookie()) {
    if (jar.stored >= 64) break;
    if (line.length > 4096) continue;
    if (jar.store.setCookieSync(line, url.href, { ignoreError: true })) jar.stored++;
  }
}

function cookiesFor(jar, url) {
  if (!jar.stored) return '';
  const values = [];
  let length = 0;
  for (const cookie of jar.store.getCookiesSync(url.href)) {
    const value = cookie.cookieString();
    if (length + value.length > 8192) break;
    values.push(value);
    length += value.length + 2;
  }
  return values.join('; ');
}

function decodeHtml(value) {
  const names = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
  return value.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (match, entity) => {
    if (!entity.startsWith('#')) return names[entity.toLowerCase()];
    const hex = entity[1].toLowerCase() === 'x';
    const code = Number.parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
  });
}

function htmlAttributes(tag) {
  const attributes = new Map();
  for (const match of tag.matchAll(/\s+([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>]+)))?/g)) {
    attributes.set(match[1].toLowerCase(), decodeHtml(match[2] ?? match[3] ?? match[4] ?? ''));
  }
  return attributes;
}

export function extractPdfLinks(html, pageUrl, { citationOnly = false } = {}) {
  const markup = html.replace(/<!--[\s\S]*?-->|<(script|style|template|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '');
  const candidates = new Map();
  const baseTag = markup.match(/<base\b(?:[^"'<>]|"[^"]*"|'[^']*')*>/i)?.[0];
  const base = (baseTag && httpsUrl(htmlAttributes(baseTag).get('href'), pageUrl)) || pageUrl;
  const page = httpsUrl(pageUrl)?.href;
  const add = (href, text, priority) => {
    const url = href?.trim() && !href.trim().startsWith('#') && httpsUrl(href.trim(), base);
    if (!url || url.href === page || url.href.length > 4096) return;
    const existing = candidates.get(url.href);
    if (!existing || existing.priority < priority) candidates.set(url.href, { href: url.href, text: text.slice(0, 180), priority });
  };
  for (const [tag, type] of markup.matchAll(/<(meta|link)\b(?:[^"'<>]|"[^"]*"|'[^']*')*>/gi)) {
    const attrs = htmlAttributes(tag);
    if (type.toLowerCase() === 'meta' && attrs.get('name')?.trim().toLowerCase() === 'citation_pdf_url') {
      add(attrs.get('content'), 'citation_pdf_url', 5);
    } else if (!citationOnly && type.toLowerCase() === 'link' && attrs.get('type')?.trim().toLowerCase() === 'application/pdf'
        && attrs.get('rel')?.toLowerCase().split(/\s+/).includes('alternate')) {
      add(attrs.get('href'), 'application/pdf', 4);
    }
  }
  if (!citationOnly) {
    for (const [, tag, body] of markup.matchAll(/(<a\b(?:[^"'<>]|"[^"]*"|'[^']*')*>)([\s\S]*?)<\/a\s*>/gi)) {
      const attrs = htmlAttributes(tag);
      const href = attrs.get('href');
      if (!href) continue;
      const text = (decodeHtml(body.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim() ||
        attrs.get('aria-label') || attrs.get('title') || '').trim();
      const priority = /\.pdf\b/i.test(href) ? 3 : /\bpdf\b/i.test(text + ' ' + href) ? 2
        : /download|full[\s-]?text|下载|全文|ダウンロード/i.test(text + ' ' + href) ? 1 : 0;
      add(href, text, priority);
    }
  }
  return [...candidates.values()].sort((a, b) => b.priority - a.priority).slice(0, 60);
}

function tooLarge() { return new RemoteError('too large', 413); }

async function readBody(response, signal, { mode, limit }) {
  if (mode !== 'page' && Number(response.headers.get('content-length')) > limit) {
    await response.body?.cancel().catch(() => {});
    throw tooLarge();
  }
  if (!response.body) return { pdf: false, bytes: Buffer.alloc(0) };
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  let pdf = false;
  let checked = mode === 'metadata';
  try {
    for (;;) {
      const { done, value } = await untilAborted(reader.read(), signal);
      if (done) break;
      if (!value.byteLength) continue;
      const remaining = ((mode === 'page' || (mode === 'download' && checked)) && !pdf ? pageLimit : limit) - size;
      const length = Math.min(value.byteLength, remaining);
      chunks.push(value.subarray(0, length));
      size += length;
      if (!checked && size >= pdfSignature.length) {
        checked = true;
        const prefix = Buffer.concat(chunks.slice(0, pdfSignature.length), Math.min(size, pdfSignature.length));
        pdf = prefix.equals(pdfSignature);
        if (mode === 'probe' || (mode === 'page' && pdf)) return { pdf };
      }
      if ((mode === 'page' || mode === 'download') && !pdf && size >= pageLimit) {
        return { pdf, bytes: Buffer.concat(chunks, pageLimit) };
      }
      if (length < value.byteLength) throw tooLarge();
    }
    return { pdf, bytes: Buffer.concat(chunks, size) };
  } finally {
    reader.cancel().catch(() => {});
  }
}

const normalizedTitle = title => title.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
const asList = value => Array.isArray(value) ? value : [];
const pmcId = value => /^(?:PMC)?(\d+)$/i.exec(String(value ?? ''))?.[1];
const pmcFromUrl = value => {
  const url = httpsUrl(value);
  if (!url || !['pmc.ncbi.nlm.nih.gov', 'www.ncbi.nlm.nih.gov', 'europepmc.org'].includes(url.hostname)) return null;
  return url.pathname.match(/\/articles\/PMC(\d+)(?:\/|$)/i)?.[1];
};
const doiPath = doi => doi.split('/').map(segment => {
  // An all-dot segment would change the target path after URL normalization.
  return /^\.+$/.test(segment) ? encodeURIComponent(segment + '/') : encodeURIComponent(segment);
}).join('/');

function failureReason(error, signal) {
  if (error instanceof RemoteError) return error.message;
  if (signal.aborted) return 'resolution timed out';
  if (error.name === 'TimeoutError') return 'request timed out';
  return 'network error';
}

export function createPdfService({ pdfFetch = pinnedFetch, pdfLookup = lookup } = {}) {
  const sessions = new Map();

  async function get(value, jar, outerSignal, { mode = 'metadata', sameOrigin = false } = {}) {
    const initial = httpsUrl(value);
    let target = initial;
    const limit = mode === 'metadata' ? pageLimit : pdfLimit;
    const signal = AbortSignal.any([outerSignal, AbortSignal.timeout(15000)]);
    for (let count = 0; ; count++) {
      if (!target) throw new RemoteError(count ? 'invalid HTTPS redirect' : 'invalid HTTPS URL', 400);
      signal.throwIfAborted();
      const addresses = await checkedAddresses(target, pdfLookup, signal);
      const cookie = cookiesFor(jar, target);
      const response = await untilAborted(pdfFetch(target, { redirect: 'manual', signal, addresses,
        headers: cookie ? { ...headers, Cookie: cookie } : headers }), signal);
      rememberCookies(jar, response, target);
      if (redirects.has(response.status)) {
        await response.body?.cancel().catch(() => {});
        const location = response.headers.get('location');
        if (!location || count === 20) throw new RemoteError('incomplete redirect');
        target = httpsUrl(location, target);
        if (sameOrigin && target?.origin !== initial.origin) throw new RemoteError('invalid HTTPS redirect', 400);
        continue;
      }
      if (!response.ok || response.status === 206) {
        await response.body?.cancel().catch(() => {});
        throw new RemoteError('HTTP ' + response.status);
      }
      const body = await readBody(response, signal, { mode, limit });
      if (body.pdf && Number(response.headers.get('content-length')) > pdfLimit) throw tooLarge();
      const mime = response.headers.get('content-type') ?? '';
      return { ...body, url: target.href, html: !body.pdf && body.bytes &&
        (/html/i.test(mime) || /^\s*<(?:!doctype|!--|html\b|head\b|meta\b|body\b)/i.test(body.bytes.toString('utf8', 0, 256))) };
    }
  }

  async function download(value, signal, token) {
    let target = httpsUrl(value);
    if (!target) throw new RemoteError('invalid HTTPS URL', 400);
    const session = sessions.get(token);
    const jar = session?.expires > Date.now() && session.urls.has(target.href) ? session.jar : createCookieJar();
    if (jar === session?.jar) sessions.delete(token);
    if (target.hostname === 'arxiv.org' && target.pathname.startsWith('/abs/')) {
      target.pathname = '/pdf/' + target.pathname.slice('/abs/'.length);
    }
    let result = await get(target, jar, signal, { mode: 'download' });
    if (result.html) {
      const [citation] = extractPdfLinks(result.bytes.toString('utf8'), result.url, { citationOnly: true });
      if (citation) result = await get(citation.href, jar, signal, { mode: 'download' });
    }
    if (!result.pdf) throw new RemoteError('not PDF', 422);
    return result.bytes;
  }

  async function resolve(params, { signal = new AbortController().signal, onStep = () => {},
    readConfig = async () => ({}), endpoints = {}, token } = {}) {
    const budget = AbortSignal.any([signal, AbortSignal.timeout(45000)]);
    const jar = createCookieJar();
    const tried = [];
    let candidates = [];
    const seen = new Set();
    const doiInput = params.get('doi')?.trim().replace(/^(?:https:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i, '') ?? '';
    const doi = /^10\.\d{4,}\/[^\s]+$/.test(doiInput) ? doiInput : null;
    const landing = params.get('landing')?.trim();
    const title = params.get('title')?.trim().slice(0, 500);
    let pmc = pmcFromUrl(landing);
    let config;

    async function attempt(source, url, run) {
      if (budget.aborted) return null;
      let outcome;
      try {
        outcome = await run();
      } catch (error) {
        signal.throwIfAborted();
        outcome = { ok: false, reason: failureReason(error, budget) };
      }
      tried.push({ source, url: String(url), ok: outcome.ok, reason: outcome.reason });
      return outcome.ok ? outcome.value : null;
    }

    const miss = reason => ({ ok: false, reason });
    const found = (value, reason = 'verified PDF') => ({ ok: true, reason, value });

    function check(source, url) {
      if (typeof url !== 'string' || !url) return null;
      const target = httpsUrl(url);
      const canonical = target?.href || url;
      const attemptKey = JSON.stringify([canonical, target ? cookiesFor(jar, target) : '']);
      if (seen.has(attemptKey)) return null;
      seen.add(attemptKey);
      return attempt(source, canonical, async () => {
        const result = await get(url, jar, budget, { mode: 'probe' });
        return result.pdf ? found({ url: canonical, source }) : miss('not PDF');
      });
    }

    function metadata(source, url, transform, { target = url, sameOrigin = false } = {}) {
      return attempt(source, url, async () => {
        const result = await get(target, jar, budget, { sameOrigin });
        const value = transform(result.bytes.toString('utf8'));
        return value == null ? miss('no match') : found(value, 'metadata found');
      });
    }

    function finish(result) {
      const links = result ? [result.url] : candidates.map(({ href }) => href);
      if (token && jar.stored && links.length) {
        sessions.set(token, { jar, expires: Date.now() + 5 * 60 * 1000, urls: new Set(links) });
        if (sessions.size > 32) sessions.delete(sessions.keys().next().value);
      }
      return result ? { ...result, tried } : { tried, candidates };
    }

    const pdf = params.get('pdf')?.trim();
    if (pdf) {
      onStep('direct');
      const result = await check('direct', pdf);
      if (result) return finish(result);
    }

    let id = params.get('arxiv')?.trim();
    if (!arxivId.test(id)) id = doi?.match(/^10\.48550\/arxiv\.(.+)$/i)?.[1];
    if (!arxivId.test(id)) id = null;
    if ((id || title) && !budget.aborted) {
      onStep('arxiv');
      if (!id) {
        const url = new URL(endpoints.arxiv || 'https://export.arxiv.org/api/query');
        url.search = new URLSearchParams({ search_query: 'ti:"' + title.replace(/["\\]/g, ' ') + '"', max_results: '12' });
        id = await metadata('arxiv', url, xml => {
          for (const [, entry] of xml.matchAll(/<entry\b[^>]*>([\s\S]*?)<\/entry\s*>/g)) {
            if (normalizedTitle(xmlText(entry, 'title')) !== normalizedTitle(title)) continue;
            const match = xmlText(entry, 'id').match(/^https?:\/\/(?:www\.|export\.)?arxiv\.org\/abs\/(.+)$/i)?.[1];
            if (arxivId.test(match)) return match;
          }
          return null;
        });
      }
      const result = id && await check('arxiv', 'https://arxiv.org/pdf/' + id);
      if (result) return finish(result);
    }

    if (doi && !budget.aborted) {
      onStep('openalex');
      config = await untilAborted(readConfig(), budget).catch(() => ({}));
      const url = new URL('/works/https://doi.org/' + doiPath(doi), endpoints.openalex || 'https://api.openalex.org');
      url.searchParams.set('select', 'ids,locations,best_oa_location');
      const target = new URL(url);
      if (config.openalexKey) target.searchParams.set('api_key', config.openalexKey);
      const work = await metadata('openalex', url, JSON.parse, { target, sameOrigin: true });
      const locations = [work?.best_oa_location, ...asList(work?.locations)].filter(Boolean);
      pmc ||= pmcFromUrl(work?.ids?.pmcid) || pmcId(work?.ids?.pmcid)
        || locations.map(location => pmcFromUrl(location.landing_page_url) || pmcFromUrl(location.pdf_url)).find(Boolean);
      for (const loc of locations) {
        if (loc.is_oa === false) continue;
        const result = await check('openalex', loc.pdf_url);
        if (result) return finish(result);
      }
    }

    if (doi && !budget.aborted) {
      onStep('semantic-scholar');
      const url = new URL('https://api.semanticscholar.org/graph/v1/paper/DOI:' + doiPath(doi));
      url.searchParams.set('fields', 'openAccessPdf,externalIds');
      const work = await metadata('semantic-scholar', url, JSON.parse);
      pmc ||= pmcId(work?.externalIds?.PubMedCentral ?? work?.externalIds?.PMCID);
      const result = await check('semantic-scholar', work?.openAccessPdf?.url);
      if (result) return finish(result);
    }

    if ((doi || pmc) && !budget.aborted) {
      onStep('europe-pmc');
      if (!pmc) {
        const url = new URL('https://www.ebi.ac.uk/europepmc/webservices/rest/search');
        url.search = new URLSearchParams({ query: 'DOI:"' + doi.replace(/["\\]/g, '') + '"', format: 'json', pageSize: '5' });
        pmc = await metadata('europe-pmc', url, raw => asList(JSON.parse(raw)?.resultList?.result)
          .filter(work => String(work?.doi).toLowerCase() === doi.toLowerCase()).map(work => pmcId(work.pmcid)).find(Boolean));
      }
      const result = pmc && await check('europe-pmc', 'https://europepmc.org/articles/PMC' + pmc + '?pdf=render');
      if (result) return finish(result);
    }

    if (doi && config?.unpaywallEmail && !budget.aborted) {
      onStep('unpaywall');
      const url = new URL('https://api.unpaywall.org/v2/' + doiPath(doi));
      const target = new URL(url);
      target.searchParams.set('email', config.unpaywallEmail);
      const work = await metadata('unpaywall', url, JSON.parse, { target, sameOrigin: true });
      for (const loc of [work?.best_oa_location, ...asList(work?.oa_locations)]) {
        const result = await check('unpaywall', loc?.url_for_pdf);
        if (result) return finish(result);
      }
    }

    const pageUrl = landing || (doi && 'https://doi.org/' + doiPath(doi));
    if (pageUrl && !budget.aborted) {
      onStep('landing');
      const page = await attempt('landing', pageUrl, async () => {
        const result = await get(pageUrl, jar, budget, { mode: 'page' });
        return result.pdf || result.html ? found(result, result.pdf ? 'verified PDF' : 'landing page') : miss('not HTML or PDF');
      });
      if (page?.pdf) return finish({ url: httpsUrl(pageUrl).href, source: 'landing' });
      if (page?.html) {
        const links = extractPdfLinks(page.bytes.toString('utf8'), page.url);
        candidates = links.map(({ href, text }) => ({ href, text }));
        for (const { href, priority } of links) {
          if (priority < 2 || budget.aborted) break;
          const result = await check('landing', href);
          if (result) return finish(result);
        }
      }
    }
    signal.throwIfAborted();
    return finish(null);
  }

  const arxivMetadata = async (url, signal) => (await get(url, createCookieJar(), signal)).bytes.toString('utf8');

  return { download, resolve, arxivMetadata, newToken: randomUUID };
}
