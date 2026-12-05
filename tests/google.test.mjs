import assert from 'node:assert/strict';
import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { once } from 'node:events';
import { createServer } from '../server.mjs';

const clientId = 'test-desktop.apps.googleusercontent.com';
const clientSecret = randomUUID();
const refreshToken = randomUUID();
const accessToken = randomUUID();
const refreshedToken = randomUUID();
const user = { sub: '12345', email: 'reader@example.test', name: 'Reader', picture: 'https://example.test/avatar' };
const pdfId = 'paper_123456';
const pdf = Buffer.from('%PDF-1.7\nfake PDF bytes');
const modifiedTime = '2026-12-05T00:00:00.000Z';
const mb = 1024 * 1024;

function json(response, status, value) {
  response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(value));
}

async function readBody(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  return Buffer.concat(chunks);
}

async function listen(t, server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => {
    server.close(resolve);
    server.closeAllConnections();
  }));
  return 'http://127.0.0.1:' + server.address().port;
}

async function fixture(t, options = {}) {
  const temp = await mkdtemp(path.join(tmpdir(), 'marginalia-google-'));
  const dataDir = path.join(temp, 'data');
  const configPath = path.join(dataDir, 'google-config.json');
  const tokenPath = path.join(dataDir, 'google-token.json');
  const mock = {
    exchanges: 0, refreshes: 0, revokes: 0, queries: [],
    creates: 0, updates: 0, files: new Map(),
  };
  const fakeGoogle = http.createServer(async (request, response) => {
    const url = new URL(request.url, 'http://localhost');
    const query = url.searchParams;
    const { method } = request;
    try {
      if (url.pathname === '/token') {
        const form = new URLSearchParams((await readBody(request)).toString());
        mock.clientValid = form.get('client_id') === clientId && form.get('client_secret') === clientSecret;
        if (form.get('grant_type') === 'authorization_code') {
          mock.exchanges++;
          mock.proofValid = createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url') === mock.challenge;
          mock.redirectValid = form.get('redirect_uri') === mock.redirectUri;
          if (form.get('code') !== 'good-code' || !mock.clientValid || !mock.proofValid || !mock.redirectValid) {
            return json(response, 400, { error: 'invalid_grant', error_description: clientSecret });
          }
          return json(response, 200, { access_token: accessToken, refresh_token: refreshToken, expires_in: 3600 });
        }
        mock.refreshes++;
        mock.refreshValid = form.get('grant_type') === 'refresh_token' &&
          form.get('refresh_token') === refreshToken && mock.clientValid;
        if (mock.invalidGrant || !mock.refreshValid) {
          return json(response, 400, { error: 'invalid_grant', error_description: refreshToken });
        }
        return json(response, 200, { access_token: refreshedToken, expires_in: 3600 });
      }
      if (url.pathname === '/revoke') {
        mock.revokes++;
        const form = new URLSearchParams((await readBody(request)).toString());
        mock.revokeValid = form.get('token') === refreshToken;
        return json(response, 500, { error: refreshToken });
      }
      if (url.pathname === '/userinfo') {
        if (request.headers.authorization !== 'Bearer ' + accessToken) return json(response, 401, {});
        return json(response, 200, { ...user, extra: clientSecret });
      }

      const bearer = request.headers.authorization;
      if (mock.rejectBoth || (bearer === 'Bearer ' + accessToken && mock.rejectOriginal) ||
          (bearer !== 'Bearer ' + accessToken && bearer !== 'Bearer ' + refreshedToken)) {
        return json(response, 401, { error: accessToken });
      }

      if (url.pathname === '/drive/files') {
        mock.queries.push(query);
        if (query.get('spaces') !== 'appDataFolder') {
          return json(response, 200, {
            files: [{ id: pdfId, name: 'Paper.pdf', size: String(pdf.length), modifiedTime, extra: clientSecret }],
            nextPageToken: 'page-2',
          });
        }
        const name = query.get('q').match(/ and name = '([\w.-]+)'$/)?.[1];
        const files = [...mock.files.values()]
          .filter(file => !name || file.name === name)
          .map(({ id, name, content, modifiedTime }) => ({ id, name, size: String(Buffer.byteLength(content)), modifiedTime }));
        if (mock.paginateSync && !query.has('pageToken')) {
          return json(response, 200, { files: [], nextPageToken: 'sync-page-2' });
        }
        return json(response, 200, { files });
      }
      if (url.pathname === '/drive/files/' + pdfId && query.get('alt') === 'media') {
        if (mock.oversizedPdf === 'header') {
          response.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Length': 60 * mb + 1 });
          response.flushHeaders();
          return;
        }
        if (mock.oversizedPdf === 'chunked') {
          response.writeHead(200, { 'Content-Type': 'application/pdf' });
          const chunk = Buffer.alloc(mb);
          for (let i = 0; i < 60; i++) {
            await new Promise((resolve, reject) => response.write(chunk, error => error ? reject(error) : resolve()));
          }
          return response.end('x');
        }
        return response.writeHead(200, { 'Content-Type': 'application/pdf' }).end(pdf);
      }
      if (url.pathname === '/upload/files' && method === 'POST') {
        const boundary = request.headers['content-type']?.match(/^multipart\/related; boundary=(.+)$/)?.[1];
        const text = (await readBody(request)).toString();
        const parts = boundary ? text.split('--' + boundary) : [];
        if (query.get('uploadType') !== 'multipart' || parts.length !== 4) return json(response, 400, {});
        const metadata = JSON.parse(parts[1].slice(parts[1].indexOf('\r\n\r\n') + 4, -2));
        mock.createMetadata = metadata;
        const content = parts[2].slice(parts[2].indexOf('\r\n\r\n') + 4, -2);
        const id = 'sync_file_' + ++mock.creates;
        mock.files.set(id, { ...metadata, id, content, modifiedTime });
        return json(response, 200, { id, modifiedTime });
      }
      const id = url.pathname.split('/').at(-1);
      const file = mock.files.get(id);
      if (!file) return json(response, 404, {});
      if (url.pathname === '/upload/files/' + id && method === 'PATCH' && query.get('uploadType') === 'media') {
        mock.updates++;
        file.content = (await readBody(request)).toString();
        return json(response, 200, { id, modifiedTime: file.modifiedTime });
      }
      if (url.pathname === '/drive/files/' + id && method === 'DELETE') {
        mock.files.delete(id);
        return response.writeHead(204).end();
      }
      if (url.pathname === '/drive/files/' + id && query.get('alt') === 'media') {
        return response.writeHead(200, { 'Content-Type': 'application/json' }).end(file.content);
      }
      return json(response, 404, {});
    } catch {
      if (response.headersSent) response.destroy();
      else json(response, 500, { error: 'fake Google handler failed' });
    }
  });
  const google = await listen(t, fakeGoogle);
  const server = createServer({
    dataDir,
    googleEndpoints: {
      auth: google + '/auth', token: google + '/token', revoke: google + '/revoke',
      userinfo: google + '/userinfo', drive: google + '/drive', upload: google + '/upload',
    },
    ...options,
  });
  const base = await listen(t, server);
  t.after(() => rm(temp, { recursive: true, force: true }));

  function api(route, init) {
    return fetch(base + '/api/google' + route, {
      ...init, headers: { 'x-marginalia': '1', ...init?.headers },
    });
  }

  async function configure(config = { clientId, clientSecret }) {
    const response = await api('/config', { method: 'POST', body: JSON.stringify(config) });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true });
  }

  async function startLogin() {
    const response = await api('/login', { method: 'POST' });
    assert.equal(response.status, 200);
    const url = new URL((await response.json()).url);
    mock.challenge = url.searchParams.get('code_challenge');
    mock.redirectUri = url.searchParams.get('redirect_uri');
    return url;
  }

  function callback(url, params = {}) {
    const query = new URLSearchParams({ code: 'good-code', state: url.searchParams.get('state'), ...params });
    return fetch(base + '/oauth/callback?' + query);
  }

  async function signIn() {
    await configure();
    const response = await callback(await startLogin());
    assert.equal(response.status, 200);
    return response.text();
  }

  async function expireIn(milliseconds) {
    const token = JSON.parse(await readFile(tokenPath, 'utf8'));
    token.expiresAt = Date.now() + milliseconds;
    await writeFile(tokenPath, JSON.stringify(token));
  }

  return { api, base, google, mock, configPath, tokenPath, configure, startLogin, callback, signIn, expireIn };
}

function requestHost(base, pathname, host) {
  return new Promise((resolve, reject) => {
    const headers = (host ? [host].flat() : []).flatMap(value => ['Host', value]);
    const request = http.get(base + pathname, { headers, setHost: false }, response => {
      response.resume();
      response.once('end', () => resolve(response.statusCode));
    });
    request.once('error', reject);
  });
}

async function errorIs(response, status, message) {
  assert.equal(response.status, status);
  const value = await response.json();
  if (message) assert.deepEqual(value, { error: message });
  else assert.ok(/[\u3400-\u9fff]/.test(value.error));
}

function hasCredentials(text) {
  return [clientSecret, refreshToken, accessToken, refreshedToken].some(secret => text.includes(secret));
}

test('validates the Host on static routes, legacy APIs and OAuth callbacks', async t => {
  const { base } = await fixture(t);
  const { port } = new URL(base);
  assert.equal(await requestHost(base, '/', 'evil.example:' + port), 403);
  assert.equal(await requestHost(base, '/api/arxiv', '127.0.0.1:1'), 403);
  assert.equal(await requestHost(base, '/oauth/callback'), 403);
  assert.equal(await requestHost(base, '/api/google/status', ['localhost:' + port, 'evil.example:' + port]), 403);
  assert.equal(await requestHost(base, '/oauth/callback', 'localhost:' + port), 400);
});

test('requires the marker on Google APIs and login for Drive and sync', async t => {
  const { api, base } = await fixture(t);
  await errorIs(await fetch(base + '/api/google/status'), 403);
  await errorIs(await api('/config', { headers: { 'x-marginalia': '0' } }), 403);
  await errorIs(await api('/drive/list'), 401, '还没有登录 Google');
  await errorIs(await api('/sync/file?name=shelf.json', { method: 'DELETE' }), 401, '还没有登录 Google');
  await errorIs(await api('/login', { method: 'POST' }), 400);
  assert.deepEqual(await (await api('/status')).json(), { configured: false, builtin: false, signedIn: false, user: null, lastLogin: null });
});

test('builds the desktop loopback PKCE authorization URL and keeps an omitted secret', async t => {
  const f = await fixture(t);
  await f.configure();
  await f.configure({ clientId });
  assert.deepEqual(await (await f.api('/config')).json(), { clientId, hasSecret: true, builtin: false });
  const url = await f.startLogin();
  assert.equal(url.origin + url.pathname, f.google + '/auth');
  const p = url.searchParams;
  assert.match(p.get('state'), /^[\w-]{43}$/);
  assert.match(p.get('code_challenge'), /^[\w-]{43}$/);
  assert.equal(p.get('code_challenge_method'), 'S256');
  assert.equal(p.get('redirect_uri'), f.base + '/oauth/callback');
  assert.equal(p.get('scope'),
    'openid email profile https://www.googleapis.com/auth/drive.readonly https://www.googleapis.com/auth/drive.appdata');
  assert.equal(p.get('response_type'), 'code');
  assert.equal(p.get('access_type'), 'offline');
  assert.equal(p.get('prompt'), 'consent');
  assert.ok(!hasCredentials(url.href));
  assert.equal((await f.callback(url)).status, 200);
  assert.ok(f.mock.clientValid && f.mock.proofValid && f.mock.redirectValid);
});

test('rejects wrong, expired and already consumed OAuth states', async t => {
  const f = await fixture(t);
  await f.configure();
  const url = await f.startLogin();
  const wrongState = await f.callback(url, { state: 'incorrect' });
  assert.equal(wrongState.status, 400);
  assert.match(await wrongState.text(), /登录链接无效或已过期/);
  const now = Date.now();
  const clock = t.mock.method(Date, 'now', () => now + 10 * 60_000);
  const expired = await f.callback(url);
  clock.mock.restore();
  assert.equal(expired.status, 400);
  assert.match(await expired.text(), /登录链接无效或已过期/);

  const next = await f.startLogin();
  const denied = await f.callback(next, { error: 'access_denied', error_description: clientSecret });
  assert.equal(denied.status, 400);
  assert.match(await denied.text(), /你取消了 Google 授权/);
  const cancelled = (await (await f.api('/status')).json()).lastLogin;
  assert.equal(cancelled.result, 'cancelled');
  assert.match(cancelled.message, /已取消 Google 授权/);
  assert.ok(Number.isFinite(cancelled.at) && cancelled.at > now);
  assert.ok(!hasCredentials(cancelled.message));
  assert.equal((await f.callback(next)).status, 400);
  assert.deepEqual((await (await f.api('/status')).json()).lastLogin, cancelled);
  await f.startLogin();
  assert.equal((await (await f.api('/status')).json()).lastLogin, null);
  assert.equal(f.mock.exchanges, 0);
  await assert.rejects(readFile(f.tokenPath), { code: 'ENOENT' });
});

test('shows a fixed failure page when code exchange fails and consumes its state', async t => {
  const f = await fixture(t);
  await f.configure();
  const url = await f.startLogin();
  const response = await f.callback(url, { code: 'incorrect' });
  assert.equal(response.status, 502);
  const page = await response.text();
  assert.match(page, /Google 登录失败，请回到 Marginalia 重试。/);
  assert.ok(!hasCredentials(page));
  const failed = (await (await f.api('/status')).json()).lastLogin;
  assert.equal(failed.result, 'failed');
  assert.match(failed.message, /无法完成 Google 授权/);
  assert.ok(Number.isFinite(failed.at));
  assert.ok(!hasCredentials(failed.message));
  assert.equal((await f.callback(url)).status, 400);
  assert.deepEqual((await (await f.api('/status')).json()).lastLogin, failed);
  assert.equal(f.mock.exchanges, 1);
  await assert.rejects(readFile(f.tokenPath), { code: 'ENOENT' });
});

test('clears the most recent login failure after a successful callback', async t => {
  const f = await fixture(t);
  await f.configure();
  const valid = await f.startLogin();
  const failed = await f.startLogin();
  assert.equal((await f.callback(failed, { error: 'server_error', error_description: refreshToken })).status, 400);
  const before = (await (await f.api('/status')).json()).lastLogin;
  assert.equal(before.result, 'failed');
  assert.ok(!hasCredentials(before.message));
  f.mock.challenge = valid.searchParams.get('code_challenge');
  assert.equal((await f.callback(valid)).status, 200);
  assert.deepEqual(await (await f.api('/status')).json(), { configured: true, builtin: false, signedIn: true, user, lastLogin: null });
});

test('clears the saved client secret when an empty string is provided', async t => {
  const f = await fixture(t);
  await f.signIn();
  await f.configure({ clientId: '', clientSecret: '' });
  assert.deepEqual(await (await f.api('/config')).json(), { clientId: '', hasSecret: false, builtin: false });
  assert.deepEqual(await (await f.api('/status')).json(), { configured: false, builtin: false, signedIn: false, user: null, lastLogin: null });
});

test('stores a successful Google login, returns public status and logs out despite revocation failure', async t => {
  const f = await fixture(t);
  const page = await f.signIn();
  assert.match(page, /已登录 Google，可以回到 Marginalia 了。/);
  assert.match(page, /#ECE3D0/);
  assert.match(page, /#231F1A/);
  assert.ok(!hasCredentials(page));
  assert.deepEqual(await (await f.api('/status')).json(), { configured: true, builtin: false, signedIn: true, user, lastLogin: null });
  const saved = JSON.parse(await readFile(f.tokenPath, 'utf8'));
  assert.ok(saved.refreshToken === refreshToken && saved.accessToken === accessToken);
  assert.ok(saved.expiresAt > Date.now());
  assert.deepEqual(await (await f.api('/logout', { method: 'POST' })).json(), { ok: true });
  assert.ok(f.mock.revokeValid);
  assert.equal(f.mock.revokes, 1);
  await assert.rejects(readFile(f.tokenPath), { code: 'ENOENT' });
  assert.deepEqual(await (await f.api('/status')).json(), { configured: true, builtin: false, signedIn: false, user: null, lastLogin: null });
});

test('lists Drive PDFs with escaped query, shared-drive options and pagination', async t => {
  const f = await fixture(t);
  await f.signIn();
  const input = new URLSearchParams({ q: "O'Reilly\\PDF", pageToken: 'first+page' });
  const response = await f.api('/drive/list?' + input);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    files: [{ id: pdfId, name: 'Paper.pdf', size: String(pdf.length), modifiedTime }], nextPageToken: 'page-2',
  });
  const p = f.mock.queries[0];
  assert.equal(p.get('q'), "mimeType='application/pdf' and trashed=false and name contains 'O\\'Reilly\\\\PDF'");
  assert.equal(p.get('orderBy'), 'modifiedTime desc');
  assert.equal(p.get('pageSize'), '50');
  assert.equal(p.get('supportsAllDrives'), 'true');
  assert.equal(p.get('includeItemsFromAllDrives'), 'true');
  assert.equal(p.get('pageToken'), 'first+page');
});

test('returns raw PDFs, rejects malformed IDs and enforces 60 MB for both download modes', async t => {
  const f = await fixture(t);
  await f.signIn();
  await errorIs(await f.api('/drive/file?id=a%2Fb'), 400);
  const route = '/drive/file?id=' + pdfId;
  const result = await f.api(route);
  assert.equal(result.headers.get('content-type'), 'application/pdf');
  assert.deepEqual(Buffer.from(await result.arrayBuffer()), pdf);
  for (const mode of ['header', 'chunked']) {
    f.mock.oversizedPdf = mode;
    await errorIs(await f.api(route), 413);
  }
});

test('creates and updates app data, reads the original JSON and deletes idempotently', async t => {
  const f = await fixture(t);
  await f.signIn();
  const route = '/sync/file?name=shelf.json';
  await errorIs(await f.api(route), 404);
  await errorIs(await f.api('/sync/file?name=..%2Fprivate.json'), 400);
  await errorIs(await f.api(route, { method: 'PUT', body: '{broken' }), 400);
  const content = '{ "books": ["文献"] }\n';
  const created = await f.api(route, { method: 'PUT', body: content });
  assert.equal(created.status, 200);
  const info = await created.json();
  assert.deepEqual(info, { id: 'sync_file_1', modifiedTime });
  assert.deepEqual(f.mock.createMetadata, { name: 'shelf.json', parents: ['appDataFolder'], mimeType: 'application/json' });
  f.mock.paginateSync = true;
  const original = await f.api(route);
  assert.match(original.headers.get('content-type'), /^application\/json/);
  assert.equal(await original.text(), content);
  const updated = await f.api(route, { method: 'PUT', body: '{"books":[]}' });
  assert.equal(updated.status, 200);
  assert.deepEqual(await updated.json(), info);
  assert.equal(f.mock.creates, 1);
  assert.equal(f.mock.updates, 1);
  assert.equal(await (await f.api(route)).text(), '{"books":[]}');
  assert.deepEqual(await (await f.api('/sync/list')).json(), {
    files: [{ ...info, name: 'shelf.json', size: '12' }],
  });
  assert.ok(f.mock.queries.every(p => p.get('spaces') === 'appDataFolder'));
  assert.ok(f.mock.queries.some(p => p.get('q') === "trashed=false and name = 'shelf.json'"));
  assert.deepEqual(await (await f.api(route, { method: 'DELETE' })).json(), { ok: true });
  await errorIs(await f.api(route), 404);
  assert.deepEqual(await (await f.api(route, { method: 'DELETE' })).json(), { ok: true });
});

test('rejects oversized sync uploads and serializes same-name creations', async t => {
  const f = await fixture(t);
  await f.signIn();
  const route = '/sync/file?name=words.json';
  const oversized = Buffer.alloc(20 * mb + 1);
  await errorIs(await f.api(route, { method: 'PUT', body: oversized }), 413);
  async function* chunks() {
    yield oversized;
  }
  await errorIs(await f.api(route, { method: 'PUT', body: chunks(), duplex: 'half' }), 413);
  const responses = await Promise.all(['{}', '[]'].map(body => f.api(route, { method: 'PUT', body })));
  for (const response of responses) {
    assert.equal(response.status, 200);
    assert.equal((await response.json()).id, 'sync_file_1');
  }
  assert.equal(f.mock.creates, 1);
  assert.equal(f.mock.updates, 1);
});

test('proactively refreshes within 60 seconds and shares the result across requests', async t => {
  const f = await fixture(t);
  await f.signIn();
  await f.expireIn(59_000);
  const results = await Promise.all([f.api('/drive/list'), f.api('/sync/list')]);
  for (const response of results) assert.equal(response.status, 200);
  assert.ok(f.mock.refreshValid);
  assert.equal(f.mock.refreshes, 1);
  const saved = JSON.parse(await readFile(f.tokenPath, 'utf8'));
  assert.ok(saved.accessToken === refreshedToken && saved.refreshToken === refreshToken);
  assert.deepEqual(saved.user, user);
});

test('refreshes on the first Drive 401 and retries only once', async t => {
  const f = await fixture(t);
  await f.signIn();
  f.mock.rejectOriginal = true;
  assert.equal((await f.api('/drive/list')).status, 200);
  assert.equal(f.mock.refreshes, 1);

  f.mock.rejectBoth = true;
  await errorIs(await f.api('/drive/list'), 401, 'Google 登录已过期，请重新登录');
  assert.equal(f.mock.refreshes, 2);
});

test('invalid_grant deletes the saved token and requires re-login', async t => {
  const f = await fixture(t);
  await f.signIn();
  await f.expireIn(-1);
  f.mock.invalidGrant = true;
  await errorIs(await f.api('/drive/list'), 401, 'Google 登录已过期，请重新登录');
  assert.equal(f.mock.refreshes, 1);
  assert.equal(f.mock.queries.length, 0);
  await assert.rejects(readFile(f.tokenPath), { code: 'ENOENT' });
  assert.deepEqual(await (await f.api('/status')).json(), { configured: true, builtin: false, signedIn: false, user: null, lastLogin: null });
});

test('encrypts the config secret and the entire token file with secretStore', async t => {
  const key = randomBytes(32);
  const secretStore = {
    encrypt(text) {
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, iv);
      const encrypted = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
      return Buffer.concat([iv, cipher.getAuthTag(), encrypted]);
    },
    decrypt(bytes) {
      const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
      decipher.setAuthTag(bytes.subarray(12, 28));
      return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8');
    },
  };
  const f = await fixture(t, { secretStore });
  await f.signIn();
  const rawConfig = await readFile(f.configPath, 'utf8');
  const config = JSON.parse(rawConfig);
  assert.ok(!hasCredentials(rawConfig));
  assert.equal(config.clientId, clientId);
  assert.ok(secretStore.decrypt(Buffer.from(config.clientSecret, 'base64')) === clientSecret);
  const rawToken = await readFile(f.tokenPath);
  assert.ok(!hasCredentials(rawToken.toString()));
  assert.throws(() => JSON.parse(rawToken.toString()));
  const token = JSON.parse(secretStore.decrypt(rawToken));
  assert.ok(token.accessToken === accessToken && token.refreshToken === refreshToken);
  assert.deepEqual(await (await f.api('/status')).json(), { configured: true, builtin: false, signedIn: true, user, lastLogin: null });
});


test('uses a client bundled with the app until the user saves their own', async t => {
  const bundled = 'bundled-desktop.apps.googleusercontent.com';
  const f = await fixture(t, { defaultClient: { clientId: bundled, clientSecret: 'bundled-secret' } });
  assert.deepEqual(await (await f.api('/status')).json(), { configured: true, builtin: true, signedIn: false, user: null, lastLogin: null });
  // The bundled client is never echoed back to the page.
  assert.deepEqual(await (await f.api('/config')).json(), { clientId: '', hasSecret: false, builtin: true });
  const url = await f.startLogin();
  assert.equal(url.searchParams.get('client_id'), bundled);
  await f.configure();
  assert.deepEqual(await (await f.api('/config')).json(), { clientId, hasSecret: true, builtin: false });
  assert.equal((await (await f.api('/status')).json()).builtin, false);
  await f.configure({ clientId: '', clientSecret: '' });
  assert.equal((await (await f.api('/status')).json()).builtin, true);
});
