import { getLang, t } from './i18n.js';
import { animate, closeDialog, openDialog, reduced } from './motion.js';
import { notesToHtml, pickLanguage, summary } from './release-notes.js';

const releasesUrl = 'https://github.com/Nitrobenzene05/marginalia/releases';
const $ = selector => document.querySelector(selector);
const version = value => String(value ?? '').replace(/^v/iu, '');
const percent = state => Math.round(Math.min(100, Math.max(0, Number(state?.progress?.percent) || 0)));
const downloading = state => ['downloading', 'verifying'].includes(state?.phase);
const permissionReady = state => state?.phase === 'error' && state.error?.code === 'permission' && Boolean(state.release);
const displayPhase = state => permissionReady(state) ? 'ready' : state?.phase;
const dateTime = new Intl.DateTimeFormat(getLang(), { dateStyle: 'medium', timeStyle: 'short' });
const releaseDate = new Intl.DateTimeFormat(getLang(), { dateStyle: 'medium' });
const dateLabel = (value, format) => value && Number.isFinite(new Date(value).getTime()) ? format.format(new Date(value)) : '';
const mb = new Intl.NumberFormat(getLang(), { maximumFractionDigits: 1, minimumFractionDigits: 1 });

function element(tag, { className, text, id } = {}, ...children) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (id) node.id = id;
  if (text) node.textContent = text;
  node.append(...children.filter(Boolean));
  return node;
}

function button(text, run, style = 'ghost') {
  const node = element('button', { className: `btn ${style}`, text });
  node.type = 'button';
  node.onclick = () => run(node);
  return node;
}

function dismissButton(label, run) {
  const node = button('×', run, 'icon');
  node.setAttribute('aria-label', label);
  node.title = label;
  return node;
}

function externalUrl(url) {
  return typeof url === 'string' && /^https?:\/\//iu.test(url) && URL.canParse(url) ? url : releasesUrl;
}

function openExternal(url) {
  Promise.resolve(window.marginaliaApp?.openExternal?.(externalUrl(url))).catch(console.error);
}

function phaseTitle(state) {
  const next = version(state?.release?.version);
  switch (displayPhase(state)) {
    case 'ready': return t('Marginalia {0} 已准备就绪', next);
    case 'available': return t('发现新版本 Marginalia {0}', next);
    case 'downloading': return t('正在下载 Marginalia {0}', next);
    case 'verifying': return t('正在校验安装包完整性…');
    case 'error': return t('更新失败');
    case 'idle': return t('已是最新版本');
    default: return t('正在检查…');
  }
}

function errorMessage(code, operation) {
  switch (code) {
    case 'rate-limit': return t('检查次数暂时达到 GitHub 上限，过几分钟再试，或直接打开下载页。');
    case 'checksum': return t('安装包校验未通过，已自动丢弃以确保安全。请重试或前往 GitHub 手动下载。');
    case 'readonly-volume': return t('当前正在临时镜像中运行。请先把 Marginalia 拖进「应用程序」文件夹，之后就能自动更新。');
    case 'permission': return t('没有权限写入应用程序目录，原有版本已保持不变。可以手动下载安装包覆盖。');
    default:
      if (operation === 'download') return t('下载中途断开，原有版本未受影响。可以重试，或手动下载安装包。');
      if (code === 'network') return t('暂时连不上 GitHub，无法检查更新。请检查网络后重试，或直接打开下载页。');
      return t('更新未完成。可以重试，或手动下载安装包。');
  }
}

function releaseNotes(md) {
  const notes = element('div', { className: 'update-notes' });
  if (md.trim()) {
    notes.innerHTML = notesToHtml(md);
    notes.tabIndex = 0;
    notes.setAttribute('role', 'region');
    notes.setAttribute('aria-label', t('更新说明'));
    const follow = event => {
      const link = event.target.closest('a[href]');
      if (!link) return;
      event.preventDefault();
      if (event.type === 'click' || event.button === 1) openExternal(link.href);
    };
    notes.addEventListener('click', follow);
    notes.addEventListener('auxclick', follow);
  } else notes.textContent = t('包含体验改进与问题修复。');
  return notes;
}

function progressBlock() {
  const bar = element('div', { className: 'bar' }, element('i'));
  bar.setAttribute('role', 'progressbar');
  const label = element('p', { className: 'hint update-progress-label' });
  return element('div', { className: 'update-progress' }, bar, label);
}

function updateProgress(root, state) {
  const bar = root.querySelector('.update-progress .bar');
  if (!bar) return;
  const verifying = state.phase === 'verifying';
  const amount = verifying ? 100 : percent(state);
  const { transferred, total } = state.progress ?? {};
  const format = bytes => `${mb.format(bytes / 1024 ** 2)} MB`;
  const label = verifying ? t('正在校验安装包完整性…') : total > 0 && Number.isFinite(transferred)
    ? t('已下载 {0} / {1}', format(transferred), format(total)) : t('下载中 {0}%', amount);
  bar.firstElementChild.style.transform = `scaleX(${amount / 100})`;
  bar.setAttribute('aria-valuenow', amount);
  bar.setAttribute('aria-label', verifying ? label : t('下载中 {0}%', amount));
  root.querySelector('.update-progress-label').textContent = label;
}

export function mountUpdater({ getResumeState, showDialog = (dialog, from) => openDialog(dialog, { from }) } = {}) {
  if (!window.marginaliaApp?.updater) return;
  const entry = $('#update-entry');
  const chip = $('#btn-update');
  const pop = $('#update-pop');
  const slip = $('#home-update-slip');
  const warning = $('#home-update-warning');
  const dialog = $('#dlg-update');
  const settings = $('#dlg-settings');
  const group = $('#update-group');
  const review = $('#review');
  const notices = [];
  const seen = new Set();
  const rendered = new WeakMap();
  const inFlight = new Set();
  let state;
  let showLaunchNotes = false;
  let hiddenSlip;
  let hiddenWarning;
  let immediateNotice;
  let activeNotice;
  let operation = 'check';
  let installErrorReported = false;
  let receivedPush = false;
  let dialogTrigger;

  const quiet = () => document.body.classList.contains('reading') || !review.hidden;
  const home = () => document.body.classList.contains('at-home') && !$('#empty').hidden && !quiet();
  const offered = () => state?.release && (displayPhase(state) === 'ready'
    || (state.phase === 'available' && (state.manual || !state.autoDownload))
    || (downloading(state) && state.manual));

  function queueNotice(key, text, actions = [], { immediate = false, duration = 8000 } = {}) {
    if (key && seen.has(key)) return;
    if (key) seen.add(key);
    const notice = { text, actions, duration, immediate };
    if (immediate) immediateNotice = notice;
    else notices.push(notice);
    showNotice();
  }

  function noticeHost() {
    if (dialog.open) return $('#update-dialog-toasts');
    if (settings.open) return $('#update-settings-toasts');
    if (!$('dialog[open]')) return $('#toasts');
    return null;
  }

  function removeActiveNotice() {
    clearTimeout(activeNotice.timer);
    activeNotice.slot.remove();
    activeNotice = null;
  }

  function clearImmediateNotice() {
    immediateNotice = null;
    if (activeNotice?.notice.immediate) removeActiveNotice();
  }

  function showNotice() {
    const host = noticeHost();
    if (activeNotice && (!host || immediateNotice || (quiet() && !activeNotice.notice.immediate))) {
      const { notice, slot } = activeNotice;
      removeActiveNotice();
      if (!slot.inert) {
        if (!notice.immediate) notices.unshift(notice);
        else if (!host) immediateNotice ??= notice;
      }
    }
    if (!host) return;
    if (activeNotice) {
      if (activeNotice.slot.parentElement !== host) host.append(activeNotice.slot);
      return;
    }
    const notice = immediateNotice ?? (!quiet() && notices.shift());
    if (!notice) return;
    immediateNotice = null;
    const finish = async () => {
      const current = activeNotice;
      if (!current || current.notice !== notice || current.slot.inert) return;
      clearTimeout(current.timer);
      current.slot.inert = true;
      await animate(current.slot, [{ opacity: 1 }, { opacity: 0 }], { duration: 150 });
      if (activeNotice === current) {
        removeActiveNotice();
        showNotice();
      }
    };
    const toast = element('div', { className: 'toast update-toast' }, element('span', { text: notice.text }),
      ...notice.actions.map(([label, run]) => button(label, node => { void finish(); run(node); }, 'link')));
    const slot = element('div', { className: 'toast-slot update-toast-slot' }, toast);
    host.append(slot);
    activeNotice = { notice, slot, timer: setTimeout(finish, notice.duration) };
    void animate(slot, [{ opacity: 0 }, { opacity: 1 }], { duration: reduced() ? 150 : 200 });
  }

  async function request(name, invoke, kind) {
    if (inFlight.has(name)) return;
    inFlight.add(name);
    if (kind === 'check') clearImmediateNotice();
    if (kind) operation = kind;
    sync();
    try { await invoke(); }
    catch {
      queueNotice(null, errorMessage('unknown', kind), errorActions(kind), { immediate: true });
    } finally {
      inFlight.delete(name);
      sync();
    }
  }

  const check = () => request('check', () => window.marginaliaApp?.updater?.check?.(), 'check');
  const download = () => request('download', () => window.marginaliaApp?.updater?.download?.(), 'download');
  const cancel = () => request('cancel', () => window.marginaliaApp?.updater?.cancel?.());
  const install = () => {
    if (inFlight.has('installNow') || (displayPhase(state) !== 'ready' && !(state?.phase === 'error' && operation === 'install'))) return;
    installErrorReported = false;
    return request('installNow', () => window.marginaliaApp?.updater?.installNow?.(getResumeState?.()), 'install');
  };
  const manualDownload = (url = state?.release?.url) => [t('手动下载安装包 ↗'), () => openExternal(url)];
  function errorActions(kind = operation, url = state?.release?.url) {
    if (permissionReady(state)) return [[t('现在重启更新'), install], manualDownload(url)];
    const retry = kind === 'install' ? install : kind === 'download' ? download : check;
    return [[t('重试'), retry], manualDownload(url)];
  }

  function setPopover(open, { focus = false } = {}) {
    chip.setAttribute('aria-expanded', String(open));
    pop.toggleAttribute('data-open', open);
    pop.inert = !open;
    if (focus) (open ? pop.querySelector('button') : chip).focus({ preventScroll: true });
  }

  function openUpdate(from = document.activeElement, launchNotes = false) {
    if (!dialog.open) dialogTrigger = from;
    showLaunchNotes = launchNotes;
    setPopover(false);
    renderDetails($('#update-dialog-content'), 'dlg-update-title', () => closeDialog(dialog), showLaunchNotes);
    void showDialog(dialog, from);
    $('#dlg-update-title').focus({ preventScroll: true });
  }

  function replace(root, key, build) {
    if (rendered.get(root) === key) return;
    const focus = root.contains(document.activeElement);
    root.replaceChildren(...build());
    rendered.set(root, key);
    if (focus) root.querySelector(root === pop ? 'button' : 'h2, button')?.focus({ preventScroll: true });
  }

  function renderDetails(root, id, close, launchNotes = false) {
    const updated = launchNotes ? state?.justUpdated : null;
    const release = updated ? { version: updated.to, body: updated.body, url: updated.url } : state?.release;
    const phase = updated ? 'updated' : displayPhase(state);
    const needsPermission = !updated && permissionReady(state);
    const current = version(updated ? updated.from : state?.currentVersion);
    const next = version(release?.version);
    const failure = phase === 'error' && errorMessage(state?.error?.code, operation);
    replace(root, JSON.stringify([phase, current, release?.version, release?.body, release?.url, release?.publishedAt, failure, needsPermission]), () => {
      const heading = element('h2', { id, text: updated ? t('已更新到 Marginalia {0}', next) : phaseTitle(state) });
      heading.tabIndex = -1;
      const head = element('div', { className: 'dlg-head' }, heading, dismissButton(t('关闭'), close));
      const sections = [head];
      if (release && phase !== 'idle' && phase !== 'checking' && (!updated || updated.from)) {
        const date = dateLabel(release.publishedAt, releaseDate);
        sections.push(element('div', { className: 'update-meta hint' },
          element('span', { text: updated ? t('从 {0} 升级', current) : t('当前 {0} → 新版 {1}', current, next) }),
          date && element('time', { text: date })));
      }
      if (phase === 'idle') sections.push(element('p', { text: t('你正在使用 Marginalia {0}，目前没有更新的版本。', current) }));
      if (failure) sections.push(element('p', { className: 'update-error', text: failure }));
      if (['available', 'downloading', 'verifying', 'ready', 'updated'].includes(phase) && release) {
        const md = pickLanguage(release.body, getLang());
        if (updated && !md.trim()) {
          sections.push(element('div', { className: 'update-release' },
            button(t('在 GitHub 上查看本次变化 ↗'), () => openExternal(release.url), 'link')));
        } else {
          sections.push(element('div', { className: 'update-release' }, releaseNotes(md),
            button(t('在 GitHub 查看完整说明 ↗'), () => openExternal(release.url), 'link')));
        }
      }
      const actions = element('div', { className: 'update-actions' });
      if (phase === 'ready') {
        sections.push(element('div', { className: 'hint' },
          !needsPermission && element('p', { text: t('不现在重启也没关系，关闭应用时会自动换上新版。') }),
          element('p', { text: t('重启后会自动回到刚才正在读的页面。') })));
        actions.append(button(t('现在重启更新'), install, 'accent-outline update-install'), button(t('稍后再说'), close));
      } else if (phase === 'available') {
        actions.append(button(t('下载更新'), download, 'accent-outline'), button(t('稍后再说'), close),
          button(t('跳过此版本'), () => {
            close();
            return request('skipVersion', () => window.marginaliaApp?.updater?.skipVersion?.(release.version));
          }, 'link'));
      } else if (phase === 'downloading' || phase === 'verifying') {
        sections.push(progressBlock());
        if (phase === 'downloading') actions.append(button(t('取消下载'), cancel));
        actions.append(button(t('后台继续'), close));
      } else if (failure) {
        actions.append(...errorActions().map(([label, run]) => button(label, run, 'link')));
      }
      if (actions.childElementCount) sections.push(actions);
      return sections;
    });
    updateProgress(root, updated ? null : state);
  }

  function renderSlip() {
    const phase = displayPhase(state);
    const { release } = state;
    const next = version(release.version);
    const md = pickLanguage(release.body, getLang());
    replace(slip, JSON.stringify([phase, next, md]), () => {
      const title = element('h2', { id: 'home-update-title', text: phase === 'ready'
        ? t('新印次 · v{0} 已就绪', next) : t('新印次 · v{0} 已发布', next) });
      title.tabIndex = -1;
      const main = element('div', { className: 'update-slip-main' }, title);
      const actions = element('div', { className: 'update-actions' });
      if (downloading(state)) {
        main.append(progressBlock());
        if (phase === 'downloading') actions.append(button(t('取消下载'), cancel));
      } else {
        main.append(element('p', { className: 'hint update-preview', text: summary(md) || t('包含体验改进与问题修复。') }));
        actions.append(button(t('查看更新内容'), openUpdate, 'link'), phase === 'ready'
          ? button(t('现在重启更新'), install, 'accent-outline update-install')
          : button(t('下载更新'), download, 'accent-outline'));
      }
      actions.append(dismissButton(t('本次先收起更新提示'), () => {
        hiddenSlip = next;
        slip.hidden = true;
        chip.focus({ preventScroll: true });
      }));
      return [main, actions];
    });
    if (downloading(state)) {
      slip.querySelector('h2').textContent = phase === 'verifying' ? phaseTitle(state)
        : t('正在下载 Marginalia {0}… {1}%', next, percent(state));
      updateProgress(slip, state);
    }
  }

  function renderWarning() {
    const rollback = state?.rolledBack;
    const code = state?.error?.code;
    const message = rollback ? t('v{0} 启动时遇到问题，已自动退回 v{1}，你的书架和笔记都完好无损。', version(rollback.failedVersion), version(rollback.restoredVersion))
      : !permissionReady(state) && ['permission', 'readonly-volume'].includes(code) ? errorMessage(code, operation) : '';
    warning.hidden = !home() || !message || hiddenWarning === message;
    if (warning.hidden) return;
    replace(warning, message, () => [element('p', { className: 'update-error', text: message }),
      element('div', { className: 'update-actions' },
        button(...manualDownload(), 'link'), dismissButton(t('关闭'), () => {
          hiddenWarning = message;
          warning.hidden = true;
          $('#bookshelf-title').focus({ preventScroll: true });
        }))]);
  }

  function renderSettings() {
    const checking = state?.phase === 'checking' || inFlight.has('check');
    const versionLine = $('#update-version');
    versionLine.textContent = state ? t('当前版本 {0}', version(state.currentVersion)) : '';
    const last = dateLabel(state?.lastCheckAt, dateTime);
    $('#update-last-check').hidden = !last;
    $('#update-last-check').textContent = t('上次检查：{0}', last);
    const status = checking ? t('正在检查…') : state ? phaseTitle(state) : '';
    if ($('#update-status').textContent !== status) $('#update-status').textContent = status;
    const checkButton = $('#btn-check-update');
    checkButton.textContent = checking ? t('正在检查…') : t('检查更新');
    checkButton.disabled = checking || downloading(state);
    const auto = $('#update-auto-download');
    const savingAuto = inFlight.has('setAutoDownload');
    auto.disabled = !state || savingAuto;
    if (!savingAuto) auto.checked = state?.autoDownload ?? true;
    $('#update-skipped').hidden = !state?.skippedVersion;
    $('#update-skipped-version').textContent = t('已跳过 v{0}', version(state?.skippedVersion));
    $('#btn-update-details').hidden = !state?.release || !['available', 'ready', 'downloading', 'verifying'].includes(displayPhase(state));
  }

  function sync() {
    const wasFocused = entry.contains(document.activeElement);
    entry.hidden = !offered();
    if (entry.hidden) {
      setPopover(false);
      if (wasFocused) $('#btn-settings').focus({ preventScroll: true });
    } else {
      const next = version(state.release.version);
      const active = downloading(state);
      const amount = state.phase === 'verifying' ? 100 : percent(state);
      const label = active ? t('下载中 {0}%', amount) : t('更新至 {0}', next);
      chip.setAttribute('aria-label', active ? label : t('有新版本 {0}，点击查看更新详情', next));
      chip.title = label;
      chip.querySelector('.update-arrow').textContent = active ? '↓' : '↑';
      chip.querySelector('.update-chip-text').textContent = active ? `${amount}%` : next;
      chip.classList.toggle('update-downloading', active);
      chip.querySelector('.update-chip-bar').style.transform = `scaleX(${active ? amount / 100 : 0})`;
      if (!pop.inert) renderDetails(pop, 'update-pop-title', () => setPopover(false, { focus: true }));
    }
    slip.hidden = !home() || !offered() || hiddenSlip === version(state?.release?.version);
    if (!slip.hidden) renderSlip();
    renderWarning();
    renderSettings();
    if (dialog.open) renderDetails($('#update-dialog-content'), 'dlg-update-title', () => closeDialog(dialog), showLaunchNotes);
    document.querySelectorAll('.update-install').forEach(node => { node.disabled = inFlight.has('installNow'); });
    showNotice();
  }

  function receive(next) {
    if (!next) return;
    const previous = state;
    if (previous?.phase !== next.phase) clearImmediateNotice();
    if (inFlight.has('installNow') || (previous?.phase === 'ready' && next.phase === 'error')) operation = 'install';
    else if (downloading(next) || (!previous && next.phase === 'error' && next.release && next.error?.code !== 'permission')) operation = 'download';
    else if (next.phase !== 'error') operation = 'check';
    state = next;
    if (next.phase === 'idle' && next.manual && next.lastCheckAt) {
      queueNotice(`latest:${next.lastCheckAt}`, t('已是最新版本'), [], { immediate: true, duration: 3200 });
    }
    const freshInstallError = inFlight.has('installNow') && !installErrorReported;
    if (next.phase === 'error' && (next.manual || permissionReady(next))
      && (freshInstallError || previous?.phase !== 'error' || previous.error?.code !== next.error?.code)) {
      if (inFlight.has('installNow')) installErrorReported = true;
      const message = permissionReady(next) ? t('安装包已就绪。再次重启更新时，请在系统提示中授权。') : errorMessage(next.error?.code, operation);
      queueNotice(null, message, errorActions(), { immediate: next.manual });
    }
    if (next.justUpdated) {
      const updated = next.justUpdated;
      queueNotice(`updated:${updated.to}`, t('已更新到 Marginalia {0}', version(updated.to)),
        [[t('查看本次变化'), trigger => openUpdate(trigger, true)]], { duration: 6000 });
    }
    sync();
  }

  chip.onclick = () => {
    if (!offered()) return;
    if (pop.inert) {
      renderDetails(pop, 'update-pop-title', () => setPopover(false, { focus: true }));
      setPopover(true, { focus: true });
    } else setPopover(false, { focus: true });
  };
  document.addEventListener('pointerdown', event => {
    if (!entry.contains(event.target) && !pop.inert) setPopover(false);
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !pop.inert) {
      event.preventDefault();
      event.stopPropagation();
      setPopover(false, { focus: true });
    }
  }, true);
  entry.addEventListener('focusout', event => {
    if (event.relatedTarget && !entry.contains(event.relatedTarget)) setPopover(false);
  });
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    showLaunchNotes = false;
    if (dialogTrigger !== document.body) {
      const fallback = !entry.hidden ? chip : $('#btn-settings');
      (dialogTrigger?.isConnected && dialogTrigger.getClientRects().length ? dialogTrigger : fallback).focus({ preventScroll: true });
    }
    dialogTrigger = null;
  });
  $('#btn-check-update').onclick = event => {
    openUpdate(event.currentTarget);
    void check();
  };
  $('#btn-clear-update-skip').onclick = () => request('clearSkipped', () => window.marginaliaApp?.updater?.clearSkipped?.());
  $('#btn-update-history').onclick = () => openExternal(releasesUrl);
  $('#btn-update-details').onclick = event => openUpdate(event.currentTarget);
  $('#update-auto-download').onchange = event => {
    const on = event.target.checked;
    void request('setAutoDownload', () => window.marginaliaApp?.updater?.setAutoDownload?.(on));
  };
  const observer = new MutationObserver(sync);
  observer.observe(document.body, { attributes: true, attributeFilter: ['class'] });
  for (const el of [review, $('#empty')]) observer.observe(el, { attributes: true, attributeFilter: ['hidden'] });
  for (const el of document.querySelectorAll('dialog')) observer.observe(el, { attributes: true, attributeFilter: ['open'] });
  group.hidden = false;
  window.marginaliaApp?.updater?.onState?.(next => { receivedPush = true; receive(next); });
  Promise.resolve(window.marginaliaApp?.updater?.getState?.()).then(initial => {
    if (!receivedPush) receive(initial);
  }).catch(console.error);
  sync();
  return { openFromMenu: () => openUpdate() };
}
