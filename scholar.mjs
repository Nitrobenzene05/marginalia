import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { arxivId, xmlAttribute, xmlText } from './server.mjs';

const perPage = 20;
const cacheSize = 200;
const cacheLifetime = 10 * 60 * 1000;
const quotaNotice = 'OpenAlex 今日免费额度已用完，以下为 arXiv 结果。可在「API 设置」填写免费的 OpenAlex API Key。';
const openAlexError = 'OpenAlex 暂时无法返回论文资料，请检查网络或稍后重试。';
const arxivError = 'arXiv 暂时无法返回论文资料，请检查网络或稍后重试。';
const configError = '无法读取论文搜索设置，请在「API 设置」重新保存 OpenAlex API Key。';
const quotaError = /(?:quota|rate.?limit|too many requests|daily[ _-](?:credit|budget|limit|maximum)|(?:not.?enough|insufficient|out.?of).?credits|(?:limit|credits|budget)[ _-](?:exceeded|exhausted))/i;
const emailAddress = /[\w.+%-]+@[\w.-]+\.[a-z]{2,}/i;
const countryNames = new Intl.DisplayNames(['zh-CN'], { type: 'region', fallback: 'none' });
const countFormat = new Intl.NumberFormat('en-US');
const institutionTypes = {
  education: 'university',
  company: 'company',
  facility: 'institute',
  government: 'institute',
  nonprofit: 'institute',
  healthcare: 'institute',
  archive: 'institute',
};
const kindFilters = {
  university: 'education',
  company: 'company',
  institute: 'facility|government|nonprofit',
};
const workSorts = {
  relevance: 'relevance_score:desc',
  recent: 'publication_date:desc',
  cited: 'cited_by_count:desc',
};

class ScholarError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

class OpenAlexQuotaError extends ScholarError {
  constructor() {
    super(503, quotaNotice);
  }
}

function shortId(value, prefix) {
  const id = value?.match(/^(?:https?:\/\/openalex\.org\/)?([WIA]\d+)\/?$/i)?.[1]?.toUpperCase();
  return id?.startsWith(prefix) ? id : null;
}

function dateOnly(value) {
  return value?.match(/^\d{4}-\d{2}-\d{2}/)?.[0] ?? null;
}

function doiValue(value) {
  return value?.trim().replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i, '') || null;
}

function secureUrl(value) {
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null;
    url.protocol = 'https:';
    return url;
  } catch {
    return null;
  }
}

function isArxivHost(url) {
  return url.hostname === 'arxiv.org' || url.hostname.endsWith('.arxiv.org');
}

function identifyArxiv(value) {
  if (!value) return null;
  const url = secureUrl(value);
  const id = (url && isArxivHost(url)
    ? url.pathname.match(/^\/(?:abs|pdf|html|format)\/(.+?)\/?$/i)?.[1]
    : doiValue(value)?.replace(/^(?:10\.48550\/arxiv[.:]|arxiv:)/i, '')
  )?.replace(/\.pdf$/i, '');
  return arxivId.test(id) ? id : null;
}

function abstractText(index) {
  const words = [];
  for (const [word, positions] of Object.entries(index ?? {})) {
    for (const position of positions) words.push([position, word]);
  }
  return words.sort(([a], [b]) => a - b).map(([, word]) => word).join(' ').slice(0, 1200);
}

function topicsOf(work) {
  const topics = new Map();
  for (const topic of [work.primary_topic, ...(work.topics ?? [])]) {
    if (!topic?.display_name) continue;
    const name = topic.display_name;
    const field = topic.field?.display_name ?? null;
    const key = topic.id ?? JSON.stringify([name, field]);
    if (!topics.has(key)) topics.set(key, { name, field });
    if (topics.size === 3) break;
  }
  return [...topics.values()];
}

function normalizeOpenAlex(work) {
  const authorships = work.authorships ?? [];
  const institutions = authorships.flatMap(item => (item.institutions ?? []).map(org => org.display_name));
  const access = work.open_access;
  const best = work.best_oa_location;
  const doi = doiValue(work.doi || work.ids?.doi);
  const arxiv = [
    work.ids?.arxiv, doi, access?.oa_url,
    ...[best, work.primary_location, ...(work.locations ?? [])]
      .flatMap(location => [location?.landing_page_url, location?.pdf_url]),
  ].map(identifyArxiv).find(Boolean) ?? null;
  const oaUrl = secureUrl(access?.oa_url);
  const oaPdf = oaUrl && (/\.pdf$/i.test(oaUrl.pathname) ||
    (isArxivHost(oaUrl) && oaUrl.pathname.startsWith('/pdf/'))) ? oaUrl.href : null;
  return {
    id: shortId(work.id, 'W'),
    title: work.title || work.display_name || '',
    year: work.publication_year ?? null,
    date: dateOnly(work.publication_date),
    authors: authorships.slice(0, 8).map(({ author }) => ({
      name: author?.display_name ?? '',
      id: shortId(author?.id, 'A'),
    })),
    institutions: [...new Set(institutions.filter(Boolean))].slice(0, 4),
    venue: work.primary_location?.source?.display_name ?? null,
    doi,
    abstract: abstractText(work.abstract_inverted_index),
    topics: topicsOf(work),
    citedBy: work.cited_by_count ?? 0,
    oa: {
      isOa: access?.is_oa === true || Boolean(arxiv),
      status: access?.oa_status ?? (arxiv ? 'green' : null),
      pdfUrl: arxiv ? 'https://arxiv.org/pdf/' + arxiv : secureUrl(best?.pdf_url)?.href ?? oaPdf,
      landingUrl: secureUrl(best?.landing_page_url)?.href ??
        (arxiv ? 'https://arxiv.org/abs/' + arxiv : null) ??
        oaUrl?.href ?? secureUrl(work.primary_location?.landing_page_url)?.href ?? null,
    },
    arxivId: arxiv,
    source: 'openalex',
  };
}

function normalizeArxiv(entry) {
  const id = identifyArxiv(xmlText(entry, 'id'));
  if (!id) return null;
  const date = dateOnly(xmlText(entry, 'published'));
  const authors = Array.from(entry.matchAll(/<author\b[^>]*>([\s\S]*?)<\/author\s*>/g), match => match[1]);
  const affiliations = authors.map(author => xmlText(author, '(?:[\\w.-]+:)?affiliation'));
  const categories = Array.from(entry.matchAll(/<category\b[^>]*>/g), match => xmlAttribute(match[0], 'term'));
  const primary = entry.match(/<(?:[\w.-]+:)?primary_category\b[^>]*>/)?.[0] ?? '';
  return {
    id: 'arxiv:' + id,
    title: xmlText(entry, 'title'),
    year: date ? Number(date.slice(0, 4)) : null,
    date,
    authors: authors.slice(0, 8).map(author => ({ name: xmlText(author, 'name'), id: null })),
    institutions: [...new Set(affiliations.filter(Boolean))].slice(0, 4),
    venue: xmlText(entry, '(?:[\\w.-]+:)?journal_ref') || null,
    doi: doiValue(xmlText(entry, '(?:[\\w.-]+:)?doi')),
    abstract: xmlText(entry, 'summary').slice(0, 1200),
    topics: [...new Set([xmlAttribute(primary, 'term'), ...categories].filter(Boolean))].slice(0, 3)
      .map(name => ({ name, field: null })),
    citedBy: 0,
    oa: {
      isOa: true,
      status: 'green',
      pdfUrl: 'https://arxiv.org/pdf/' + id,
      landingUrl: 'https://arxiv.org/abs/' + id,
    },
    arxivId: id,
    source: 'arxiv',
  };
}

function parseArxiv(xml) {
  if (!/<feed\b/.test(xml) || !/<\/feed\s*>/.test(xml)) throw new ScholarError(502, arxivError);
  const entries = Array.from(xml.matchAll(/<entry\b[^>]*>([\s\S]*?)<\/entry\s*>/g), match => normalizeArxiv(match[1]));
  const results = entries.filter(Boolean);
  if (entries.length && !results.length) throw new ScholarError(502, arxivError);
  const count = xmlText(xml, '(?:[\\w.-]+:)?totalResults');
  return { total: /^\d+$/.test(count) ? Number(count) : results.length, results };
}

function entityResult(entity, type) {
  const author = type === 'author';
  const institution = author ? entity.last_known_institutions?.[0] ?? entity.last_known_institution : entity;
  const country = institution?.country_code ?? null;
  const region = country && /^[a-z]{2}$/i.test(country) ? countryNames.of(country) ?? country : country;
  const works = countFormat.format(entity.works_count ?? 0) + ' 篇';
  return {
    id: shortId(entity.id, author ? 'A' : 'I'),
    name: entity.display_name ?? '',
    kind: author ? 'author' : Object.hasOwn(institutionTypes, entity.type) ? institutionTypes[entity.type] : 'other',
    country,
    hint: [author ? institution?.display_name : region, works].filter(Boolean).join(' · '),
  };
}

function textQuery(text) {
  if (emailAddress.test(text)) throw new ScholarError(400, '查询包含邮箱地址，请移除后重试。');
  return text;
}

function listParam(query, name, limit) {
  return (query.get(name) ?? '').split(',').map(value => value.trim()).filter(Boolean).slice(0, limit);
}

function arxivTerm(term) {
  const text = term.replace(/"/g, ' ').trim();
  return 'all:' + (/^[\w.-]+$/.test(text) ? text : '"' + text + '"');
}

function threeYearsAgo() {
  const date = new Date();
  const month = date.getUTCMonth();
  date.setUTCFullYear(date.getUTCFullYear() - 3);
  if (month !== date.getUTCMonth()) date.setUTCDate(0);
  return date.toISOString().slice(0, 10);
}

function rankWorks(works) {
  const byCitations = works.map((work, index) => ({ index, citedBy: work.citedBy }))
    .sort((a, b) => b.citedBy - a.citedBy);
  const scores = new Array(works.length);
  byCitations.forEach(({ index }, rank) => { scores[index] = 7 * index + 3 * rank; });
  return works.map((work, index) => ({ work, score: scores[index] }))
    .sort((a, b) => a.score - b.score)
    .map(({ work }) => work);
}

function selectRecommendations(works, exclude) {
  const dois = new Set(exclude.map(value => doiValue(value)?.toLowerCase()));
  const unversioned = id => id?.toLowerCase().replace(/v\d+$/, '');
  const arxivIds = new Set(exclude.map(value => unversioned(identifyArxiv(value))).filter(Boolean));
  const authors = new Map();
  const results = [];
  for (const work of works) {
    if (dois.has(work.doi?.toLowerCase()) || arxivIds.has(unversioned(work.arxivId))) continue;
    const first = work.authors[0];
    const author = first?.id || first?.name.trim().toLowerCase();
    if (author) {
      const count = authors.get(author) ?? 0;
      if (count === 2) continue;
      authors.set(author, count + 1);
    }
    results.push(work);
    if (results.length === 12) break;
  }
  return results;
}

async function readConfigBody(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > 8192) throw new ScholarError(413, 'OpenAlex 设置请求过大，请只填写 API Key。');
    chunks.push(chunk);
  }
  let value;
  try {
    value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
  } catch {
    throw new ScholarError(400, 'OpenAlex 设置需要有效的 JSON，请检查请求格式。');
  }
  const patch = {};
  if (Object.hasOwn(value ?? {}, 'openalexKey')) {
    if (typeof value.openalexKey !== 'string') {
      throw new ScholarError(400, '请填写 OpenAlex API Key，清除时请提交空字符串。');
    }
    patch.openalexKey = value.openalexKey.trim();
  }
  if (Object.hasOwn(value ?? {}, 'unpaywallEmail')) {
    if (typeof value.unpaywallEmail !== 'string' || value.unpaywallEmail.length > 254 ||
        (value.unpaywallEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.unpaywallEmail.trim()))) {
      throw new ScholarError(400, '请输入有效的 Unpaywall 联系邮箱。');
    }
    patch.unpaywallEmail = value.unpaywallEmail.trim();
  }
  if (Object.hasOwn(value ?? {}, 'llmPdfAssist')) {
    if (typeof value.llmPdfAssist !== 'boolean') throw new ScholarError(400, 'PDF 链接辅助设置格式不正确。');
    patch.llmPdfAssist = value.llmPdfAssist;
  }
  if (!Object.keys(patch).length) throw new ScholarError(400, '没有可保存的论文检索设置。');
  return patch;
}

function sendJson(response, status, value) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(value));
}

export function createScholarHandler({
  dataDir = process.env.MARGINALIA_DATA || path.join(homedir(), '.marginalia'),
  secretStore,
  scholarEndpoints,
  pdfService,
} = {}) {
  const file = path.resolve(dataDir, 'scholar-config.json');
  const endpoints = {
    openalex: 'https://api.openalex.org',
    arxiv: 'https://export.arxiv.org/api/query',
    ...scholarEndpoints,
  };
  const cache = new Map();

  const defaults = { openalexKey: '', unpaywallEmail: '', llmPdfAssist: true };
  const decrypt = value => value && secretStore ? secretStore.decrypt(Buffer.from(value, 'base64')) : value;
  const encrypt = value => value && secretStore ? secretStore.encrypt(value).toString('base64') : value;
  let configWrite = Promise.resolve();

  async function readConfig() {
    let bytes;
    try {
      bytes = await readFile(file);
    } catch (error) {
      if (error.code === 'ENOENT') return { ...defaults };
      throw new ScholarError(500, configError);
    }
    try {
      const { openalexKey, unpaywallEmail = '', llmPdfAssist = true } = JSON.parse(bytes.toString('utf8'));
      if (typeof openalexKey === 'string' && typeof unpaywallEmail === 'string' && typeof llmPdfAssist === 'boolean') {
        return { openalexKey: decrypt(openalexKey), unpaywallEmail: decrypt(unpaywallEmail), llmPdfAssist };
      }
    } catch {
      // File and decryption errors can contain sensitive details.
    }
    throw new ScholarError(500, configError);
  }

  const readKey = async () => (await readConfig()).openalexKey;

  async function saveConfig(patch) {
    const temporary = file + '.' + randomUUID() + '.tmp';
    try {
      const previous = await readConfig().catch(error => {
        if (Object.hasOwn(patch, 'openalexKey')) return defaults;
        throw error;
      });
      const { openalexKey, unpaywallEmail, llmPdfAssist } = { ...previous, ...patch };
      await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
      await writeFile(temporary, JSON.stringify({
        openalexKey: encrypt(openalexKey), unpaywallEmail: encrypt(unpaywallEmail), llmPdfAssist,
      }), { mode: 0o600, flag: 'wx' });
      await rename(temporary, file);
    } catch {
      throw new ScholarError(500, '无法保存论文检索设置，请检查本地存储权限后重试。');
    } finally {
      await rm(temporary, { force: true }).catch(() => {});
    }
  }

  async function cachedGet(url, read) {
    const cacheKey = url.href;
    const entry = cache.get(cacheKey);
    if (entry) {
      cache.delete(cacheKey);
      if (entry.expires > Date.now()) {
        cache.set(cacheKey, entry);
        return entry.value;
      }
    }
    const value = await read();
    cache.delete(cacheKey);
    cache.set(cacheKey, { value, expires: Date.now() + cacheLifetime });
    if (cache.size > cacheSize) cache.delete(cache.keys().next().value);
    return value;
  }

  function openAlex(resource, params) {
    const url = new URL(endpoints.openalex);
    url.pathname = url.pathname.replace(/\/+$/, '') + '/' + resource;
    url.search = new URLSearchParams(params);
    return cachedGet(url, async () => {
      const target = new URL(url);
      const key = await readKey();
      if (key) target.searchParams.set('api_key', key);
      try {
        const response = await fetch(target, { signal: AbortSignal.timeout(15000), redirect: 'error' });
        if (response.status === 429) {
          await response.body?.cancel();
          throw new OpenAlexQuotaError();
        }
        const raw = await response.text();
        let body;
        try {
          body = JSON.parse(raw);
        } catch {
          if (!response.ok && quotaError.test(raw)) throw new OpenAlexQuotaError();
        }
        if (!response.ok || !Array.isArray(body?.results)) {
          const details = [body?.error, body?.message, body?.reason].join(' ');
          if (quotaError.test(details)) throw new OpenAlexQuotaError();
          throw new ScholarError(502, openAlexError);
        }
        return body;
      } catch (error) {
        if (error instanceof OpenAlexQuotaError) throw error;
        throw new ScholarError(502, openAlexError);
      }
    });
  }

  function arxiv(search, page, limit, recent) {
    const url = new URL(endpoints.arxiv);
    url.search = new URLSearchParams({
      search_query: search,
      start: (page - 1) * limit,
      max_results: limit,
      sortBy: recent ? 'submittedDate' : 'relevance',
      sortOrder: 'descending',
    });
    return cachedGet(url, async () => {
      try {
        const response = await fetch(url, { signal: AbortSignal.timeout(15000), redirect: 'error' });
        if (!response.ok) {
          await response.body?.cancel();
          throw new ScholarError(502, arxivError);
        }
        return parseArxiv(await response.text());
      } catch {
        throw new ScholarError(502, arxivError);
      }
    });
  }

  async function entities(query) {
    const type = query.get('type');
    const q = textQuery((query.get('q') ?? '').trim());
    if (!['institution', 'author'].includes(type) || !q) {
      throw new ScholarError(400, '请选择机构或作者，并填写要搜索的名称。');
    }
    const { results } = await openAlex(type === 'author' ? 'authors' : 'institutions', { search: q, 'per-page': 8 });
    return { results: results.map(entity => entityResult(entity, type)).filter(entity => entity.id).slice(0, 8) };
  }

  async function search(query) {
    const q = textQuery((query.get('q') ?? '').trim());
    const institution = query.get('institution')?.trim();
    const author = query.get('author')?.trim();
    const kind = query.get('kind')?.trim();
    const sort = query.get('sort') || (q ? 'relevance' : 'recent');
    const pageValue = query.get('page') ?? '1';
    const page = Number(pageValue);
    const oaOnly = query.get('oaOnly') ?? '1';
    if (!q && !institution && !author && !kind) {
      throw new ScholarError(400, '请填写关键词，或选择机构、作者、机构类型后再搜索。');
    }
    if ((institution && !/^I\d+$/.test(institution)) || (author && !/^A\d+$/.test(author)) ||
        (kind && !Object.hasOwn(kindFilters, kind))) {
      throw new ScholarError(400, '机构、作者或机构类型无效，请重新选择后搜索。');
    }
    if (!Object.hasOwn(workSorts, sort) || !/^[1-9]\d*$/.test(pageValue) ||
        !Number.isSafeInteger(page * perPage) || !['0', '1'].includes(oaOnly)) {
      throw new ScholarError(400, '页码、排序或开放获取选项无效，请检查搜索条件。');
    }
    const filters = [];
    if (institution) filters.push('authorships.institutions.id:' + institution);
    if (author) filters.push('authorships.author.id:' + author);
    if (kind && !institution) filters.push('authorships.institutions.type:' + kindFilters[kind]);
    if (oaOnly === '1') filters.push('is_oa:true');
    const params = { 'per-page': perPage, page, sort: workSorts[!q && sort === 'relevance' ? 'recent' : sort] };
    if (q) params.search = q;
    if (filters.length) params.filter = filters.join(',');
    try {
      const body = await openAlex('works', params);
      const results = body.results.map(normalizeOpenAlex).filter(work => work.id).slice(0, perPage);
      return { total: body.meta?.count ?? results.length, page, perPage, results, notice: null };
    } catch (error) {
      if (!(error instanceof OpenAlexQuotaError) || !q) throw error;
      const { total, results } = await arxiv(arxivTerm(q), page, perPage, sort === 'recent');
      return { total, page, perPage, results: results.slice(0, perPage), notice: quotaNotice };
    }
  }

  async function recommend(query) {
    const keywords = listParam(query, 'keywords', 8);
    const fields = listParam(query, 'fields', 5);
    const exclude = listParam(query, 'exclude', 50);
    const search = textQuery([...keywords, ...fields].join(' OR '));
    if (!search) return { results: [] };
    let works;
    try {
      const { results } = await openAlex('works', {
        search,
        filter: 'is_oa:true,from_publication_date:' + threeYearsAgo(),
        sort: workSorts.relevance,
        'per-page': 30,
      });
      works = rankWorks(results.slice(0, 30).map(normalizeOpenAlex).filter(work => work.id));
    } catch {
      const terms = keywords.length ? keywords : fields;
      const fallback = await arxiv(terms.map(arxivTerm).join(' OR '), 1, 30, true);
      works = fallback.results.slice(0, 30);
    }
    return { results: selectRecommendations(works, exclude) };
  }

  const routes = {
    '/api/scholar/config': {
      GET: async () => {
        const { openalexKey, unpaywallEmail, llmPdfAssist } = await readConfig();
        return { hasKey: Boolean(openalexKey), unpaywallEmail, llmPdfAssist };
      },
      POST: async (_query, request) => {
        const patch = await readConfigBody(request);
        const write = configWrite.then(() => saveConfig(patch));
        configWrite = write.catch(() => {});
        await write;
        return { ok: true };
      },
    },
    '/api/scholar/entities': { GET: entities },
    '/api/scholar/search': { GET: search },
    '/api/scholar/recommend': { GET: recommend },
    '/api/resolve-pdf': { GET: async (query, request, response) => {
      const controller = new AbortController();
      response.once('close', () => controller.abort());
      const token = pdfService.newToken();
      response.setHeader('X-Pdf-Session', token);
      const streaming = request.headers.accept === 'application/x-ndjson';
      if (streaming) response.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8' }).flushHeaders();
      try {
        const result = await pdfService.resolve(query, {
          signal: controller.signal, readConfig, endpoints, token,
          onStep: source => {
            if (streaming && !response.destroyed) response.write(JSON.stringify({ source }) + '\n');
          },
        });
        if (response.destroyed) return;
        const status = result.url ? 200 : 404;
        if (streaming) response.end(JSON.stringify({ status, result }) + '\n');
        else sendJson(response, status, result);
      } catch (error) {
        if (!streaming) throw error;
        if (!response.destroyed) response.end(JSON.stringify({ status: 502, result: { tried: [] } }) + '\n');
      }
    } },
  };

  return async (request, response, pathname) => {
    response.setHeader('Cache-Control', 'no-store');
    const route = routes[pathname];
    if (!route) return sendJson(response, 404, { error: '找不到此接口，请检查请求地址。' });
    if (!Object.hasOwn(route, request.method)) {
      response.setHeader('Allow', Object.keys(route).join(', '));
      return sendJson(response, 405, { error: '请求方法不正确，请检查后重试。' });
    }
    try {
      const query = new URLSearchParams(request.url.slice(pathname.length + 1));
      const result = await route[request.method](query, request, response);
      if (result !== undefined && !response.destroyed) sendJson(response, 200, result);
    } catch (error) {
      if (response.destroyed) return;
      if (error instanceof ScholarError) return sendJson(response, error.status, { error: error.message });
      sendJson(response, 502, { error: '暂时无法获取论文资料，请稍后重试。' });
    }
  };
}
