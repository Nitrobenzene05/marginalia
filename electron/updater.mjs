import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createMacUpdater } from './updater-mac.mjs';
import { createWindowsUpdater } from './updater-win.mjs';

const REPO = 'https://github.com/Nitrobenzene05/marginalia';
const RELEASES_API = 'https://api.github.com/repos/Nitrobenzene05/marginalia/releases';
const CHECK_INTERVAL = 6 * 60 * 60 * 1000;
const SEMVER = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
const NUMERIC = /^\d+$/;

function parseVersion(value) {
  const match = typeof value === 'string' && SEMVER.exec(value);
  if (!match) return null;
  const prerelease = match[4]?.split('.') ?? [];
  if (prerelease.some(part => NUMERIC.test(part) && part.length > 1 && part[0] === '0')) return null;
  return { numbers: match.slice(1, 4).map(BigInt), prerelease };
}

const order = (a, b) => a < b ? -1 : a > b ? 1 : 0;

export function compareVersions(a, b) {
  const left = parseVersion(a);
  const right = parseVersion(b);
  if (!left || !right) return order(Boolean(left), Boolean(right));
  for (let i = 0; i < 3; i++) {
    const comparison = order(left.numbers[i], right.numbers[i]);
    if (comparison) return comparison;
  }
  const l = left.prerelease;
  const r = right.prerelease;
  if (!l.length || !r.length) return order(Boolean(r.length), Boolean(l.length));
  for (let i = 0; i < Math.min(l.length, r.length); i++) {
    if (l[i] === r[i]) continue;
    const ln = NUMERIC.test(l[i]);
    const rn = NUMERIC.test(r[i]);
    if (ln !== rn) return ln ? -1 : 1;
    return ln ? order(BigInt(l[i]), BigInt(r[i])) : order(l[i], r[i]);
  }
  return order(l.length, r.length);
}

export function isNewer(latest, current, { allowPrerelease = false } = {}) {
  const version = parseVersion(latest);
  return Boolean(version && parseVersion(current) && (allowPrerelease || !version.prerelease.length)
    && compareVersions(latest, current) > 0);
}

export function shouldOffer({ latest, current, skippedVersion = null, manual = false }) {
  return isNewer(latest, current) && (manual || compareVersions(latest, skippedVersion) !== 0);
}

export function pickAsset(assets, { platform, arch, version }) {
  const normalized = String(version).replace(/^v/, '');
  const name = platform === 'darwin' ? `Marginalia-${normalized}-${arch}.zip`
    : platform === 'win32' ? `Marginalia-Setup-${normalized}.exe` : null;
  return name ? assets.find(asset => asset?.name === name) ?? null : null;
}

export function parseSha256Sums(text) {
  const entries = [];
  for (const line of text.split(/\r?\n/)) {
    const match = /^([\da-f]{64})[ \t]+\*?(.+?)\s*$/i.exec(line);
    if (match) entries.push([match[2], match[1].toLowerCase()]);
  }
  return Object.fromEntries(entries);
}

function updateError(code, message) {
  return Object.assign(new Error(message), { code });
}

function toStateError(error, fallback = 'unknown') {
  const code = String(error.code ?? '');
  if (['network', 'rate-limit', 'checksum', 'readonly-volume', 'permission'].includes(code)) {
    return { code, detail: error.message };
  }
  if (code.includes('CHECKSUM')) return { code: 'checksum', detail: error.message };
  if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS') return { code: 'permission', detail: error.message };
  if (error.name === 'TimeoutError' || error instanceof TypeError || /^(?:EAI_|ECONN|ERR_INTERNET)/.test(code)) {
    return { code: 'network', detail: error.message };
  }
  return { code: fallback, detail: error.message };
}

function readJson(file) {
  try { return JSON.parse(readFileSync(file, 'utf8')); }
  catch { return null; }
}

function isDirectory(file) {
  try { return statSync(file).isDirectory(); }
  catch { return false; }
}

function remove(file) {
  try { rmSync(file, { force: true }); }
  catch (error) { console.warn('Could not remove updater file:', error.message); }
}

function releaseCandidate(raw, platform, arch) {
  if (raw?.draft || raw?.prerelease || !parseVersion(raw?.tag_name)) return null;
  const version = raw.tag_name.replace(/^v/, '');
  const assets = Array.isArray(raw.assets) ? raw.assets : [];
  const asset = pickAsset(assets, { platform, arch, version });
  const sums = assets.find(item => item?.name === 'SHA256SUMS.txt');
  const release = {
    version,
    publishedAt: typeof raw.published_at === 'string' ? raw.published_at : '',
    body: typeof raw.body === 'string' ? raw.body : '',
    url: typeof raw.html_url === 'string' && raw.html_url.startsWith(REPO + '/releases/')
      ? raw.html_url : `${REPO}/releases/tag/${encodeURIComponent(raw.tag_name)}`,
  };
  if (Number.isSafeInteger(asset?.size) && asset.size > 0) release.size = asset.size;
  return { release, asset, sums, tag: raw.tag_name };
}

export function detectJustUpdated({ previous, currentVersion, hasPrefs, hasUserData }) {
  const from = typeof previous === 'string' ? previous : previous?.from;
  if (parseVersion(from)) {
    if (from === currentVersion) return null;
    return { from, to: currentVersion, body: previous?.body ?? '', url: previous?.url ?? `${REPO}/releases` };
  }
  if (!hasPrefs && hasUserData) {
    return { from: null, to: currentVersion, body: '', url: `${REPO}/releases` };
  }
  return null;
}

export function createUpdater({ app, platform = process.platform, arch = process.arch,
  appPath = path.resolve(process.execPath, '../../..'), fetch = globalThis.fetch,
  closeServer = async () => {}, reopenServer = async () => {}, onState = () => {}, loadUpdater } = {}) {
  const currentVersion = app.getVersion();
  const supported = app.isPackaged !== false && (platform === 'win32' || (platform === 'darwin' && appPath.endsWith('.app')));
  const userData = app.getPath('userData');
  const updateDir = path.join(userData, 'updates');
  const prefsPath = path.join(updateDir, 'prefs.json');
  const heartbeatPath = path.join(updateDir, 'boot-ok.json');
  const rollbackPath = path.join(updateDir, 'rollback.json');
  const resumePath = path.join(updateDir, 'resume.json');
  const saved = readJson(prefsPath);
  const hasPrefs = existsSync(prefsPath);
  const prefs = saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
  const previous = prefs.justUpdatedFrom;
  const rollback = supported ? readJson(rollbackPath) : null;
  if (rollback) remove(rollbackPath);
  const rolledBack = parseVersion(rollback?.failedVersion) && rollback.restoredVersion === currentVersion
    ? { failedVersion: rollback.failedVersion, restoredVersion: rollback.restoredVersion } : null;
  const justUpdated = !rolledBack && supported
    ? detectJustUpdated({ previous, currentVersion, hasPrefs, hasUserData: !hasPrefs
      && ['Local Storage', 'IndexedDB'].some(name => isDirectory(path.join(userData, name))) })
    : null;

  let state = {
    currentVersion, phase: 'idle', manual: false, autoDownload: prefs.autoDownload !== false,
    skippedVersion: parseVersion(prefs.skippedVersion) ? prefs.skippedVersion : null,
    lastCheckAt: Number.isFinite(prefs.lastCheckAt) ? prefs.lastCheckAt : null,
    release: null, progress: null, error: null, justUpdated, rolledBack,
  };
  let candidate;
  let payload;
  let checkTask;
  let transfer;
  let installTask;
  let installDispatched = false;
  let stopped = false;
  let cancelledVersion;
  let initialTimer;
  let interval;
  let bootMarked = false;
  const shutdown = new AbortController();
  const mac = platform === 'darwin' && supported ? createMacUpdater({ appPath, updateDir, heartbeatPath, fetch }) : null;
  const windows = platform === 'win32' && supported ? createWindowsUpdater({ closeServer, reopenServer, loadUpdater,
    onInstallError: error => publish({ phase: 'error', error: toStateError(error) }),
  }) : null;
  windows?.setAutoDownload(state.autoDownload);

  function publish(changes) {
    state = { ...state, ...changes };
    onState(state);
    return state;
  }

  function writeJson(file, value) {
    mkdirSync(updateDir, { recursive: true, mode: 0o700 });
    const temp = file + '.tmp';
    writeFileSync(temp, JSON.stringify(value) + '\n', { mode: 0o600 });
    renameSync(temp, file);
  }

  function savePrefs(changes, { required = false } = {}) {
    Object.assign(prefs, changes);
    try { writeJson(prefsPath, prefs); }
    catch (error) {
      if (required) throw error;
      console.warn('Could not save update preferences:', error.message);
    }
  }

  async function request(url, headers, signal) {
    try {
      return await fetch(url, { headers: { 'User-Agent': `Marginalia/${currentVersion}`, ...headers }, signal });
    } catch (error) {
      if (signal.aborted) throw signal.reason;
      throw updateError('network', error.message);
    }
  }

  async function fetchLaunchNotes() {
    const tag = `v${currentVersion.replace(/^v/, '')}`;
    try {
      const signal = AbortSignal.any([shutdown.signal, AbortSignal.timeout(20_000)]);
      const response = await request(`${RELEASES_API}/tags/${encodeURIComponent(tag)}`,
        { Accept: 'application/vnd.github+json' }, signal);
      if (!response.ok) return;
      const release = await response.json();
      if (stopped) return;
      const body = typeof release?.body === 'string' ? release.body : justUpdated.body;
      const url = typeof release?.html_url === 'string' && release.html_url.startsWith(REPO + '/releases/')
        ? release.html_url : justUpdated.url;
      publish({ justUpdated: { ...justUpdated, body, url } });
    } catch { /* The update notice already has a fallback link. */ }
  }

  async function check({ manual = false } = {}) {
    if (!supported || stopped || installTask || installDispatched) return state;
    if (transfer || checkTask) {
      if (manual && !state.manual) publish({ manual });
      return checkTask ?? state;
    }
    checkTask = (async () => {
      const hadPayload = Boolean(payload);
      publish({ phase: hadPayload ? 'ready' : 'checking', manual, error: null });
      const lastCheckAt = Date.now();
      try {
        const headers = { Accept: 'application/vnd.github+json' };
        if (prefs.lastEtag && Object.hasOwn(prefs, 'cachedRelease')) headers['If-None-Match'] = prefs.lastEtag;
        const signal = AbortSignal.any([shutdown.signal, AbortSignal.timeout(20_000)]);
        const response = await request(`${RELEASES_API}/latest`, headers, signal);
        let raw = prefs.cachedRelease;
        if (response.status === 404) raw = null;
        else if (response.status === 429 || (response.status === 403 &&
          (response.headers.get('x-ratelimit-remaining') === '0' || response.headers.has('retry-after')))) {
          throw updateError('rate-limit', `GitHub returned ${response.status}`);
        } else if (response.status !== 304) {
          if (!response.ok) throw updateError('network', `GitHub returned ${response.status}`);
          raw = await response.json();
        }
        if (stopped) return state;
        savePrefs({ lastCheckAt, cachedRelease: raw, lastEtag: response.status === 304 ? prefs.lastEtag : response.headers.get('etag') });
        const next = releaseCandidate(raw, platform, arch);
        if (!shouldOffer({ latest: next?.release.version, current: currentVersion,
          skippedVersion: state.skippedVersion, manual: state.manual })) {
          candidate = null;
          payload = null;
          windows?.setReady(false);
          return publish({ phase: 'idle', release: null, progress: null, lastCheckAt });
        }
        if (candidate?.release.version !== next.release.version) {
          payload = null;
          windows?.setReady(false);
        }
        candidate = next;
        return publish({ phase: payload ? 'ready' : 'available', release: next.release, progress: null, lastCheckAt });
      } catch (error) {
        if (stopped) return state;
        savePrefs({ lastCheckAt });
        return publish({ phase: payload ? 'ready' : 'error', error: toStateError(error, 'network'), lastCheckAt });
      }
    })();
    try { await checkTask; }
    finally { checkTask = null; }
    if (state.phase === 'available' && state.autoDownload && cancelledVersion !== state.release.version) {
      void download({ manual: state.manual });
    }
    return state;
  }

  function download({ manual = true } = {}) {
    if (!candidate || stopped || installTask || installDispatched || checkTask) return state;
    if (transfer) {
      if (manual && !state.manual) publish({ manual });
      return transfer.task;
    }
    if (payload) return publish({ phase: 'ready', manual, error: null });
    const selected = candidate;
    const { release, asset, sums, tag } = selected;
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, shutdown.signal, AbortSignal.timeout(30 * 60_000)]);
    cancelledVersion = null;
    const pending = { controller, task: null };
    transfer = pending;
    const onProgress = ({ transferred, total, percent }) => {
      if (candidate === selected && !signal.aborted) {
        publish({ progress: { transferred, total, percent: Math.min(100, Math.max(0, percent)) } });
      }
    };
    pending.task = (async () => {
      try {
        // Enter downloading before any asynchronous preflight so cancellation can reach it.
        publish({ phase: 'downloading', manual, progress: { transferred: 0, total: release.size ?? 0, percent: 0 }, error: null });
        if (mac) {
          const location = await mac.inspect();
          if (!location.ok) throw updateError(location.code, 'Move Marginalia to an Applications folder before updating');
        }
        if (!asset) throw updateError('unknown', `The release has no installer for ${platform}/${arch}`);
        signal.throwIfAborted();
        mkdirSync(updateDir, { recursive: true, mode: 0o700 });
        if (mac) {
          const base = `${REPO}/releases/download/${encodeURIComponent(tag)}/`;
          if (asset.browser_download_url !== base + asset.name || sums?.browser_download_url !== base + 'SHA256SUMS.txt') {
            throw updateError('checksum', 'The release is missing a trusted ZIP or SHA256SUMS.txt URL');
          }
          const sumsResponse = await request(sums.browser_download_url, {}, AbortSignal.any([signal, AbortSignal.timeout(20_000)]));
          if (!sumsResponse.ok) throw updateError('network', `SHA256SUMS.txt returned ${sumsResponse.status}`);
          const checksum = parseSha256Sums(await sumsResponse.text())[asset.name];
          if (!checksum) throw updateError('checksum', `SHA256SUMS.txt has no entry for ${asset.name}`);
          payload = await mac.download({ asset, version: release.version, checksum, signal, onProgress,
            onVerify: () => { if (candidate === selected && !signal.aborted) publish({ phase: 'verifying' }); } });
        } else {
          await windows.download({ asset, version: release.version, signal, onProgress });
          payload = true;
        }
        signal.throwIfAborted();
        return publish({ phase: 'ready', progress: null });
      } catch (error) {
        payload = null;
        windows?.setReady(false);
        if (candidate !== selected || stopped) return state;
        if (controller.signal.aborted) return publish({ phase: 'available', progress: null, error: null });
        return publish({ phase: 'error', progress: null, error: toStateError(error) });
      } finally {
        transfer = null;
      }
    })();
    return pending.task;
  }

  async function cancel() {
    if (transfer) {
      const active = transfer;
      cancelledVersion = candidate?.release.version;
      active.controller.abort();
      await active.task;
    }
    return state;
  }

  function skipVersion(version) {
    if (!parseVersion(version) || installTask || installDispatched) return state;
    savePrefs({ skippedVersion: version });
    if (candidate && compareVersions(version, candidate.release.version) === 0) {
      candidate = null;
      payload = null;
      windows?.setReady(false);
      void cancel();
      return publish({ skippedVersion: version, phase: 'idle', release: null, progress: null, error: null });
    }
    return publish({ skippedVersion: version });
  }

  function clearSkipped() {
    savePrefs({ skippedVersion: null });
    return publish({ skippedVersion: null });
  }

  function setAutoDownload(on) {
    const autoDownload = Boolean(on);
    savePrefs({ autoDownload });
    windows?.setAutoDownload(autoDownload);
    publish({ autoDownload });
    if (autoDownload && state.phase === 'available') void download({ manual: false });
    return state;
  }

  function saveResume(resumeState, version) {
    remove(resumePath);
    if (resumeState === undefined) return;
    let json;
    try { json = JSON.stringify(resumeState); }
    catch { return; }
    if (json && Buffer.byteLength(json, 'utf8') <= 8192) {
      writeJson(resumePath, { version, value: JSON.parse(json) });
    }
  }

  function consumeResume() {
    const resume = readJson(resumePath);
    if (!resume || resume.version !== currentVersion) return null;
    try { rmSync(resumePath); }
    catch { return null; }
    return resume.value;
  }

  function install({ relaunch, resumeState }) {
    if (!payload || !candidate || installDispatched || stopped) return state;
    if (installTask) return installTask;
    const { version, body, url } = candidate.release;
    installTask = (async () => {
      const previousNote = prefs.justUpdatedFrom;
      try {
        const location = mac ? await mac.inspect() : null;
        if (location && !location.ok) throw updateError(location.code, 'The application is running from a read-only location');
        if (location?.admin && !relaunch) return state;
        saveResume(resumeState, version);
        savePrefs({ justUpdatedFrom: { from: currentVersion, to: version, body, url, relaunch } }, { required: true });
        if (mac) {
          await mac.launch({ version, payload, relaunch, admin: location.admin });
        } else if (relaunch) {
          await windows.installNow();
        } else {
          await closeServer();
        }
        installDispatched = true;
        if (mac && relaunch) app.quit();
        return state;
      } catch (error) {
        savePrefs({ justUpdatedFrom: previousNote });
        remove(resumePath);
        const failure = toStateError(error);
        if (failure.code === 'checksum') payload = null;
        return publish({ phase: 'error', manual: relaunch, error: failure });
      }
    })();
    const pending = installTask;
    void pending.finally(() => { installTask = null; });
    return pending;
  }

  function markBootReady() {
    if (!supported || bootMarked) return;
    bootMarked = true;
    try {
      writeJson(heartbeatPath, { version: currentVersion });
      if (mac && !rolledBack && currentVersion === previous?.to && !previous.relaunch) {
        void mac.clearBackup().catch(error => console.warn('Could not remove the previous application bundle:', error.message));
      }
      if (readJson(resumePath)?.version !== currentVersion) remove(resumePath);
      savePrefs({ justUpdatedFrom: currentVersion });
    } catch (error) { console.warn('Could not write updater startup heartbeat:', error.message); }
    if (justUpdated && !String(justUpdated.body).trim()) void fetchLaunchNotes();
    initialTimer = setTimeout(() => {
      void check();
      interval = setInterval(() => { void check(); }, CHECK_INTERVAL);
      interval.unref();
    }, 12_000);
    initialTimer.unref();
  }

  function stop() {
    stopped = true;
    shutdown.abort();
    clearTimeout(initialTimer);
    clearInterval(interval);
    if (!installDispatched) windows?.setReady(false);
  }

  return {
    getState: () => state, check, download, cancel, skipVersion, clearSkipped, setAutoDownload, consumeResume,
    installNow: resumeState => install({ relaunch: true, resumeState }),
    installOnQuit: () => install({ relaunch: false }),
    needsQuitInstall: () => Boolean(payload && !installDispatched),
    markBootReady, stop,
  };
}
