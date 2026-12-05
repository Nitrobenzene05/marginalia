import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL, URL, URLSearchParams } from 'node:url';
import { createGoogleHandler } from './google.mjs';
import { createFolderSyncHandler } from './folder-sync.mjs';

const projectRoot = path.dirname(fileURLToPath(import.meta.url));
const publicRoot = path.join(projectRoot, 'public');
const pdfjsRoot = path.join(projectRoot, 'node_modules', 'pdfjs-dist', 'build');
const vendorPrefix = '/vendor/pdfjs/';
const pdfLimit = 60 * 1024 * 1024;
const pdfSignature = Buffer.from('%PDF');
const redirectStatuses = new Set([301, 302, 303, 307, 308]);
export const arxivId = /^(?:\d{2}(?:0[1-9]|1[0-2])\.\d{4,5}|[a-z][a-z0-9-]*(?:\.[A-Z]{2})?\/\d{2}(?:0[1-9]|1[0-2])\d{3})(?:v[1-9]\d*)?$/;
const contentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

function sendError(response, status, error) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify({ error }));
}

function isInside(root, file) {
  const relative = path.relative(root, file);
  return relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
}

async function serveStatic(request, response, pathname) {
  if (request.method !== 'GET') {
    response.writeHead(405, { Allow: 'GET' }).end('请使用 GET 请求');
    return;
  }

  const vendor = pathname.startsWith(vendorPrefix);
  const root = vendor ? pdfjsRoot : publicRoot;
  const relativePath = vendor ? pathname.slice(vendorPrefix.length - 1) : pathname;
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(relativePath).replaceAll('\\', '/');
  } catch {
    response.writeHead(400).end('文件路径格式不正确');
    return;
  }

  const file = path.resolve(root, '.' + (decodedPath === '/' && !vendor ? '/index.html' : decodedPath));
  if (decodedPath.includes('\0') || !isInside(root, file)) {
    response.writeHead(403).end('不能访问此文件路径');
    return;
  }

  let realFile;
  try {
    const realRoot = await fs.promises.realpath(root);
    realFile = await fs.promises.realpath(file);
    if (!isInside(realRoot, realFile)) {
      response.writeHead(403).end('不能访问此文件路径');
      return;
    }
    if (!(await fs.promises.stat(realFile)).isFile()) {
      response.writeHead(404).end('找不到此文件');
      return;
    }
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') {
      response.writeHead(404).end('找不到此文件');
      return;
    }
    throw error;
  }

  const type = contentTypes[path.extname(file).toLowerCase()] ?? 'application/octet-stream';
  if (response.destroyed) return;
  const stream = fs.createReadStream(realFile);
  response.once('close', () => stream.destroy());
  stream.once('error', () => {
    if (response.headersSent) response.destroy();
    else if (!response.destroyed) response.writeHead(404).end('无法读取此文件');
  });
  stream.once('open', () => {
    response.setHeader('Content-Type', type);
    stream.pipe(response);
  });
}

async function forwardChat(request, response, signal) {
  const key = request.headers['x-llm-key']?.trim();
  if (!key) return sendError(response, 401, '缺少 API Key');

  let endpoint;
  try {
    endpoint = new URL(request.headers['x-llm-base'] ?? 'https://api.deepseek.com');
    if (!['http:', 'https:'].includes(endpoint.protocol) || endpoint.username || endpoint.password) {
      throw new Error();
    }
  } catch {
    return sendError(response, 400, 'LLM 接口地址格式不正确，请填写完整的 HTTP 或 HTTPS 地址');
  }
  endpoint.pathname = endpoint.pathname.replace(/\/+$/, '') + '/chat/completions';

  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  const body = Buffer.concat(chunks);
  try {
    JSON.parse(body.toString('utf8'));
  } catch {
    return sendError(response, 400, '请求体不是有效的 JSON，请检查对话请求格式');
  }

  const upstream = await fetch(endpoint, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body,
    redirect: 'manual',
    signal,
  });

  const contentType = upstream.headers.get('content-type');
  if (contentType) response.setHeader('Content-Type', contentType);
  response.writeHead(upstream.status).flushHeaders();
  if (upstream.body) {
    for await (const chunk of upstream.body) {
      await new Promise((resolve, reject) => {
        response.write(chunk, error => error ? reject(error) : resolve());
      });
    }
  }
  response.end();
}

function httpsUrl(value, base) {
  try {
    const url = new URL(value, base);
    if (url.protocol === 'https:' && !url.username && !url.password) return url;
  } catch {
    return null;
  }
  return null;
}

async function fetchPdf(response, url, signal) {
  let target = httpsUrl(url);
  if (!target) return sendError(response, 400, '请输入以 https:// 开头的 PDF 链接');

  if (target.hostname === 'arxiv.org' && target.pathname.startsWith('/abs/')) {
    target.pathname = '/pdf/' + target.pathname.slice('/abs/'.length);
  }

  let upstream;
  for (let redirects = 0; ; redirects++) {
    upstream = await fetch(target, { redirect: 'manual', signal });
    if (!redirectStatuses.has(upstream.status)) break;

    await upstream.body?.cancel();
    const location = upstream.headers.get('location');
    if (!location || redirects === 20) {
      return sendError(response, 502, 'PDF 链接无法完成跳转，请换成 PDF 直链');
    }
    target = httpsUrl(location, target);
    if (!target) {
      return sendError(response, 400, 'PDF 链接跳转到了不支持的地址，请换成 HTTPS 直链');
    }
  }

  if (!upstream.ok) {
    await upstream.body?.cancel();
    return sendError(response, 502, '无法从该地址下载 PDF，请检查链接或换成 PDF 直链');
  }

  const tooLarge = () => sendError(response, 413, 'PDF 超过 60 MB，请换成较小的文件');
  if (Number(upstream.headers.get('content-length')) > pdfLimit) {
    await upstream.body?.cancel();
    return tooLarge();
  }

  const chunks = [];
  let size = 0;
  if (upstream.body) {
    for await (const chunk of upstream.body) {
      size += chunk.byteLength;
      if (size > pdfLimit) return tooLarge();
      chunks.push(chunk);
    }
  }
  const pdf = Buffer.concat(chunks, size);
  const contentType = upstream.headers.get('content-type') ?? '';
  if (!contentType.toLowerCase().includes('pdf') && !pdf.subarray(0, pdfSignature.length).equals(pdfSignature)) {
    return sendError(response, 415, '链接不是 PDF，请换成 PDF 直链或 arXiv 编号');
  }
  response.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Length': pdf.length });
  response.end(pdf);
}

const xmlEntities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function decodeXml(text) {
  return text.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (match, entity) => {
    if (!entity.startsWith('#')) return xmlEntities[entity] ?? match;
    const hex = entity[1].toLowerCase() === 'x';
    const code = Number.parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10);
    return code <= 0x10ffff ? String.fromCodePoint(code) : match;
  });
}

export function xmlText(xml, tag) {
  const value = xml.match(new RegExp('<' + tag + '\\b[^>]*>([\\s\\S]*?)</' + tag + '\\s*>'))?.[1] ?? '';
  const cdata = value.trim().match(/^<!\[CDATA\[([\s\S]*?)\]\]>$/);
  return (cdata ? cdata[1] : decodeXml(value)).replace(/\s+/g, ' ').trim();
}

export function xmlAttribute(tag, name) {
  const value = tag.match(new RegExp('\\s' + name + '\\s*=\\s*(["\'])(.*?)\\1', 's'))?.[2] ?? '';
  return decodeXml(value);
}

async function fetchArxiv(response, id, signal) {
  if (!id || !arxivId.test(id)) {
    return sendError(response, 400, 'arXiv 编号格式不正确，请输入 2401.12345 或 hep-th/9901001 这样的编号');
  }

  const query = new URL('https://export.arxiv.org/api/query');
  query.searchParams.set('id_list', id);
  const upstream = await fetch(query, { signal });
  if (!upstream.ok) {
    await upstream.body?.cancel();
    return sendError(response, 502, 'arXiv 暂时无法返回论文资料，请稍后重试');
  }

  const xml = await upstream.text();
  const entry = xml.match(/<entry\b[^>]*>([\s\S]*?)<\/entry\s*>/)?.[1];
  const entryId = entry && xmlText(entry, 'id').match(/^https?:\/\/(?:[^/]+\.)?arxiv\.org\/abs\/(.+)$/)?.[1];
  if (!entryId || !arxivId.test(entryId)) {
    return sendError(response, 404, '找不到这篇 arXiv 论文，请检查编号和版本');
  }

  const authors = Array.from(entry.matchAll(/<author\b[^>]*>([\s\S]*?)<\/author\s*>/g),
    match => xmlText(match[1], 'name'));
  const categories = Array.from(entry.matchAll(/<category\b[^>]*>/g),
    match => xmlAttribute(match[0], 'term'));
  const primaryTag = entry.match(/<(?:[\w.-]+:)?primary_category\b[^>]*>/)?.[0] ?? '';
  const pdfLink = Array.from(entry.matchAll(/<link\b[^>]*>/g), match => match[0])
    .find(tag => xmlAttribute(tag, 'title') === 'pdf' || xmlAttribute(tag, 'type') === 'application/pdf');
  const pdfUrl = pdfLink && xmlAttribute(pdfLink, 'href');

  response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify({
    id: entryId,
    title: xmlText(entry, 'title'),
    authors,
    summary: xmlText(entry, 'summary'),
    categories,
    primary: xmlAttribute(primaryTag, 'term'),
    published: xmlText(entry, 'published'),
    pdfUrl: pdfUrl ? pdfUrl.replace(/^http:/, 'https:') : 'https://arxiv.org/pdf/' + entryId,
  }));
}

const apiRoutes = new Map([
  ['/api/chat', { method: 'POST', handle: forwardChat }],
  ['/api/fetch', { method: 'GET', handle: (query, response, signal) => fetchPdf(response, query.get('url'), signal) }],
  ['/api/arxiv', { method: 'GET', handle: (query, response, signal) => fetchArxiv(response, query.get('id'), signal) }],
]);

export function createServer(options = {}) {
  const handleGoogle = createGoogleHandler(options);
  const handleFolder = createFolderSyncHandler(options);
  let scholarHandler;
  // Let the application return the same 403 for missing and invalid Host headers.
  const server = http.createServer({ requireHostHeader: false });
  const handleRequest = async (request, response, expectContinue = false) => {
    const port = server.address()?.port;
    const hosts = request.headersDistinct.host;
    if (!port || hosts?.length !== 1 ||
        (hosts[0] !== '127.0.0.1:' + port && hosts[0] !== 'localhost:' + port)) {
      return sendError(response, 403, '只能通过本机地址访问 Marginalia');
    }
    if (expectContinue) response.writeContinue();

    // Use the raw path so a URL parser cannot remove traversal segments before validation.
    const pathname = request.url.split('?', 1)[0];
    if (pathname.startsWith('/api/google/') || pathname === '/oauth/callback') {
      return handleGoogle(request, response, pathname, port);
    }
    if (pathname.startsWith('/api/folder/')) return handleFolder(request, response, pathname);
    if (pathname.startsWith('/api/scholar/')) {
      if (request.headers['x-marginalia'] !== '1') {
        return sendError(response, 403, '缺少 Marginalia 请求标记，请从应用内重试。');
      }
      try {
        // Older desktop bundles omit scholar.mjs from their packaging allowlist.
        scholarHandler ??= import('./scholar.mjs').then(({ createScholarHandler }) => createScholarHandler(options));
        const handleScholar = await scholarHandler;
        return await handleScholar(request, response, pathname);
      } catch {
        if (response.destroyed) return;
        if (response.headersSent) return response.destroy();
        return sendError(response, 500, '无法启动论文搜索服务，请检查应用安装后重试。');
      }
    }
    const api = pathname.startsWith('/api/');
    if (!api) {
      try {
        await serveStatic(request, response, pathname);
      } catch {
        if (!response.destroyed) response.writeHead(500).end('暂时无法读取文件，请稍后重试');
      }
      return;
    }

    const route = apiRoutes.get(pathname);
    if (!route) return sendError(response, 404, '找不到此接口，请检查请求地址');
    if (request.method !== route.method) {
      response.setHeader('Allow', route.method);
      return sendError(response, 405, '请求方法不正确，请使用 ' + route.method);
    }

    const controller = new AbortController();
    response.once('close', () => controller.abort());
    try {
      const input = route.method === 'POST'
        ? request
        : new URLSearchParams(request.url.slice(pathname.length + 1));
      await route.handle(input, response, controller.signal);
    } catch {
      if (response.destroyed) return;
      if (response.headersSent) response.destroy();
      else sendError(response, 502, '无法获取上游响应，请检查网络或接口地址后重试');
    }
  };
  server.on('request', handleRequest);
  server.on('checkContinue', (request, response) => handleRequest(request, response, true));
  return server;
}

const runDirectly = process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url;
if (runDirectly) {
  const port = Number(process.env.PORT || 5178);
  const server = createServer();
  server.once('error', error => {
    console.error(error.code === 'EADDRINUSE'
      ? '端口 ' + port + ' 被其他程序占用。关掉占用它的程序后再打开。'
      : '服务启动失败：' + error.message);
    process.exitCode = 1;
  });
  server.listen(port, '127.0.0.1', () => {
    console.log('Marginalia → http://127.0.0.1:' + server.address().port);
  });
}
