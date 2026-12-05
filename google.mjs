import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const defaultEndpoints = {
  auth: 'https://accounts.google.com/o/oauth2/v2/auth',
  token: 'https://oauth2.googleapis.com/token',
  revoke: 'https://oauth2.googleapis.com/revoke',
  userinfo: 'https://openidconnect.googleapis.com/v1/userinfo',
  drive: 'https://www.googleapis.com/drive/v3',
  upload: 'https://www.googleapis.com/upload/drive/v3',
};
const scope = 'openid email profile https://www.googleapis.com/auth/drive.readonly https://www.googleapis.com/auth/drive.appdata';
const stateLifetime = 10 * 60_000;
const refreshWindow = 60_000;
const pdfLimit = 60 * 1024 * 1024;
const syncLimit = 20 * 1024 * 1024;
const fileFields = 'id,name,modifiedTime,size';
const notSignedIn = '还没有登录 Google';
const loginExpired = 'Google 登录已过期，请重新登录';

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function sendJson(response, status, value) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(value));
}

function callbackPage(response, status, message) {
  response.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
  });
  response.end([
    '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<title>Google 登录 · Marginalia</title>',
    '<style>body { margin: 0; padding: 0 16px; background: #ECE3D0; color: #231F1A; font: 14px/1.55 "Segoe UI", "Microsoft YaHei UI", sans-serif; }',
    'main { max-width: 26rem; margin: 18vh auto 0; padding: 32px; background: #FBF8F0; border: 1px solid #DDD4C2; border-radius: 2px;',
    ' box-shadow: 0 1px 2px rgb(62 46 28 / .06), 0 8px 24px rgb(62 46 28 / .05); }',
    '.k { margin: 0 0 8px; font: italic 12px "Times New Roman", serif; color: #A63429; }',
    'h1 { margin: 0 0 16px; font: 400 20px/1.35 "Times New Roman", "Yu Mincho", serif; }',
    'p { margin: 0; color: #5B5347; } a { color: #1F3A5F; text-underline-offset: 3px; }</style>',
    '</head><body><main><p class="k">Marginalia · 页边</p><h1>' + message + '</h1>',
    '<p>可以关闭此标签页了。如果用的是网页版，也可以<a href="/">打开书桌</a>。</p></main></body></html>',
  ].join(''));
}

async function readOptional(file) {
  try {
    return await readFile(file);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return null;
  }
}

async function writeAtomic(file, data) {
  const temporary = file + '.' + randomUUID() + '.tmp';
  try {
    await writeFile(temporary, data, { mode: 0o600, flag: 'wx' });
    await rename(temporary, file);
  } finally {
    await rm(temporary, { force: true });
  }
}

async function collectBody(source, limit, message) {
  const chunks = [];
  let length = 0;
  for await (const chunk of source) {
    length += chunk.byteLength;
    if (length > limit) throw new RequestError(413, message);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, length);
}

async function readJsonBody(request, limit = Infinity, tooLarge) {
  if (Number(request.headers['content-length']) > limit) throw new RequestError(413, tooLarge);
  const bytes = await collectBody(request.iterator({ destroyOnReturn: false }), limit, tooLarge);
  try {
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    return { bytes, value: JSON.parse(text) };
  } catch {
    throw new RequestError(400, '请求体不是有效的 JSON');
  }
}

function endpoint(base, suffix = '', params = {}) {
  const url = new URL(base);
  if (suffix) url.pathname = url.pathname.replace(/\/+$/, '') + suffix;
  for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
  return url;
}

function driveLiteral(value) {
  return "'" + value.replaceAll('\\', '\\\\').replaceAll("'", "\\'") + "'";
}

function fileInfo({ id, name, modifiedTime, size }) {
  return { id, name, modifiedTime, size };
}

function oauthPost(url, params, timeout = 15_000) {
  return fetch(url, {
    method: 'POST',
    body: new URLSearchParams(params),
    redirect: 'error',
    signal: AbortSignal.timeout(timeout),
  });
}

function tokenFromResponse(body, user, previousRefreshToken) {
  const { access_token: accessToken, refresh_token: refreshToken = previousRefreshToken } = body;
  const lifetime = Number(body.expires_in);
  if (typeof accessToken !== 'string' || !accessToken ||
      typeof refreshToken !== 'string' || !refreshToken || !Number.isFinite(lifetime) || lifetime < 0) {
    throw new RequestError(502, 'Google 返回的登录信息不完整，请重新登录');
  }
  return { refreshToken, accessToken, expiresAt: Date.now() + lifetime * 1000, user };
}

export function createGoogleHandler({
  dataDir = process.env.MARGINALIA_DATA || path.join(homedir(), '.marginalia'),
  secretStore,
  googleEndpoints,
  defaultClient,
} = {}) {
  const storage = path.resolve(dataDir);
  mkdirSync(storage, { recursive: true, mode: 0o700 });
  const configPath = path.join(storage, 'google-config.json');
  const tokenPath = path.join(storage, 'google-token.json');
  const endpoints = { ...defaultEndpoints, ...googleEndpoints };

  const pendingLogins = new Map();
  const syncWrites = new Map();
  let credentialQueue = Promise.resolve();
  let sessionVersion = 0;
  let latestLoginState = null;
  let lastLogin = null;

  function withCredentials(action) {
    const result = credentialQueue.then(action);
    credentialQueue = result.catch(() => {});
    return result;
  }

  // A client bundled with the app (google-client.json at build time) is used until the user saves their own.
  const builtin = defaultClient?.clientId ? { clientId: String(defaultClient.clientId), clientSecret: String(defaultClient.clientSecret || ''), builtin: true } : null;

  async function readSavedConfig() {
    const bytes = await readOptional(configPath);
    return bytes ? JSON.parse(bytes.toString('utf8')) : { clientId: '', clientSecret: '' };
  }

  async function readConfig() {
    const saved = await readSavedConfig();
    return !saved.clientId && builtin ? builtin : saved;
  }

  async function readToken() {
    const bytes = await readOptional(tokenPath);
    if (!bytes) return null;
    return JSON.parse(secretStore ? secretStore.decrypt(bytes) : bytes.toString('utf8'));
  }

  function writeToken(token) {
    const text = JSON.stringify(token);
    return writeAtomic(tokenPath, secretStore ? secretStore.encrypt(text) : text);
  }

  async function clearSession() {
    await rm(tokenPath, { force: true });
    sessionVersion++;
  }

  function oauthCredentials(config) {
    const credentials = { client_id: config.clientId };
    if (config.clientSecret && config.builtin) credentials.client_secret = config.clientSecret;
    else if (config.clientSecret) {
      credentials.client_secret = secretStore
        ? secretStore.decrypt(Buffer.from(config.clientSecret, 'base64'))
        : config.clientSecret;
    }
    return credentials;
  }

  async function getConfig() {
    const config = await readConfig();
    if (config.builtin) return { clientId: '', hasSecret: false, builtin: true };
    return { clientId: config.clientId, hasSecret: Boolean(config.clientSecret), builtin: false };
  }

  async function setConfig({ request }) {
    const { value } = await readJsonBody(request);
    if (typeof value?.clientId !== 'string' ||
        (Object.hasOwn(value, 'clientSecret') && typeof value.clientSecret !== 'string')) {
      throw new RequestError(400, '请填写有效的 Google 客户端配置');
    }

    return withCredentials(async () => {
      const previous = await readSavedConfig();
      const { clientId } = value;
      let clientSecret = previous.clientSecret;
      if (Object.hasOwn(value, 'clientSecret')) {
        const secret = value.clientSecret;
        clientSecret = secret && secretStore ? secretStore.encrypt(secret).toString('base64') : secret;
      }
      const effectiveBefore = (await readConfig()).clientId;
      const effectiveAfter = clientId || builtin?.clientId || '';
      if (effectiveAfter !== effectiveBefore) await clearSession();
      await writeAtomic(configPath, JSON.stringify({ clientId, clientSecret }));
      if (clientId !== previous.clientId || clientSecret !== previous.clientSecret) pendingLogins.clear();
      return { ok: true };
    });
  }

  function status() {
    return withCredentials(async () => {
      const { clientId, builtin: isBuiltin } = await readConfig();
      const token = await readToken();
      return { configured: Boolean(clientId), builtin: Boolean(isBuiltin), signedIn: Boolean(token), user: token?.user ?? null, lastLogin };
    });
  }

  function login({ port }) {
    return withCredentials(async () => {
      lastLogin = null;
      const { clientId } = await readConfig();
      if (!clientId) throw new RequestError(400, '请先配置 Google 客户端 ID');

      const now = Date.now();
      for (const [state, pending] of pendingLogins) {
        if (pending.expiresAt <= now) pendingLogins.delete(state);
      }
      const state = randomBytes(32).toString('base64url');
      const verifier = randomBytes(32).toString('base64url');
      const redirectUri = 'http://127.0.0.1:' + port + '/oauth/callback';
      latestLoginState = state;
      pendingLogins.set(state, { verifier, redirectUri, startedAt: now, expiresAt: now + stateLifetime });
      const url = endpoint(endpoints.auth, '', {
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        scope,
        access_type: 'offline',
        prompt: 'consent',
        code_challenge: createHash('sha256').update(verifier).digest('base64url'),
        code_challenge_method: 'S256',
        state,
      });
      return { url: url.href };
    });
  }

  function callback({ query, response }) {
    return withCredentials(async () => {
      const state = query.get('state');
      const pending = pendingLogins.get(state);
      pendingLogins.delete(state);
      const finish = (result, message, status, page) => {
        // Unknown, replayed, or superseded callbacks must not interrupt the active login.
        if (pending && state === latestLoginState) {
          const at = Math.max(Date.now(), pending.startedAt + 1);
          lastLogin = { result, message, at };
        }
        return callbackPage(response, status, page);
      };
      if (!pending || pending.expiresAt <= Date.now()) {
        return finish('failed', '登录链接已过期', 400, '登录链接无效或已过期，请回到 Marginalia 重新登录。');
      }
      if (query.get('error') === 'access_denied') {
        return finish('cancelled', '已取消 Google 授权', 400, '你取消了 Google 授权，可以回到 Marginalia 重新登录。');
      }
      const code = query.get('code');
      if (!code || query.has('error')) {
        return finish('failed', 'Google 未完成授权', 400, 'Google 未完成授权，请回到 Marginalia 重新登录。');
      }

      try {
        const config = await readConfig();
        const exchange = await oauthPost(endpoints.token, {
          ...oauthCredentials(config),
          grant_type: 'authorization_code',
          code,
          code_verifier: pending.verifier,
          redirect_uri: pending.redirectUri,
        });
        if (!exchange.ok) {
          await exchange.body?.cancel();
          throw new Error();
        }
        const token = tokenFromResponse(await exchange.json(), null);
        const userResponse = await fetch(endpoints.userinfo, {
          headers: { Authorization: 'Bearer ' + token.accessToken },
          redirect: 'error',
          signal: AbortSignal.timeout(15_000),
        });
        if (!userResponse.ok) {
          await userResponse.body?.cancel();
          throw new Error();
        }
        const { sub, email, name, picture } = await userResponse.json();
        if (typeof sub !== 'string' || !sub) throw new Error();
        token.user = { sub, email: email ?? '', name: name ?? '', picture: picture ?? '' };
        await writeToken(token);
        sessionVersion++;
        lastLogin = null;
      } catch {
        return finish('failed', '无法完成 Google 授权', 502,
          'Google 登录失败，请回到 Marginalia 重试。若多次失败，请到「API 设置」核对客户端 ID 与密钥。');
      }
      return callbackPage(response, 200, '已登录 Google，可以回到 Marginalia 了。');
    });
  }

  function logout() {
    return withCredentials(async () => {
      let token;
      try {
        token = await readToken();
      } catch {
        // A damaged or unreadable token file should still be removable.
      }
      await clearSession();
      pendingLogins.clear();
      if (token?.refreshToken) {
        try {
          const result = await oauthPost(endpoints.revoke, { token: token.refreshToken }, 5_000);
          await result.body?.cancel();
        } catch {
          // Local logout is complete even if Google could not revoke the token.
        }
      }
      return { ok: true };
    });
  }

  function getSession(rejectedSession) {
    return withCredentials(async () => {
      if (rejectedSession && rejectedSession.version !== sessionVersion) {
        throw new RequestError(401, notSignedIn);
      }
      let token = await readToken();
      if (!token) throw new RequestError(401, notSignedIn);
      const needsRefresh = rejectedSession
        ? token.accessToken === rejectedSession.accessToken && token.expiresAt === rejectedSession.expiresAt
        : token.expiresAt - Date.now() <= refreshWindow;
      if (needsRefresh) {
        const config = await readConfig();
        const result = await oauthPost(endpoints.token, {
          ...oauthCredentials(config),
          grant_type: 'refresh_token',
          refresh_token: token.refreshToken,
        });
        const body = await result.json().catch(() => null);
        if (!result.ok && body?.error === 'invalid_grant') {
          await clearSession();
          throw new RequestError(401, loginExpired);
        }
        if (!result.ok || !body) throw new RequestError(502, '暂时无法刷新 Google 登录，请稍后重试');
        token = tokenFromResponse(body, token.user, token.refreshToken);
        await writeToken(token);
      }
      return { accessToken: token.accessToken, expiresAt: token.expiresAt, version: sessionVersion };
    });
  }

  async function driveFetch(session, url, { signal, method = 'GET', contentType, body } = {}) {
    const send = () => {
      if (session.version !== sessionVersion) throw new RequestError(401, notSignedIn);
      const headers = { Authorization: 'Bearer ' + session.accessToken };
      if (contentType) headers['Content-Type'] = contentType;
      return fetch(url, { method, headers, body, signal, redirect: 'error' });
    };

    let upstream = await send();
    if (upstream.status === 401) {
      await upstream.body?.cancel();
      Object.assign(session, await getSession(session));
      upstream = await send();
    }
    if (session.version !== sessionVersion) {
      await upstream.body?.cancel();
      throw new RequestError(401, notSignedIn);
    }
    if (!upstream.ok && upstream.status !== 404) {
      await upstream.body?.cancel();
      if (upstream.status === 401) throw new RequestError(401, loginExpired);
      throw new RequestError(502, 'Google Drive 暂时无法处理请求，请稍后重试');
    }
    return upstream;
  }

  function driveFiles(suffix = '', params) {
    return endpoint(endpoints.drive, '/files' + suffix, params);
  }

  async function driveList({ query, session, signal }) {
    let q = "mimeType='application/pdf' and trashed=false";
    if (query.get('q')) q += ' and name contains ' + driveLiteral(query.get('q'));
    const params = {
      q,
      orderBy: 'modifiedTime desc',
      pageSize: 50,
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
      fields: 'nextPageToken,files(' + fileFields + ')',
    };
    if (query.get('pageToken')) params.pageToken = query.get('pageToken');
    const result = await driveFetch(session, driveFiles('', params), { signal });
    if (!result.ok) {
      await result.body?.cancel();
      throw new RequestError(502, '暂时无法读取 Google Drive 文件列表，请稍后重试');
    }
    const { files = [], nextPageToken = null } = await result.json();
    return { files: files.map(fileInfo), nextPageToken };
  }

  async function driveFile({ query, session, signal, response }) {
    const id = query.get('id') ?? '';
    if (!/^[\w-]{10,200}$/.test(id)) throw new RequestError(400, 'Google Drive 文件 ID 格式不正确');
    const result = await driveFetch(session, driveFiles('/' + id, { alt: 'media', supportsAllDrives: true }), { signal });
    if (!result.ok) {
      await result.body?.cancel();
      throw new RequestError(404, '找不到这个 Google Drive 文件');
    }
    const tooLarge = 'PDF 超过 60 MB，请换成较小的文件';
    if (Number(result.headers.get('content-length')) > pdfLimit) {
      await result.body?.cancel();
      throw new RequestError(413, tooLarge);
    }
    const pdf = await collectBody(result.body ?? [], pdfLimit, tooLarge);
    response.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Length': pdf.length });
    response.end(pdf);
  }

  async function* syncFiles(session, signal, name) {
    const params = {
      spaces: 'appDataFolder',
      q: 'trashed=false',
      orderBy: 'modifiedTime desc',
      pageSize: 1000,
      fields: 'nextPageToken,files(' + fileFields + ')',
    };
    if (name !== undefined) params.q += ' and name = ' + driveLiteral(name);
    do {
      const result = await driveFetch(session, driveFiles('', params), { signal });
      if (!result.ok) {
        await result.body?.cancel();
        throw new RequestError(502, '暂时无法读取同步文件列表，请稍后重试');
      }
      const page = await result.json();
      yield* page.files ?? [];
      params.pageToken = page.nextPageToken;
    } while (params.pageToken);
  }

  async function syncList({ session, signal }) {
    const files = [];
    for await (const file of syncFiles(session, signal)) files.push(fileInfo(file));
    return { files };
  }

  function syncName(query) {
    const name = query.get('name') ?? '';
    if (!/^[\w.-]{1,100}$/.test(name)) throw new RequestError(400, '同步文件名格式不正确');
    return name;
  }

  async function findSyncFile(session, signal, name) {
    for await (const file of syncFiles(session, signal, name)) return file;
    return null;
  }

  async function getSyncFile({ query, session, signal, response }) {
    const name = syncName(query);
    const file = await findSyncFile(session, signal, name);
    if (file) {
      const result = await driveFetch(session, driveFiles('/' + encodeURIComponent(file.id), { alt: 'media' }), { signal });
      if (result.ok) {
        response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        if (result.body) await pipeline(Readable.fromWeb(result.body), response);
        else response.end();
        return;
      }
      await result.body?.cancel();
    }
    throw new RequestError(404, '找不到这个同步文件');
  }

  async function withSyncWrite(name, action) {
    const result = (syncWrites.get(name) ?? Promise.resolve()).then(action);
    const settled = result.catch(() => {});
    syncWrites.set(name, settled);
    try {
      return await result;
    } finally {
      if (syncWrites.get(name) === settled) syncWrites.delete(name);
    }
  }

  async function putSyncFile({ request, query, session, signal }) {
    const name = syncName(query);
    const { bytes } = await readJsonBody(request, syncLimit, '同步文件超过 20 MB');
    return withSyncWrite(name, async () => {
      const file = await findSyncFile(session, signal, name);
      const fields = 'id,modifiedTime';
      if (file) {
        const url = endpoint(endpoints.upload, '/files/' + encodeURIComponent(file.id), { uploadType: 'media', fields });
        const result = await driveFetch(session, url, {
          signal, method: 'PATCH', contentType: 'application/json', body: bytes,
        });
        if (result.ok) {
          const { id, modifiedTime } = await result.json();
          return { id, modifiedTime };
        }
        await result.body?.cancel();
        // A different device may have deleted the file since the lookup.
      }
      const boundary = 'marginalia-' + randomUUID();
      const metadata = JSON.stringify({ name, parents: ['appDataFolder'], mimeType: 'application/json' });
      const body = Buffer.concat([
        Buffer.from('--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' +
          metadata + '\r\n--' + boundary + '\r\nContent-Type: application/json\r\n\r\n'),
        bytes,
        Buffer.from('\r\n--' + boundary + '--\r\n'),
      ]);
      const url = endpoint(endpoints.upload, '/files', { uploadType: 'multipart', fields });
      const result = await driveFetch(session, url, {
        signal, method: 'POST', contentType: 'multipart/related; boundary=' + boundary, body,
      });
      if (!result.ok) {
        await result.body?.cancel();
        throw new RequestError(502, '暂时无法保存同步文件，请稍后重试');
      }
      const { id, modifiedTime } = await result.json();
      return { id, modifiedTime };
    });
  }

  function deleteSyncFile({ query, session, signal }) {
    const name = syncName(query);
    return withSyncWrite(name, async () => {
      const ids = [];
      for await (const file of syncFiles(session, signal, name)) ids.push(file.id);
      for (const id of ids) {
        const result = await driveFetch(session, driveFiles('/' + encodeURIComponent(id)), { method: 'DELETE', signal });
        await result.body?.cancel();
      }
      return { ok: true };
    });
  }

  const routes = {
    '/api/google/config': { GET: getConfig, POST: setConfig },
    '/api/google/status': { GET: status },
    '/api/google/login': { POST: login },
    '/api/google/logout': { POST: logout },
    '/api/google/drive/list': { GET: driveList },
    '/api/google/drive/file': { GET: driveFile },
    '/api/google/sync/list': { GET: syncList },
    '/api/google/sync/file': { GET: getSyncFile, PUT: putSyncFile, DELETE: deleteSyncFile },
    '/oauth/callback': { GET: callback },
  };

  return async function handleGoogle(request, response, pathname, port) {
    const isCallback = pathname === '/oauth/callback';
    response.setHeader('Cache-Control', 'no-store');
    if (!isCallback && request.headers['x-marginalia'] !== '1') {
      return sendJson(response, 403, { error: '缺少 Marginalia 请求标记' });
    }
    const route = routes[pathname];
    if (!route) return sendJson(response, 404, { error: '找不到此接口，请检查请求地址' });
    if (!Object.hasOwn(route, request.method)) {
      response.setHeader('Allow', Object.keys(route).join(', '));
      if (isCallback) return callbackPage(response, 405, '登录回调需要在浏览器中打开，请回到 Marginalia 重新登录。');
      return sendJson(response, 405, { error: '请求方法不正确，请检查后重试' });
    }

    const controller = new AbortController();
    response.once('close', () => controller.abort());
    try {
      const authRequired = pathname.startsWith('/api/google/drive/') || pathname.startsWith('/api/google/sync/');
      const session = authRequired ? await getSession() : null;
      const query = new URLSearchParams(request.url.slice(pathname.length + 1));
      const result = await route[request.method]({ request, response, query, port, session, signal: controller.signal });
      if (result !== undefined) sendJson(response, 200, result);
    } catch (error) {
      if (response.destroyed) return;
      if (response.headersSent) return response.destroy();
      if (error instanceof RequestError) return sendJson(response, error.status, { error: error.message });
      sendJson(response, 502, { error: '暂时无法完成 Google 请求，请稍后重试' });
    }
  };
}

