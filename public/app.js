// Marginalia · app shell: import, reader, selection lookup, margin notes, vocabulary, review.
import { t, getLang, langMeta, LANGS, saveLang, discLabel, translateDom } from './core/i18n.js';
import { openPdf, extractPages, renderPage, pdfTitle } from './core/pdf.js';
import { startLetterFlight, flushTrails, clearStage } from './core/letterflight.js';
import { skeleton, buildPrompt, parseOps, assistKey, assistedReflow, paperFront, rawReflow, trustedFront, withReflowAssist, parseWithReflowGeometry, reflowRecords, ASSIST_MAX_TOKENS } from './core/reflow-assist.js';
import { cropFigure } from './core/figures.js';
import { classify, fromArxiv } from './core/classify.js';
import { spineMetrics, spineTitle, spineFoot, spineYear, groupShelves, packRows, nearestInRow } from './core/bookshelf.js';
import * as rawStore from './core/store.js';
import * as srs from './core/srs.js';
import * as llm from './core/llm.js';
import * as google from './core/google.js';
import * as folderSync from './core/folder.js';
import * as scholar from './core/scholar.js';
import { resolvePdf } from './core/pdf-resolve.js';
import { syncNow } from './core/sync.js';
import { wordBoundsAt } from './core/word-boundary.js';
import { mountHomeArt } from './core/homeart.js';
import { reduced, animate as motion, openDialog, closeDialog, swapPanels, staggerIn, slideIndicator, splitChars, ripple } from './core/motion.js';

import { splitTex, renderTex, applyMathPatches, mathToPlain } from './core/math.js';
import { plainTex } from './core/texplain.js';
import { ANALYSIS_VERSION, blockIndex, locateQuote } from './core/analysis.js';
import { applyTheme, currentTheme } from './core/theme.js';
import { isMacApp, isMacUA, shortcutLabel, PINCH_STEP } from './core/platform.js';
import { setFlowMode } from './core/flow-modes.js';
import { openLangDial, showLangVeil } from './core/lang-dial.js';
import { mountCosmos } from './core/cosmos.js';
import { mountUpdater } from './core/updater-ui.js';

// Every write through `store` schedules a cloud sync; sync itself uses rawStore so it does not re-trigger.
const store = { ...rawStore };
for (const k of ['savePaper', 'deletePaper', 'saveWord', 'updateWord', 'deleteWord', 'importVocab', 'touchPaper', 'setPaperFolders', 'promoteTrialPaper']) {
  store[k] = async (...args) => { const r = await rawStore[k](...args); if (!r?.trial && ((k !== 'touchPaper' && k !== 'savePaper') || r)) scheduleSync(); return r; };
}

// ---------- tiny DOM helpers ----------
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid instanceof Node ? kid : String(kid));
  return el;
}
const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const shortTitle = title => {
  const text = plainTex(title) || t('未命名论文');
  return text.length > 42 ? text.slice(0, 40) + '…' : text;
};

function selectTheme(id) {
  applyTheme(id);
  const chosen = currentTheme();
  $('#form-settings').elements.theme.value = chosen;
  $$('#theme-pop [data-theme-value]').forEach(button => {
    button.setAttribute('aria-pressed', String(button.dataset.themeValue === chosen));
  });
}

function toggleTheme(open, { focus = false } = {}) {
  const button = $('#btn-theme'), pop = $('#theme-pop');
  button.setAttribute('aria-expanded', String(open));
  showSurface(pop, open, { transform: 'translateY(-4px)' });
  if (focus) (open ? $('[aria-pressed="true"]', pop) || $('button', pop) : button).focus();
}

function bindTheme() {
  selectTheme(currentTheme());
  const button = $('#btn-theme'), pop = $('#theme-pop');
  button.onclick = () => toggleTheme(button.getAttribute('aria-expanded') !== 'true', { focus: true });
  for (const sample of $$('[data-theme-value]', pop)) {
    sample.onclick = () => {
      selectTheme(sample.dataset.themeValue);
      toggleTheme(false, { focus: true });
    };
  }
  document.addEventListener('pointerdown', event => {
    if (!button.contains(event.target) && !pop.contains(event.target)) toggleTheme(false);
  });
}

// ---------- state ----------
const state = {
  paper: null,      // full record (incl. pdf bytes)
  doc: null,        // pdf.js document for the current paper
  view: 'flow',
  vocab: new Map(), // word -> entry
  cardCtl: null, noteCtl: null, importCtl: null,
  translations: new Map(),
  current: null,    // { word, ctx, data } shown in the word card
  vocabFilter: 'all', vocabQuery: '',
  shelf: [],        // paper summaries, refreshed by refreshShelfCount
  account: { status: null, waiting: false, syncing: false, lastSync: null, syncError: null, expired: false },
  folder: { folder: null, available: false, suggest: null, busy: false, typing: false },
};

const revealEase = 'cubic-bezier(.22,1,.36,1)';
const sceneEase = 'cubic-bezier(.785,.135,.15,.86)';
const outEase = 'cubic-bezier(.3,0,.8,.15)';
const reduceMotionKey = 'marginalia.reduceMotion';
const number = value => h('span', { class: 'number' }, value);

function applyMotionSetting() {
  document.documentElement.toggleAttribute('data-reduce-motion', localStorage.getItem(reduceMotionKey) === '1');
  rv.cosmos?.setReduced(reduced());
}

function syncSceneVisibility() {
  document.body.classList.toggle('scene-paused', document.hidden);
  if (typeof homeArt !== 'undefined') syncHomeArt();
  rv.cosmos?.setPaused(document.hidden);
}

const elVisibility = new WeakMap();
function showSurface(el, visible, { enter = 170, exit = 120, transform = 'scale(.94) translateY(4px)', enterEase = revealEase } = {}) {
  if (elVisibility.get(el)?.visible === visible || (!visible && el.hidden)) return;
  const state = { visible };
  elVisibility.set(el, state);
  el.inert = !visible;
  if (visible) el.hidden = false;
  const frames = [{ opacity: 0, transform }, { opacity: 1, transform: 'none' }];
  motion(el, visible ? frames : frames.reverse(), { duration: visible ? enter : exit, easing: visible ? enterEase : outEase }).then(() => {
    if (!visible && elVisibility.get(el) === state) el.hidden = true;
  });
}

let finishIntro;
function revealTitle(title, startup = false) {
  const chars = splitChars(title);
  const targets = reduced() || chars.length > 24 ? (title ? [title] : []) : chars;
  return Promise.all(targets.map((char, i) => motion(char,
    [{ opacity: 0, transform: 'translateY(100%)' }, { opacity: 1, transform: 'none' }],
    { duration: 360, delay: reduced() ? 0 : (startup ? 110 : 0) + i * 25, easing: revealEase })));
}

function startIntro() {
  if (reduced()) return;
  const brand = $('.brand-mark'), title = $('#empty h1');
  const chart = $('.star-chart-large');
  const trace = svg('path', { class: 'star-intro', pathLength: 1, d: 'M280 15a265 265 0 1 1 0 530a265 265 0 1 1 0-530M55 347Q201 45 495 237' });
  chart.append(trace);
  const events = ['pointerdown', 'keydown', 'wheel', 'input'];
  const stop = () => {
    for (const type of events) window.removeEventListener(type, stop, true);
    for (const root of [brand, title, $('#bookshelf')]) {
      for (const anim of root.getAnimations({ subtree: true })) {
        if (anim.effect.getComputedTiming().endTime !== Infinity) anim.finish();
      }
    }
    trace.remove();
    clearTimeout(timer);
    finishIntro = null;
  };
  finishIntro = stop;
  for (const type of events) window.addEventListener(type, stop, { capture: true, passive: true });
  const timer = setTimeout(stop, 1000);
  revealTitle(brand, true);
  revealTitle(title, true);
}

function homeStats() {
  const due = [...state.vocab.values()].filter(w => srs.isDue(w.srs || srs.newCard(0))).length;
  $('#btn-home-import').hidden = state.shelf.length === 0;
  $('#home-stats').replaceChildren(number(`[${state.shelf.length}]`), t(' 册 · '),
    number(`[${state.vocab.size}]`), t(' 词收藏 · '), number(`[${due}]`), t(' 词待复习'));
}

function updateNav() {
  const id = !$('#review').inert && !$('#review').hidden ? '#btn-review' : !$('#search').hidden ? '#btn-search' : '#btn-shelf';
  const active = $(id);
  const nav = $('.top-nav');
  $$('button', nav).forEach(b => {
    if (b === active) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  slideIndicator(nav, active);
  const importing = $('#btn-import');
  const secondary = id === '#btn-search' || !$('#trial-banner').hidden;
  importing.hidden = !$('#empty').hidden;
  importing.classList.toggle('primary', !secondary);
  importing.classList.toggle('ghost', secondary);
}

function updateIndicators() {
  updateNav();
  for (const group of $$('.seg, .tabs')) slideIndicator(group, $('[aria-selected="true"]', group));
  slideIndicator($('#toc-list'), $('#toc-list a.active'));
}

let pageIntent = 0;
function currentPage() {
  return $('#reader > :is(#empty, #search, #flow, #pdfview):not([hidden])');
}

function showPage(to, { animated = true } = {}) {
  const from = currentPage();
  const changed = from !== to;
  if (!animated && changed) {
    swapPanels(from, from, { kind: 'page' });
    if (from) from.hidden = true;
    to.hidden = false;
  }
  const done = animated ? swapPanels(from, to, { kind: 'page' }) : Promise.resolve();
  const reading = to.id === 'flow' || to.id === 'pdfview';
  document.body.classList.toggle('reading', reading);
  document.body.classList.toggle('at-home', !reading);
  document.body.classList.toggle('at-search', to.id === 'search');
  if (to.id !== 'empty') { toggleAccount(false); closeBookplate(); }
  if (to.id !== 'empty') syncHomeArt(); else done.then(syncHomeArt);
  updateNav();
  if (animated && changed && !reading) revealTitle($('h1', to));
  if (animated && changed) {
    const skip = () => {
      for (const el of [from, to]) {
        if (!el) continue;
        for (const anim of el.getAnimations()) anim.finish();
        for (const char of $$('.split-char', el)) for (const anim of char.getAnimations()) anim.finish();
      }
    };
    const inputs = ['pointerdown', 'keydown', 'wheel', 'input'];
    for (const type of inputs) window.addEventListener(type, skip, { once: true, capture: true, passive: true });
    done.then(() => {
      for (const type of inputs) window.removeEventListener(type, skip, true);
    });
  }
  return done;
}

function toggleAccount(open) {
  const button = $('#btn-account');
  button.setAttribute('aria-expanded', String(open));
  showSurface($('#account-pop'), open);
}

// ---------- toasts ----------
function rearrangeToasts(stack, update) {
  const slots = [...stack.children];
  const tops = slots.map(slot => slot.getBoundingClientRect().top);
  for (const slot of slots) for (const animation of slot.getAnimations()) animation.cancel();
  update();
  slots.forEach((slot, i) => {
    if (!slot.isConnected) return;
    const dy = tops[i] - slot.getBoundingClientRect().top;
    if (dy) motion(slot, [{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 180, easing: revealEase });
  });
}

function toast(msg, action, duration = action ? 8000 : 3200) {
  const body = h('div', { class: 'toast', role: 'status' }, msg);
  const el = h('div', { class: 'toast-slot' }, body);
  if (action) body.append(h('button', { class: 'btn link', onclick: () => { action.run(); close(); } }, action.label));
  const importDialog = $('#dlg-import');
  const stack = importDialog.open ? $('#import-toasts') : $('#toasts');
  rearrangeToasts(stack, () => stack.append(el));
  const visual = el.firstElementChild;
  motion(visual, [{ opacity: 0, transform: 'translateY(12px) scale(.96)' }, { opacity: 1, transform: 'none' }],
    { duration: 220, easing: revealEase });
  let closing = false;
  const close = async () => {
    if (closing) return;
    closing = true;
    el.inert = true;
    await motion(visual, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.96)' }],
      { duration: 150, easing: outEase });
    if (el.parentElement) rearrangeToasts(stack, () => el.remove());
  };
  setTimeout(close, duration);
}

// ---------- boot ----------
// Persistent LLM answer cache (translations shared across papers, word lookups per paper), kept in its own
// IndexedDB so it never syncs and never touches the library schema. Entries older than 60 days are ignored.
function llmCacheStore() {
  let dbp = null;
  const open = () => dbp ??= new Promise((resolve, reject) => {
    const r = indexedDB.open('marginalia-llm-cache', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  const req = (mode, fn) => open().then(db => new Promise((resolve, reject) => {
    const tx = db.transaction('kv', mode);
    const q = fn(tx.objectStore('kv'));
    tx.oncomplete = () => resolve(q?.result);
    tx.onerror = () => reject(tx.error);
  }));
  const TTL = 60 * 24 * 3600 * 1000;
  return {
    async get(key) {
      try { const v = await req('readonly', s => s.get(key)); return v && Date.now() - v.at < TTL ? v.value : undefined; } catch { return undefined; }
    },
    async set(key, value) { try { await req('readwrite', s => s.put({ value, at: Date.now() }, key)); } catch {} },
  };
}

// ── Interface language ──
// Switching saves the choice and reloads behind the dial's dark veil; the new page shows the same veil,
// reopens the paper that was open, then lets the veil go.
const LANG_SWITCH_KEY = 'marginalia.langSwitch';
let langVeil = null;

function initLanguage() {
  translateDom(document.body);
  document.title = t('Marginalia · 页边');
  window.marginaliaApp?.setLang?.(getLang());
  // The top bar is tight at the minimum window width; longer languages get the short import label.
  if (getLang() !== 'zh-CN') $('#btn-import').textContent = t('导入');
  const meta = langMeta(), button = $('#btn-lang');
  button.firstElementChild.textContent = meta.short;
  button.title = LANGS.map(l => l.label).join(' / ');
  button.setAttribute('aria-label', `${meta.name}（${LANGS.map(l => l.label).join(' / ')}）`);
  button.addEventListener('click', chooseLanguage);
  let pending = null;
  try { pending = JSON.parse(sessionStorage.getItem(LANG_SWITCH_KEY) || 'null'); } catch { /* ignore */ }
  if (pending) langVeil = showLangVeil({ langs: LANGS, code: getLang(), reduceMotion: reduced() });
  delete document.documentElement.dataset.langSwitch;
  return pending;
}

async function chooseLanguage() {
  const button = $('#btn-lang');
  const code = await openLangDial({ langs: LANGS, current: getLang(), trigger: button, reduceMotion: reduced() });
  if (!code || code === getLang()) return;
  saveLang(code);
  try { sessionStorage.setItem(LANG_SWITCH_KEY, JSON.stringify({ code, paperId: state.paper?.id || null })); } catch { /* ignore */ }
  location.reload();
}

async function finishLanguageSwitch(pending) {
  try { sessionStorage.removeItem(LANG_SWITCH_KEY); } catch { /* ignore */ }
  try {
    const paper = pending.paperId && await store.getPaper(pending.paperId);
    if (paper) await openPaper(paper, { animated: false });
  } catch { /* stay on the shelf */ }
  await langVeil?.dismiss();
  langVeil = null;
}

let updateUI;
let lastUpdatePosition;

function updateScroller() {
  if (state.view !== 'pdf') return readingScroll();
  const scroller = $('#pdfview');
  return { scroller, span: scroller.scrollHeight - scroller.clientHeight };
}

function getUpdatePosition() {
  if (!state.paper) return lastUpdatePosition ?? null;
  const { scroller, span } = updateScroller();
  const book = state.view === 'flow' && flowController?.mode === 'book' ? flowController.pageInfo() : null;
  const ratio = book ? (book.page - 1) / Math.max(1, book.pages - 1) : scroller.scrollTop / Math.max(1, span);
  return { paperId: state.paper.id, view: state.view, scrollRatio: Math.min(1, Math.max(0, ratio)) };
}

function rememberUpdatePosition() {
  if (window.marginaliaApp?.updater && state.paper) lastUpdatePosition = getUpdatePosition();
}

async function resumeAfterUpdate() {
  try {
    const intent = pageIntent;
    const resume = await window.marginaliaApp?.updater?.consumeResume?.();
    if (!resume?.paperId) return;
    const paper = await store.getPaper(resume.paperId);
    if (!paper?.sections || paper.stub || intent !== pageIntent) return;
    await openPaper(paper, { animated: false });
    if (state.paper?.id !== resume.paperId) return;
    if (resume.view === 'pdf') await setView('pdf', { page: true, animated: false });
    if (state.paper?.id !== resume.paperId || !Number.isFinite(resume.scrollRatio)) return;
    const ratio = Math.min(1, Math.max(0, resume.scrollRatio));
    if (state.view === 'flow' && flowController?.mode === 'book') {
      flowController.goTo(1 + Math.round(ratio * (flowController.pageInfo().pages - 1)));
    } else {
      const { scroller, span } = updateScroller();
      scroller.scrollTo({ top: ratio * Math.max(0, span), behavior: 'instant' });
    }
  } catch (error) { console.error(error); }
}

async function boot() {
  const pendingLang = initLanguage();
  llm.setCacheStore(llmCacheStore());
  applyMotionSetting();
  syncSceneVisibility();
  bindChrome();
  bindBookshelf();
  updateIndicators();
  startIntro();
  homeArt = mountHomeArt($('#empty'), { titles: [] });
  await initAccount();
  await initFolderSync();
  await restorePendingProgress();
  await refreshVocab();
  refreshApiState();
  // The last opened paper is on the desk.
  renderPanesEmpty();
  await renderHome();
  if (state.account.status?.signedIn) {
    // Signed in from another tab or the system browser before this page loaded.
    await offerGuestMerge(state.account.status.user);
    await reloadLibrary();
    runSync({ quiet: true });
  } else if (state.folder.folder) runSync({ quiet: true });
  if (pendingLang) await finishLanguageSwitch(pendingLang);
  if (window.marginaliaApp?.updater) {
    await resumeAfterUpdate();
    updateUI = mountUpdater({ getResumeState: getUpdatePosition, showDialog });
  }
  setInterval(() => { if (!document.hidden) runSync({ quiet: true }); }, 5 * 60 * 1000);
  // Another computer may have written to the shared folder while this window was in the background.
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && syncBackend() === 'folder') scheduleSync(800);
  });
  // The native queue can deliver several PDFs at once. Import after the library is ready, one file at a time.
  if (window.marginaliaApp?.onOpenPdf) {
    let pendingPdf = Promise.resolve();
    window.marginaliaApp?.onOpenPdf?.(({ name, bytes }) => {
      pendingPdf = pendingPdf.then(() => importFile(new File([bytes], name, { type: 'application/pdf' }))).catch(console.error);
    });
    window.marginaliaApp?.readyForFiles?.();
  }
}

let homeArt = null;
function syncHomeArt() {
  homeArt?.setActive(!rv.open && !bookScene && !finishBookReturn && currentPage()?.id === 'empty' && !document.hidden);
}
function refreshApiState() { $('#api-state').hidden = llm.hasKey(); }
// Switch the account in use: its library database, and its API settings and interests.
function useAccountDb(name) {
  if (name !== rawStore.currentDatabase()) {
    ++pageIntent;
    cancelBookScene();
    shelf.currentId = null;
    shelf.returnScroll = 0;
  }
  rawStore.useDatabase(name);
  llm.setScope(name);
  refreshApiState();
}
async function refreshShelfCount({ repaint = true } = {}) {
  const db = rawStore.currentDatabase();
  const list = await store.listPapers();
  if (db !== rawStore.currentDatabase()) return state.shelf;
  state.shelf = list;
  homeArt?.update(list.map(p => p.title).filter(Boolean));
  homeStats();
  if (repaint && shelf.rendered && !bookScene && !$('#empty').hidden && !shelf.editingMembership) {
    paintDesk();
    paintShelf({ transition: true });
  }
  return list;
}
async function refreshVocab() {
  const words = await store.listWords();
  state.vocab = new Map(words.map(w => [w.word, w]));
  const due = words.filter(w => srs.isDue(w.srs || srs.newCard(0))).length;
  $('#due-count').textContent = due ? `[${due}]` : '';
  homeStats();
  updateNav();
  $('#vocab-count').textContent = words.length || '';
  markSavedWords();
  renderToc();
  if (!$('#pane-vocab').hidden) renderVocab();
}

// ---------- chrome bindings ----------
function bindChrome() {
  bindTheme();
  bindReaderSurfaces();
  $('#btn-import').onclick = openImport;
  $('#btn-settings').onclick = openSettings;
  const macApp = isMacApp();
  $('#btn-import').title = shortcutLabel('O', { mac: macApp });
  if (macApp && isMacUA()) $('#btn-settings').title = shortcutLabel(',');
  $('#btn-home-import').onclick = openImport;
  $('#btn-shelf').onclick = openShelf;
  $('#btn-search').onclick = () => { if ($('#search').hidden) openSearch(); };
  $('#btn-account').onclick = () => toggleAccount($('#btn-account').getAttribute('aria-expanded') !== 'true');
  document.addEventListener('pointerdown', e => {
    if (!e.target.closest('.top-account')) toggleAccount(false);
    const reflowMenu = $('.reflow-menu[open]');
    if (reflowMenu && !reflowMenu.contains(e.target)) reflowMenu.open = false;
  });
  $('.top-account').addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    toggleAccount(false);
    $('#btn-account').focus();
  });
  document.addEventListener('click', e => {
    const button = e.target.closest('button.primary');
    if (button) ripple(button, e);
  }, true);
  document.addEventListener('visibilitychange', syncSceneVisibility);
  matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', () => rv.cosmos?.setReduced(reduced()));
  const resize = new ResizeObserver(updateIndicators);
  resize.observe($('.topbar'));
  document.fonts.ready.then(updateIndicators);
  $('#btn-review').onclick = openReview;
  $('#btn-review-close').onclick = closeReview;
  $('#btn-home').onclick = goHome;
  $('#btn-sync').onclick = onSyncBadge;
  bindGoogleSetup();
  $('#btn-reveal-oa').onclick = () => {
    const f = $('#form-settings'), show = f.oaKey.type === 'password';
    f.oaKey.type = show ? 'text' : 'password';
    $('#btn-reveal-oa').textContent = show ? t('隐藏') : t('显示');
  };
  $('#btn-clear-oa').onclick = async () => {
    try { await scholar.saveKey(''); $('#btn-clear-oa').hidden = true; $('#form-settings').oaKey.placeholder = t('选填，免费额度用完时用于恢复完整检索'); toast(t('已清除 OpenAlex API Key，改用每日免费额度。')); }
    catch { toast(t('清除失败，请重试。')); }
  };
  if (window.marginaliaApp?.isApp) {
    $('#web-entry').hidden = false;
    $('#btn-open-web').onclick = () => window.marginaliaApp.openWebVersion();
  }
  window.marginaliaApp?.onMenuAction?.(action => {
    if (action === 'open-import') openImport();
    else if (action === 'open-settings') openSettings();
    else if (action === 'check-updates') updateUI?.openFromMenu();
    else if (state.paper) {
      if (action === 'zoom-in') stepReadingZoom(state.view, 1);
      else if (action === 'zoom-out') stepReadingZoom(state.view, -1);
      else if (action === 'zoom-reset') setReadingZoom(state.view, 1);
    }
  });
  window.marginaliaApp?.onFullscreenChange?.(on => document.documentElement.classList.toggle('is-fullscreen', on));
  $$('.import-tabs button').forEach(b => b.onclick = () => switchImportTab(b.dataset.itab));
  $('.import-tabs').addEventListener('keydown', e => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const tabs = $$('.import-tabs button');
    const i = tabs.indexOf(document.activeElement);
    const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
    switchImportTab(next.dataset.itab); next.focus();
  });
  $$('dialog [data-close]').forEach(b => b.onclick = () => closeDialog(b.closest('dialog')));
  for (const dlg of $$('.drawer')) {
    dlg.addEventListener('click', e => { if (e.target === dlg) closeDialog(dlg); });
  }
  const tocDrawer = $('#dlg-toc');
  $('#btn-toc').onclick = () => {
    $('#toc-drawer-content').append($('#toc-meta'), $('#toc-list'));
    showDialog(tocDrawer, $('#btn-toc'));
    slideIndicator($('#toc-list'), $('#toc-list a.active'));
  };
  tocDrawer.addEventListener('close', () => {
    if (!tocDrawer.open) $('#toc').append($('#toc-meta'), $('#toc-list'));
  });
  matchMedia('(max-width: 900px)').addEventListener('change', e => {
    if (!e.matches && tocDrawer.open) closeDialog(tocDrawer);
  });

  $$('.tabs button').forEach(b => b.onclick = () => switchTab(b.dataset.tab));
  $$('#view-seg button').forEach(b => b.onclick = () => setView(b.dataset.view));

  // import dialog
  $('#file-input').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) { const folders = takeImportFolders(); closeDialog($('#dlg-import')); importFile(f, folders); } };
  $('#form-import').addEventListener('submit', e => {
    e.preventDefault();
    if (e.submitter?.value !== 'default') return;
    const url = $('#url-input').value.trim();
    if (!url) { $('#import-msg').textContent = t('先输入 arXiv 编号或 PDF 链接。'); $('#import-msg').className = 'form-msg bad'; return; }
    const folders = takeImportFolders();
    closeDialog($('#dlg-import'));
    importRemote(url, folders);
  });
  $('#dlg-import').addEventListener('close', () => {
    if ($('#dlg-import').open) return;
    state.importFolders = [];
    clearTimeout(drive.timer);
    drive.ctl?.abort();
  });
  const dz = $('#dropzone');
  dz.addEventListener('keydown', e => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    if (!e.repeat) $('#file-input').click();
  });
  dz.addEventListener('dragover', e => { e.preventDefault(); dz.classList.add('over'); });
  dz.addEventListener('dragleave', () => dz.classList.remove('over'));

  // whole-window drop
  let depth = 0;
  const dropHint = (visible, event) => {
    const items = [...(event?.dataTransfer?.items || [])].filter(item => item.kind === 'file');
    const couldBePdf = !items.length || items.some(item => !item.type || item.type === 'application/pdf');
    document.body.classList.toggle('shelf-file-over', visible && couldBePdf);
    showSurface($('#drop-hint'), visible, { enter: 200, exit: 140, transform: 'none' });
  };
  // The Google setup wizard takes its own drop (the client JSON); everything else is a PDF import.
  const wizardOpen = () => $('#dlg-gsetup').open;
  window.addEventListener('dragenter', e => { if (hasFiles(e) && !wizardOpen()) { depth++; dropHint(true, e); } });
  window.addEventListener('dragleave', e => { if (hasFiles(e) && !wizardOpen() && --depth <= 0) { depth = 0; dropHint(false); } });
  window.addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); });
  window.addEventListener('drop', e => {
    if (!hasFiles(e)) return;
    e.preventDefault(); depth = 0; dropHint(false); dz.classList.remove('over');
    if (wizardOpen()) return;
    const f = e.dataTransfer.files[0];
    const folders = takeImportFolders();
    if ($('#dlg-import').open) closeDialog($('#dlg-import'));
    if (f) importFile(f, folders);
  });

  const cancelImport = () => {
    if (!state.importCtl || state.importCtl.signal.aborted) return;
    state.importCtl.abort();
    clearInterval(state.importTimer);
    $('#progress-step').textContent = t('正在取消导入…');
  };
  $('#btn-cancel-import').onclick = cancelImport;
  $('#dlg-progress').addEventListener('cancel', e => {
    e.preventDefault();
    cancelImport();
  });

  // settings
  $('#btn-reveal').onclick = () => {
    const i = $('#form-settings [name=key]');
    i.type = i.type === 'password' ? 'text' : 'password';
    $('#btn-reveal').textContent = i.type === 'password' ? t('显示') : t('隐藏');
  };
  $('#btn-test').onclick = testSettings;
  $('#btn-models').onclick = fetchModelList;
  $('#provider-select').onchange = e => applyProvider(e.target.value);
  $('#form-settings [name=base]').addEventListener('change', e => {
    const p = llm.providerFor(e.target.value);
    if ($('#provider-select').value !== p.id) { $('#provider-select').value = p.id; renderProviderInfo(p); }
  });
  $('#btn-clear-google').onclick = clearGoogleConfig;
  $('#btn-reveal-g').onclick = () => {
    const i = $('#form-settings [name=gClientSecret]');
    i.type = i.type === 'password' ? 'text' : 'password';
    $('#btn-reveal-g').textContent = i.type === 'password' ? t('显示') : t('隐藏');
  };
  $('#form-settings').addEventListener('submit', e => {
    e.preventDefault();
    if (e.submitter?.value !== 'save') return;
    saveSettingsFromForm();
    closeDialog($('#dlg-settings'));
  });
  $('#form-confirm').addEventListener('submit', e => {
    e.preventDefault();
    const dlg = $('#dlg-confirm');
    if (dlg.hasAttribute('data-motion-closing')) return;
    dlg.returnValue = e.submitter?.value || 'no';
    closeDialog(dlg);
  });

  // reader selection
  const reader = $('#reader');
  reader.addEventListener('mousedown', onReaderMouseDown);
  reader.addEventListener('mouseup', onReaderMouseUp);
  reader.addEventListener('keyup', e => { if (e.shiftKey) onSelection(e); });
  reader.addEventListener('click', onReaderClick);
  reader.addEventListener('scroll', () => { clearInk(false); trackProgress(); }, { passive: true });
  window.addEventListener('scroll', () => { if (mobileReader()) trackProgress(); }, { passive: true });
  window.addEventListener('pagehide', flushProgress);
  window.addEventListener('resize', () => clearInk(true));

  // keyboard
  document.addEventListener('keydown', onKey);
}
const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');

function onKey(e) {
  const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName);
  if ($('dialog[open]')) return;
  if (rv.open) { reviewKey(e); return; }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f' && flowController?.mode === 'book') {
    e.preventDefault(); openReaderSearch(); return;
  }
  if (e.key === 'Escape') {
    if ($('#btn-theme').getAttribute('aria-expanded') === 'true') {
      e.preventDefault(); toggleTheme(false, { focus: true }); return;
    }
    if (formulaAnchor) { e.preventDefault(); hideFormula({ focus: true }); return; }
    if (translationPopover) { e.preventDefault(); closeBookTranslation({ focus: true }); return; }
    if ($('#highlight-filter') && !$('#highlight-filter').hidden && !$('#highlight-filter').inert) {
      e.preventDefault(); toggleHighlightFilter(false, { focus: true }); return;
    }
    if (readerSearch) { e.preventDefault(); closeReaderSearch(); $('#btn-find-book').focus(); return; }
    if (highlightState.focus) { e.preventDefault(); setHighlightFocus(null); return; }
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'o') { e.preventDefault(); openImport(); return; }
  if (e.metaKey && e.key === ',') { e.preventDefault(); openSettings(); return; }
  if (typing || e.isComposing || e.defaultPrevented) return;
  if (e.key === '/' && !e.ctrlKey && !e.metaKey && !$('#empty').hidden) {
    e.preventDefault(); $('#shelf-query').focus(); return;
  }
  if (e.key === 'Escape') { clearInk(true); cancelFlight(); getSelection().removeAllRanges(); }
  else if (e.key.toLowerCase() === 'r' && !e.ctrlKey && !e.metaKey) openReview();
}

function showDialog(dialog, from = document.activeElement) {
  clearTimeout(clickLookupTimer);
  return openDialog(dialog, { from });
}

function switchTab(tab) {
  clearTimeout(clickLookupTimer);
  const group = $('.tabs');
  let active;
  $$('button', group).forEach(b => {
    const selected = b.dataset.tab === tab;
    b.setAttribute('aria-selected', String(selected));
    if (selected) active = b;
  });
  slideIndicator(group, active);
  swapPanels($('.tabpane:not([hidden])'), $(`#pane-${tab}`), { kind: 'tab' });
  if (tab !== 'card') { clearInk(true); cancelFlight(); }
  if (tab === 'vocab') renderVocab();
  if (tab === 'notes') staggerIn($$('#pane-notes ol li'));
}

// ---------- import ----------
function openImport(tab = 'file') {
  $('#import-msg').textContent = ''; $('#import-msg').className = 'form-msg';
  $('#url-input').value = '';
  state.importFolders = [];
  renderImportFolders();
  showDialog($('#dlg-import'), tab?.currentTarget || document.activeElement);
  switchImportTab(typeof tab === 'string' ? tab : 'file');
}

function switchImportTab(tab) {
  $$('.import-tabs button').forEach(b => {
    const on = b.dataset.itab === tab;
    b.setAttribute('aria-selected', String(on));
    b.tabIndex = on ? 0 : -1;
  });
  const group = $('.import-tabs');
  slideIndicator(group, $('[aria-selected="true"]', group));
  swapPanels($('.ipane:not([hidden])'), $(`#ipane-${tab}`), { kind: 'tab' });
  $('#btn-import-url').hidden = tab !== 'url';
  $('#import-msg').textContent = '';
  if (tab === 'url') $('#url-input').focus();
  if (tab === 'drive') renderDrivePane({ reload: !drive.files.length });
}

function progress(step, frac) {
  const d = $('#dlg-progress');
  if (!d.open || d.hasAttribute('data-motion-closing')) {
    showDialog(d);
    state.importStart = Date.now();
    $('#progress-time').textContent = '';
    clearInterval(state.importTimer);
    state.importTimer = setInterval(() => {
      const s = Math.round((Date.now() - state.importStart) / 1000);
      $('#progress-time').textContent = s >= 10 ? t('已用时 {0}s', s) : '';
    }, 500);
  }
  if (step) $('#progress-step').textContent = step;
  if (frac != null) $('#progress-bar').style.transform = `scaleX(${frac})`;
}
function progressDone() {
  clearInterval(state.importTimer);
  if ($('#dlg-progress').open) closeDialog($('#dlg-progress'));
  $('#progress-bar').style.transform = '';
}

const takeImportFolders = () => $('#dlg-import').open ? [...(state.importFolders || [])] : [];
async function importFile(file, folders = []) {
  if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') {
    toast(t('无法读取这个文件：目前只支持 .pdf 格式。请选择 PDF 文件，或改用 arXiv 链接导入。'));
    return;
  }
  if (state.importCtl) return;
  const ctl = state.importCtl = new AbortController();
  progress(t('正在读取 PDF 文件…'), 0.1);
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    ctl.signal.throwIfAborted();
    await ingest(bytes, { fileName: file.name, source: { type: 'local', name: file.name }, ctl, folders });
  } catch (e) {
    progressDone();
    if (ctl.signal.aborted) toast(t('已取消导入。'));
    else toast(t('无法读取本地 PDF 文件。请重新选择文件。'), { label: t('导入论文'), run: openImport });
  } finally {
    progressDone();
    state.importCtl = null;
  }
}

function parseArxivId(s) {
  const m = s.match(/(?:arxiv\.org\/(?:abs|pdf)\/)?((?:\d{4}\.\d{4,5}|[a-z-]+(?:\.[A-Z]{2})?\/\d{7})(?:v\d+)?)(?:\.pdf)?\s*$/i);
  return m ? m[1] : null;
}

async function importRemote(input, folders = []) {
  if (state.importCtl) return;
  const ctl = state.importCtl = new AbortController();
  const invalidLink = t('无法识别这个 arXiv 编号或链接。请检查格式（例如 2307.09288），或下载 PDF 后本地拖入。');
  let original;
  try {
    const inputUrl = URL.canParse(input) ? new URL(input) : null;
    if (inputUrl?.protocol === 'https:' && !inputUrl.username && !inputUrl.password) original = inputUrl.href;
    const id = inputUrl
      ? (original && /^(?:www\.)?arxiv\.org$/i.test(inputUrl.hostname) ? parseArxivId(inputUrl.pathname) : null)
      : parseArxivId(input);
    if (!original && !id) throw new Error(invalidLink);
    if (id && !original) original = 'https://arxiv.org/abs/' + id;
    let meta = null, url = input;
    if (id) {
      progress(t('正在查询 arXiv 信息…'), 0.05);
      try {
        const response = await fetch('/api/arxiv?' + new URLSearchParams({ id }), { signal: ctl.signal });
        if (response.ok) meta = await response.json();
      } catch { ctl.signal.throwIfAborted(); }
      url = meta?.pdfUrl || 'https://arxiv.org/pdf/' + id;
    }
    progress(t('正在下载远程 PDF…'), 0.12);
    let bytes;
    try {
      const response = await fetch('/api/fetch?' + new URLSearchParams({ url }), { signal: ctl.signal });
      if (response.ok) bytes = new Uint8Array(await response.arrayBuffer());
    } catch { ctl.signal.throwIfAborted(); }
    if (!bytes) {
      const config = await scholar.getConfig(ctl.signal).catch(() => null);
      const doi = /^(?:dx\.)?doi\.org$/i.test(inputUrl?.hostname ?? '')
        ? inputUrl.pathname.slice(1).replace(/(?:%[a-f\d]{2})+/gi, part => {
          try { return decodeURIComponent(part); } catch { return part; }
        }) : null;
      ({ bytes, url } = await resolvePdf({ doi, arxivId: id, title: meta?.title, oa: { landingUrl: original } }, {
        signal: ctl.signal, llmAssist: Boolean(config && config.llmPdfAssist !== false),
        onStep: label => progress(label, 0.12),
      }));
    }
    ctl.signal.throwIfAborted();
    const source = meta ? { type: 'arxiv', id: meta.id, url } : { type: 'url', url };
    await ingest(bytes, { arxiv: meta, sourceUrl: url, source, ctl, folders });
  } catch (e) {
    progressDone();
    if (ctl.signal.aborted) toast(t('已取消导入。'));
    else {
      const action = original
        ? { label: t('打开原网页'), run: () => google.openOutside(original).catch(() => toast(t('无法打开浏览器。'))) }
        : { label: t('导入论文'), run: openImport };
      toast(original ? t('{0} 下载好的 PDF 可以拖进窗口。', e.message || t('下载失败')) : invalidLink, action);
    }
  } finally {
    progressDone();
    state.importCtl = null;
  }
}

async function sha(bytes) {
  const d = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(d)].slice(0, 8).map(b => b.toString(16).padStart(2, '0')).join('');
}

async function ingest(bytes, { fileName = '', arxiv = null, sourceUrl = '', source = null, ctl, folders = null, stay = false, scholar: sm = null, trial = false, showProgress = true } = {}) {
  const report = showProgress ? progress : () => {};
  const done = showProgress ? progressDone : () => {};
  folders = folders || [];
  let doc;
  try {
    report(t('正在读取 PDF 文字层…'), 0.2);
    const id = await sha(bytes);
    let existing = await store.getPaper(id);
    ctl.signal.throwIfAborted();
    if (existing) {
      done();
      // A synced paper may lack local PDF bytes.
      if (!existing.pdf) {
        await rawStore.savePaperFromSync({ ...existing, pdf: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) });
        existing = await store.getPaper(id);
      }
      const wasTrial = !trial && existing.trial;
      if (wasTrial) {
        existing = await store.promoteTrialPaper(id, folders);
        if (!stay) await refreshShelfCount();
      } else if (!trial && folders.length) {
        const merged = [...new Set([...(existing.folders || []), ...folders])];
        await store.setPaperFolders(id, merged);
        existing.folders = merged;
      }
      if (stay) return existing;
      await openPaper(existing);
      toast(wasTrial ? t('已将《{0}》加入书架并打开。', shortTitle(existing.title))
        : t('《{0}》在书架上，已打开。', shortTitle(existing.title)));
      return existing;
    }

    doc = await openPdf(bytes);
    ctl.signal.throwIfAborted();
    const pages = await extractPages(doc, (n, total) => {
      ctl.signal.throwIfAborted();
      report(t('正在读取 PDF 文字层…（{0}/{1} 页）', n, total), 0.2 + 0.5 * n / total);
    });
    report(t('正在分离目录与正文…'), 0.75);
    await new Promise(r => setTimeout(r, 0));
    ctl.signal.throwIfAborted();
    const parsed = parseWithReflowGeometry(pages);
    const metaTitle = await pdfTitle(doc);
    ctl.signal.throwIfAborted();
    report(t('正在判断学科分类…'), 0.9);
    const bodyText = parsed.sections.map(s => s.blocks.map(b => b.text).join(' ')).join(' ');
    let disciplines = classify({ title: parsed.title, abstract: parsed.abstract, keywords: parsed.keywords, text: bodyText });
    let discSource = '离线初判'; // stored as the Chinese source text; shown through t()
    if (arxiv?.categories?.length) {
      const ax = fromArxiv(arxiv.categories);
      if (ax.length) { disciplines = ax; discSource = 'arXiv 分类'; }
    }
    const external = {
      title: arxiv?.title?.trim() || sm?.title?.trim(),
      authors: arxiv?.authors?.join(', ').trim() || sm?.authors?.trim(),
      abstract: arxiv?.summary?.trim() || sm?.abstract?.trim(),
    };
    const title = external.title || parsed.title || metaTitle || fileName.replace(/\.pdf$/i, '') || t('未命名论文');
    let paper = {
      id, title: title.replace(/\s+/g, ' ').trim(),
      authors: external.authors || parsed.authors,
      abstract: (external.abstract || parsed.abstract || '').replace(/\s+/g, ' ').trim(),
      trustedMetadata: Object.keys(external).filter(field => Boolean(external[field])),
      keywords: parsed.keywords, outline: parsed.outline, sections: parsed.sections,
      references: parsed.references, stats: parsed.stats, pdfFront: paperFront(parsed),
      disciplines, discSource, arxiv: arxiv ? { id: arxiv.id, categories: arxiv.categories, primary: arxiv.primary } : null,
      sourceUrl, fileName, source: source || { type: 'local', name: fileName }, pdf: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
      wordCache: {}, analysis: null, createdAt: Date.now(),
      folders: [...new Set(folders)], doi: sm?.doi || null, parseVersion: PARSE_VERSION,
      ...(trial ? { trial: true } : {}),
    };
    paper = await store.savePaper(paper, { ifMissing: true });
    if (!trial && paper.trial) paper = await store.promoteTrialPaper(id, folders);
    done();
    if (stay) {
      void assistReflow(paper);
      return paper;
    }
    await openPaper(paper, { doc });
    doc = null;
    await refreshShelfCount();
    const scanned = (parsed.stats?.words || 0) < 40;
    if (scanned) {
      toast(t('这篇 PDF 看起来是扫描图片，没有可提取的文字层，已切换到「原版 PDF」浏览。'), null, 6000);
      setView('pdf');
    } else {
      const classification = disciplines[0] && discLabel(disciplines[0]) ? t('归类为「{0}」', discLabel(disciplines[0])) : t('学科未分类');
      toast(t('已导入《{0}》· {1}', shortTitle(paper.title), classification));
      const s = llm.loadSettings();
      if (s.autoAnalyze && s.key) runAnalysis();
    }
    return paper;
  } catch (e) {
    done();
    if (stay) throw e;
    if (ctl.signal.aborted) { toast(t('已取消导入。')); return; }
    console.error(e);
    const message = /password/i.test(e.message) ? t('这篇 PDF 有密码保护，请先解除保护再导入。')
      : t('无法读取这篇 PDF。请检查文件能否在浏览器中打开，再重新导入。');
    toast(message, { label: t('导入论文'), run: openImport });
  } finally {
    if (doc && state.doc !== doc) doc.destroy().catch(console.error);
  }
}

// ---------- open & render paper ----------
function stopPaperWork() {
  clearTimeout(clickLookupTimer);
  readerPress = null;
  flushProgress();
  resetFigures();
  cancelFlight();
  stopPdfFetch();
  clearInk(true);
  state.cardCtl?.abort();
  state.noteCtl?.abort();
  resetHighlights();
  destroyFlowLayout();
  hideFormula();
  closeBookTranslation();
  setAltOriginal(false);
  for (const ctl of state.translations.values()) ctl.abort();
  state.translations.clear();
  if (pdfView) releasePdfView(pdfView);
  pdfView = null;
  state.doc?.destroy().catch(console.error);
  state.doc = null;
}

async function readPaperRecord(paper, intent) {
  if (!paper.pdf || !paper.sections) paper = await store.getPaper(paper.id);
  if (!paper || intent !== pageIntent) return null;
  if (!paper.stub && paper.sections) return paper;
  showPaperSyncNotice();
  return null;
}

function showPaperSyncNotice() {
  if (!state.account.status?.signedIn || state.account.expired) {
    toast(t('这篇论文的正文还没同步到这台电脑。重新登录 Google 后会自动下载。'),
      { label: t('重新登录'), run: startLogin });
  } else {
    toast(t('这篇论文的正文还在从 Google Drive 同步，稍等片刻再打开。'));
    runSync({ quiet: true });
  }
}

function preparePaper(paper, { doc = null } = {}) {
  stopPaperWork();
  stopSearch();
  state.paper = paper;
  try { restoredMath = new Set(JSON.parse(localStorage.getItem(restoredMathKey(paper.id)) || '[]')); }
  catch { restoredMath = new Set(); }
  state.doc = doc;
  state.current = null;
  state.lastRangeKey = null;
  renderReflowStatus();
  renderFlow();
  renderToc();
  renderNotes();
  renderCardEmpty();
  if (!$('#pane-vocab').hidden) renderVocab();
}

function displayPaper(paper, { returnToSearch = null, animated = true } = {}) {
  renderTrialBanner(paper, returnToSearch);
  $('#view-seg').hidden = false;
  $('#btn-toc').hidden = false;
  setView('flow', { page: true, animated });
}

async function finishOpeningPaper(paper) {
  localStorage.setItem('marginalia.last', paper.id);
  document.title = `${shortTitle(displayedPaper(paper).title)} · Marginalia`;
  paper.openedAt = Date.now();
  if (paper.trial) {
    const db = rawStore.currentDatabase();
    await rawStore.touchPaper(paper.id, { openedAt: paper.openedAt }).then(() => pruneTrials(db)).catch(console.error);
  } else {
    shelf.currentId = paper.id;
    store.touchPaper(paper.id, { openedAt: paper.openedAt }).catch(console.error);
  }
  if (state.paper !== paper) return;
  if (reflowPendingPaint.delete(paper)) repaintReflow(state.view === 'flow' && flowReadingAnchor());
  if (readingScroll().span <= 0) flushProgress();
  // Papers imported before a key was set (or before this feature) get one pass when first opened.
  if ((paper.parseVersion || 1) >= PARSE_VERSION) void assistReflow(paper);
  upgradeParse(paper);
}

async function openPaper(paper, options = {}) {
  cancelBookScene();
  const intent = ++pageIntent;
  paper = await readPaperRecord(paper, intent);
  if (!paper || intent !== pageIntent) return;
  preparePaper(paper, options);
  displayPaper(paper, options);
  await finishOpeningPaper(paper);
}

let bookScene = null;
let finishBookReturn = null;

function cancelBookScene({ restore = true } = {}) {
  const scene = bookScene;
  if (!scene) return;
  bookScene = null;
  scene.life.abort();
  scene.clock.abort();
  scene.element.remove();
  scene.origin.inert = false;
  unpinOutgoing(scene.origin);
  scene.source?.classList.remove('book-in-flight');
  for (const el of scene.targets) for (const animation of el.getAnimations()) animation.cancel();
  document.body.classList.remove('book-handoff');
  $('#flow').inert = false;
  if (restore && scene.paper && state.paper === scene.paper) resetReader(scene.origin);
  syncHomeArt();
}

function sceneTime(scene, point) {
  return new Promise(resolve => {
    const { signal } = scene.clock;
    if (signal.aborted) { resolve(); return; }
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', finish);
      resolve();
    };
    const timer = setTimeout(finish, Math.max(0, scene.start + point - performance.now()));
    signal.addEventListener('abort', finish, { once: true });
  });
}

function sceneMotion(scene, element, frames, duration, easing = revealEase, delay = 0, hold = false) {
  scene.targets.add(element);
  return motion(element, frames, { duration, easing, delay, hold });
}

function sceneBox(left, top, width, height) {
  return { left, top, width, height };
}

function sceneFit(from, to) {
  return `translate(${to.left - from.left}px,${to.top - from.top}px) scale(${to.width / from.width},${to.height / from.height})`;
}

function manuscriptBox() {
  const viewport = $('#reader').getBoundingClientRect();
  const rect = $('.manuscript').getBoundingClientRect();
  const top = Math.max(viewport.top, rect.top, 0);
  return sceneBox(rect.left, top, rect.width, Math.max(1, Math.min(rect.bottom, innerHeight) - top));
}

function prepareBookLayout(scene, paper) {
  preparePaper(paper);
  scene.paper = paper;
  const flow = $('#flow'), origin = scene.origin;
  const { scroller } = readingScroll(), scroll = scroller.scrollTop;
  // Lay out the real reader synchronously in its reading grid, then restore the visible page before paint.
  document.body.classList.add('book-measuring');
  flow.inert = true;
  origin.hidden = true;
  flow.hidden = false;
  scene.paperBox = manuscriptBox();
  flow.hidden = true;
  origin.hidden = false;
  document.body.classList.remove('book-measuring');
  scroller.scrollTo({ top: scroll, behavior: 'instant' });
}

function createBookScene(paper, trigger, mode, canCancel) {
  const origin = currentPage();
  if (origin.id === 'empty') homeArt?.setActive(false);
  const source = mode === 'paper' ? trigger?.closest('.work')?.querySelector('.t') || trigger : trigger;
  const width = Math.min(340, innerWidth * .76), height = Math.min(460, innerHeight * .72);
  const destination = sceneBox((innerWidth - width) / 2, Math.max(12, (innerHeight - height) * .43), width, height);
  const fallback = sceneBox(innerWidth * .4, innerHeight * .4, innerWidth * .2, 32);
  const rect = source?.getBoundingClientRect();
  const from = rect?.width && rect.height ? rect : fallback;
  const isReduced = reduced();
  const title = texElement('strong', { class: 'book-face-title' }, paper.title || t('未命名论文'));
  const waiting = h('div', { class: 'book-opening-status', role: 'status', hidden: true },
    h('span', {}, t('正在翻开…')), h('span', { class: 'book-opening-line', 'aria-hidden': 'true' }, h('i')),
    canCancel ? h('button', { class: 'btn ghost sm', type: 'button' }, t('取消')) : null);
  const leaf = h('div', { class: 'book-leaf' }, title, waiting);
  const endpaper = h('div', { class: 'book-endpaper', 'aria-hidden': 'true' });
  const front = h('div', { class: 'book-cover-face' },
    texElement('strong', {}, paper.title || t('未命名论文')), h('span', {}, authorLine(paper)?.split(/[,;；、，]/u, 1)[0]));
  const cover = h('div', { class: 'book-cover-hinge', 'aria-hidden': 'true' }, front,
    h('div', { class: 'book-cover-back' }));
  const spine = h('div', { class: 'book-side', 'aria-hidden': 'true' }, spineTitle(plainTex(paper.title)));
  const turn = h('div', { class: 'book-turn' }, leaf, endpaper, cover, spine);
  const flight = h('div', { class: 'book-flight' }, turn);
  const proxy = h('div', { class: 'book-proxy' }, flight);
  Object.assign(proxy.style, { left: `${destination.left}px`, top: `${destination.top}px`,
    width: `${width}px`, height: `${height}px` });
  proxy.style.setProperty('--spine-cloth', spineMetrics(paper).color);
  const element = h('div', { class: `book-scene book-scene-${isReduced ? 'reduced' : mode}`, tabindex: '-1', 'aria-label': t('打开论文') }, proxy);
  const scene = { element, origin, background: $('#scene'), source, from, destination, turn, flight, leaf, title, endpaper, cover, waiting,
    clock: new AbortController(), life: new AbortController(), targets: new Set(), start: performance.now(), skipped: false };
  const skip = e => {
    if (e.type === 'keydown' && e.key !== 'Escape' && e.key !== ' ') return;
    if (e.type === 'click' && e.target.closest?.('.book-opening-status button')) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.repeat) return;
    scene.skipped = true;
    scene.clock.abort();
    for (const el of scene.targets) for (const animation of el.getAnimations()) animation.cancel();
    if (!scene.paper) showBookWait(scene);
  };
  $('button', waiting)?.addEventListener('click', e => {
    e.stopPropagation();
    cancelBookScene();
    if (trigger?.isConnected) restoreShelfFocus(trigger);
  });
  const { signal } = scene.life;
  document.addEventListener('keydown', skip, { capture: true, signal });
  element.addEventListener('click', skip, { signal });
  document.body.append(element);
  if (!isReduced && mode === 'spine') source?.classList.add('book-in-flight');
  if (!isReduced) {
    const originContent = $('.home-content', origin) ?? origin;
    for (const layer of [originContent, scene.background]) {
      layer.classList.add('book-origin-muted');
      sceneMotion(scene, layer, [{ opacity: 1, filter: 'none' }, { opacity: .45, filter: 'blur(3px)' }],
        140, 'cubic-bezier(.2,0,0,1)');
      signal.addEventListener('abort', () => layer.classList.remove('book-origin-muted'), { once: true });
    }
  }
  origin.inert = true;
  element.focus({ preventScroll: true });
  return scene;
}

function showBookWait(scene) {
  scene.element.classList.add('book-scene-waiting');
  scene.flight.style.transform = 'none';
  scene.leaf.style.transform = 'none';
  scene.turn.style.transform = 'none';
  scene.waiting.hidden = false;
  $('button', scene.waiting)?.focus({ preventScroll: true });
}

async function playBookScene(scene, mode, preparation, options) {
  const { flight, destination, from, cover, endpaper, leaf, title } = scene;
  const isReduced = scene.element.classList.contains('book-scene-reduced');
  const simple = mode === 'paper';
  const spine = mode === 'spine';
  const targetTime = isReduced ? 180 : simple ? 520 : spine ? 900 : 480;
  const turnAt = spine ? 420 : 0;
  const spreadAt = isReduced ? 0 : simple ? 80 : spine ? 640 : 220;
  const stillPlaying = () => bookScene === scene && !scene.skipped;
  const run = (el, frames, duration, easing, delay, hold) =>
    sceneMotion(scene, el, frames, duration, easing, delay, hold);

  if (!isReduced && spine) {
    const turn = scene.turn;
    const edgeScale = from.width / (38 + destination.width * Math.cos(88 * Math.PI / 180));
    const edgeWidth = destination.width * edgeScale;
    const edge = { left: from.left + from.width / 2 - (destination.width / 2 - 19) * edgeScale,
      top: from.top, width: edgeWidth, height: from.height };
    const pull = { ...edge, top: edge.top - 22 };
    run(flight, [
      { transform: `${sceneFit(destination, edge)} scale(.98)`, offset: 0, easing: 'cubic-bezier(.2,0,0,1)' },
      { transform: sceneFit(destination, pull), offset: 140 / 480, easing: revealEase },
      { transform: 'translate(12px,-28px) scale(.84)', offset: .7, easing: revealEase },
      { transform: 'none', offset: 1 },
    ], 480, 'linear');
    run(turn, [{ transform: 'rotateY(88deg)' }, { transform: 'none' }], 340, revealEase, 140);
  } else if (!isReduced && mode === 'desk') {
    flight.style.transform = sceneFit(destination, from);
    run(flight, [{ transform: sceneFit(destination, from) }, { transform: 'none' }],
      220, revealEase, 0, true);
  } else if (!isReduced && simple) {
    const seed = { ...from, height: Math.min(90, from.height) };
    leaf.style.transform = sceneFit(destination, seed);
    if (scene.source && scene.source !== scene.origin) {
      run(scene.source, [{ transform: 'none' }, { transform: 'translateY(-8px)' }, { transform: 'none' }], 140, revealEase);
    }
  }

  if (!isReduced && !simple) {
    await sceneTime(scene, turnAt);
    if (stillPlaying()) {
      cover.style.transform = 'rotateY(-158deg)';
      run(cover, [{ transform: 'none' }, { transform: 'rotateY(-158deg)' }],
        280, 'cubic-bezier(.65,0,.35,1)');
      run(title, [{ opacity: 0 }, { opacity: 1 }], 160, revealEase, 110);
    }
  }

  await sceneTime(scene, spreadAt);
  const coverExit = !isReduced && !simple && stillPlaying()
    ? [...cover.children, endpaper, $('.book-side', scene.element)].map(face => run(face, [
      { opacity: 1, translate: '0', scale: 1 },
      { opacity: 0, translate: '-22px 0', scale: .94 },
    ], 140, revealEase, 0, true)) : [];
  if (stillPlaying() && !scene.paper) await Promise.race([preparation, sceneTime(scene, targetTime)]);
  if (bookScene !== scene) return false;
  if (!scene.paper) showBookWait(scene);
  const paper = await preparation;
  if (!paper || bookScene !== scene) return false;

  if (scene.skipped) {
    displayPaper(paper, { ...options, animated: false });
  } else {
    const timeLeft = Math.max(1, Math.round(scene.start + targetTime - performance.now()));
    const duration = isReduced || scene.element.classList.contains('book-scene-waiting') ? 180 : timeLeft;
    const first = simple && !scene.element.classList.contains('book-scene-waiting') ? leaf.style.transform : 'none';
    leaf.style.transform = 'none';
    scene.waiting.hidden = true;
    document.body.classList.add('book-handoff');
    const reader = $('#flow');
    if (isReduced) pinOutgoing(scene.origin);
    displayPaper(paper, { ...options, animated: false });
    const target = manuscriptBox();
    const box = target.width ? target : scene.paperBox;
    const fadeDelay = isReduced ? 0 : Math.max(0, duration - 145);
    const handoff = [...coverExit];
    const keep = (el, frames, ms, easing, delay) =>
      handoff.push(run(el, frames, ms, easing, delay, true));
    if (isReduced) {
      keep(scene.origin, [{ opacity: 1 }, { opacity: 0 }], 180, 'linear');
      keep(scene.element, [{ opacity: 1 }, { opacity: 0 }], 180, 'linear');
    } else {
      scene.background.classList.remove('book-origin-muted');
      keep(scene.background, [{ opacity: .45, filter: 'blur(3px)' }, { opacity: 1, filter: 'none' }],
        duration, revealEase);
      const fit = sceneFit(destination, box);
      keep(leaf, [{ transform: first, opacity: 1 }, { transform: fit, opacity: 1, offset: .7 },
        { transform: fit, opacity: 0 }], duration, 'cubic-bezier(.16,1,.3,1)');
    }
    keep(reader, [{ opacity: 0 }, { opacity: 1 }], duration - fadeDelay, revealEase, fadeDelay);
    for (const [index, side] of [$('#toc'), $('#margin')].entries()) {
      const delay = isReduced ? 0 : Math.min(40 * index, duration - 1);
      keep(side, [{ opacity: 0, transform: `translateX(${index ? 16 : -16}px)` },
        { opacity: 1, transform: 'none' }], duration - delay, revealEase, delay);
    }
    await Promise.all(handoff);
  }
  if (bookScene !== scene) return false;
  cancelBookScene({ restore: false });
  $('#reader').focus({ preventScroll: true });
  await finishOpeningPaper(paper);
  return state.paper === paper;
}

async function openBook(paper, bookEl, { mode = 'spine', load = null, ...options } = {}) {
  if (!load && paper.stub) { showPaperSyncNotice(); return false; }
  cancelBookScene();
  finishBookReturn?.();
  finishIntro?.();
  const origin = currentPage();
  if (!origin || origin.matches('#flow, #pdfview')) return openPaper(paper, options);
  closeFolderPopover({ immediate: true });
  closeBookplate({ immediate: true });
  if (origin.id === 'empty') shelf.returnScroll = readingScroll().scroller.scrollTop;
  const intent = ++pageIntent;
  const scene = bookScene = createBookScene(paper, bookEl, mode, !!load);
  // Reading starts immediately, alongside the first frame of the transition.
  const preparation = (async () => {
    const data = load ? await load(scene.life.signal) : paper;
    if (!data || bookScene !== scene || intent !== pageIntent) return null;
    const full = await readPaperRecord(data, intent);
    if (full && bookScene === scene) {
      prepareBookLayout(scene, full);
      return full;
    }
    return null;
  })().catch(error => {
    if (!scene.life.signal.aborted) { console.error(error); toast(t('打开论文失败，请重试。')); }
    return null;
  });
  preparation.then(result => {
    if (!result && bookScene === scene) {
      cancelBookScene();
      if (bookEl?.isConnected) restoreShelfFocus(bookEl);
    }
  });
  try {
    return await playBookScene(scene, mode, preparation, options);
  } finally {
    if (bookScene === scene) cancelBookScene();
  }
}

async function pruneTrials(db) {
  if (rawStore.currentDatabase() !== db) return;
  const papers = await rawStore.listPapers({ includeTrials: true });
  const oldest = papers.filter(p => p.trial)
    .sort((a, b) => (b.openedAt || b.createdAt || 0) - (a.openedAt || a.createdAt || 0)).slice(8);
  for (const { id } of oldest) {
    if (rawStore.currentDatabase() !== db) return;
    if (await rawStore.deletePaper(id, { trialOnly: true })) localStorage.removeItem('marginalia.pos.' + id);
  }
}

const shelfAddedMessage = folders => folders.length ? t('已加入书架 · 放进「{0}」', folders.join(t('、'))) : t('已加入书架');
function renderTrialBanner(paper, returnToSearch = null) {
  const banner = $('#trial-banner');
  banner.hidden = !paper?.trial;
  updateNav();
  banner.replaceChildren();
  if (banner.hidden) return;
  const promote = async folders => {
    add.disabled = choose.disabled = true;
    try {
      const saved = await store.promoteTrialPaper(paper.id, folders);
      if (!saved) { toast(t('这篇试读已清理，请重新打开。')); return; }
      paper.trial = false;
      paper.folders = saved.folders;
      if (state.paper === paper) {
        renderTrialBanner(paper);
        syncPdfView();
      }
      toast(shelfAddedMessage(saved.folders || []));
      await refreshShelfCount();
    } catch (error) {
      console.error(error);
      toast(t('加入书架失败，请重试。'));
    } finally {
      add.disabled = choose.disabled = false;
    }
  };
  const add = h('button', { type: 'button', class: 'btn primary sm', onclick: () => promote([]) }, t('加入书架'));
  const choose = h('button', { type: 'button', class: 'btn primary sm split', 'aria-label': t('选择放入的文件夹'), 'aria-haspopup': 'dialog',
    onclick: () => folderPopover(choose, [], { confirmLabel: t('加入书架'), onConfirm: promote }) }, '▾');
  const back = h('button', { type: 'button', class: 'btn link',
    onclick: () => returnToSearch ? openSearch(returnToSearch) : openShelf() }, returnToSearch ? t('返回检索结果') : t('回到书库'));
  banner.append(h('span', {}, t('试读中 · 尚未加入书架')),
    h('div', { class: 'trial-actions' }, h('span', { class: 'split-btn' }, add, choose), back));
}

let progressTimer = 0;
const mobileReader = () => matchMedia('(max-width: 900px)').matches;
const progressKey = () => 'marginalia.pendingProgress.' + rawStore.currentDatabase();

function readingScroll() {
  if (mobileReader()) {
    const scroller = document.scrollingElement;
    const end = $('#flow').getBoundingClientRect().bottom + scroller.scrollTop;
    return { scroller, span: end - scroller.clientHeight };
  }
  const scroller = $('#reader');
  return { scroller, span: scroller.scrollHeight - scroller.clientHeight };
}

function restorePosition(paper) {
  const pos = Number(localStorage.getItem('marginalia.pos.' + paper.id)) || 0;
  const anchor = storedFlowAnchor(paper);
  if (anchor) {
    if (flowController?.mode === 'book') jumpToReadingBlock(anchor.block, null, anchor.fragment);
    else scrollToFlowAnchor(anchor);
    return;
  }
  if (flowController?.mode === 'book') {
    const { pages } = flowController.pageInfo();
    flowController.goTo(1 + Math.round(pos * (pages - 1)));
    return;
  }
  const { scroller, span } = readingScroll();
  scroller.scrollTo({ top: pos * Math.max(0, span), behavior: 'instant' });
}

function trackProgress() {
  if (bookScene || !state.paper || state.view !== 'flow' || progressTimer) return;
  progressTimer = setTimeout(flushProgress, 2000);
}

function flushProgress() {
  clearTimeout(progressTimer);
  progressTimer = 0;
  const paper = state.paper;
  if (!paper || state.view !== 'flow' || $('#flow').hidden || bookScene?.paper === paper) return;
  const { scroller, span } = readingScroll();
  const book = flowController?.mode === 'book' ? flowController.pageInfo() : null;
  const pos = book ? (book.page - 1) / Math.max(1, book.pages - 1)
    : span > 0 ? Math.max(0, Math.min(1, scroller.scrollTop / span)) : 0;
  localStorage.setItem('marginalia.pos.' + paper.id, pos.toFixed(4));
  const location = flowReadingAnchor();
  const anchor = location?.block;
  const id = anchor?.id || anchor?.closest('#abstract, #refs, section[id]')?.id;
  const bid = anchor?.dataset.bid;
  if (id || bid) localStorage.setItem(flowAnchorKey(paper), JSON.stringify({
    id, bid, fragment: location.fragment, fraction: location.fraction, inset: location.inset,
  }));
  else localStorage.removeItem(flowAnchorKey(paper));
  const progress = book ? Math.min(1, (book.page + Number(book.spread)) / book.pages)
    : span > 0 ? Math.round(pos * 100) / 100 : 1;
  if (progress <= (paper.progress || 0)) return;
  paper.progress = progress;

  // pagehide can end before IndexedDB commits. Keep the progress locally until it does.
  const key = progressKey();
  const pending = JSON.parse(localStorage.getItem(key) || '{}');
  pending[paper.id] = Math.max(pending[paper.id] || 0, progress);
  localStorage.setItem(key, JSON.stringify(pending));
  writePendingProgress(key, paper.id, pending[paper.id]).catch(console.error);
}

async function writePendingProgress(key, id, progress) {
  await store.touchPaper(id, { progress });
  const pending = JSON.parse(localStorage.getItem(key) || '{}');
  if (pending[id] <= progress) {
    delete pending[id];
    if (Object.keys(pending).length) localStorage.setItem(key, JSON.stringify(pending));
    else localStorage.removeItem(key);
  }
}

async function restorePendingProgress() {
  const key = progressKey();
  const pending = JSON.parse(localStorage.getItem(key) || '{}');
  if (!Object.keys(pending).length) return;
  for (const paper of await rawStore.listPapers({ includeTrials: true })) {
    if (pending[paper.id] !== undefined) {
      await writePendingProgress(key, paper.id, Math.max(paper.progress || 0, pending[paper.id]));
    }
  }
}

function resetReader(to = $('#empty'), { animated = true, outgoing = null, refreshHome = true } = {}) {
  if (!outgoing) rememberUpdatePosition();
  cancelBookScene({ restore: false });
  stopPaperWork();
  sectionObserver?.disconnect();
  state.paper = null;
  state.current = null;
  closeFolderPopover();
  renderTrialBanner(null);
  state.lastRangeKey = null;
  state.vocabFilter = 'all';
  localStorage.removeItem('marginalia.last');
  document.title = t('Marginalia · 页边');
  for (const id of ['view-seg', 'btn-toc']) $(`#${id}`).hidden = true;
  const shown = showPage(to, { animated });
  (outgoing || shown).then(() => {
    if (!state.paper) {
      if (!$('#flow').hasAttribute('data-book-return')) $('#flow').replaceChildren();
      if (!$('#pdfview').hasAttribute('data-book-return')) $('#pdfview').replaceChildren();
    }
  });
  state.view = 'flow';
  $('#reader-tools').hidden = true;
  $('#flow-zoom').hidden = true;
  $('#reader').classList.remove('pdf-mode');
  syncPdfView();
  markSavedWords();
  renderPanesEmpty();
  if (refreshHome && to.id === 'empty') renderHome();
  switchTab('notes');
  $('#reader').scrollTop = 0;
  if (matchMedia('(max-width: 900px)').matches) window.scrollTo(0, 0);
}

function discChips(paper) {
  const list = paper.disciplinesLLM?.length ? paper.disciplinesLLM : paper.disciplines || [];
  const src = paper.disciplinesLLM?.length ? t('精分类') : t(paper.discSource || '离线初判');
  if (!list.length) return [h('span', { class: 'chip' }, t('学科：未分类'))];
  return [
    ...list.slice(0, 3).map((d, i) => h('span', { class: i === 0 ? 'chip ink' : 'chip', title: d.en || '' }, discLabel(d), d.score != null && !paper.disciplinesLLM?.length ? h('b', {}, ` ${d.score}%`) : null)),
    h('span', { class: 'chip', title: t('分类来源') }, src),
  ];
}

// ---------- figures in the reflowed text ----------
// Crops are rendered from the PDF on demand (one at a time) and kept as object URLs for the open paper.
const PARSE_VERSION = 7;
const figs = { urls: new Map(), queue: [], busy: false, io: null, paperId: null };

function resetFigures() {
  figs.io?.disconnect();
  figs.io = null;
  figs.queue = [];
  for (const url of figs.urls.values()) URL.revokeObjectURL(url);
  figs.urls.clear();
  figs.paperId = null;
}

function figureBlock(f) {
  const [, , w, hgt] = f.bbox || [0, 0, 4, 3];
  const frame = h('div', { class: 'fig-frame', dataset: { fig: f.id } });
  frame.style.aspectRatio = `${Math.max(1, w)} / ${Math.max(1, hgt)}`;
  // Small figures (logos, narrow schemes) are not blown up past ~2x their printed size.
  if (w < 160) frame.style.maxWidth = `${Math.round(w * 2)}px`;
  return h('figure', { class: 'm-figure', id: `fig-${f.id}` }, frame);
}

function hydrateFigures(paper, sections) {
  resetFigures();
  const frames = $$('#flow .fig-frame');
  if (!frames.length) return;
  if (!paper.pdf) {
    frames.forEach(f => {
      f.closest('figure').classList.add('no-crop');
      f.replaceChildren(h('span', {}, t('这台电脑上暂无原版 PDF，无法显示插图。')), ' ',
        h('button', { type: 'button', class: 'btn link', onclick: () => setView('pdf') }, t('前往原版 PDF 获取')));
    });
    return;
  }
  figs.paperId = paper.id;
  const lookup = new Map((sections || []).flatMap(s => s.blocks).filter(b => b.type === 'figure').map(b => [b.figure.id, b.figure]));
  figs.io = new IntersectionObserver(entries => {
    for (const en of entries) {
      if (!en.isIntersecting) continue;
      figs.io.unobserve(en.target);
      const fig = lookup.get(en.target.dataset.fig);
      if (fig) { figs.queue.push({ frame: en.target, fig }); pumpFigures(paper); }
    }
  }, { root: mobileReader() ? null : $('#reader'), rootMargin: '800px 0px' });
  frames.forEach(f => figs.io.observe(f));
}

async function pumpFigures(paper) {
  if (figs.busy) return;
  figs.busy = true;
  try {
    while (figs.queue.length && state.paper === paper && figs.paperId === paper.id) {
      const { frame, fig } = figs.queue.shift();
      try {
        if (!state.doc) state.doc = await openPdf(new Uint8Array(paper.pdf));
        if (state.paper !== paper) break;
        let url = figs.urls.get(fig.id);
        if (!url) {
          const blob = await cropFigure(state.doc, fig, Math.min(3, Math.max(2, devicePixelRatio || 1)));
          if (state.paper !== paper) break;
          url = URL.createObjectURL(blob);
          figs.urls.set(fig.id, url);
        }
        const img = h('img', { src: url, alt: fig.label ? t('{0}（截取自原版 PDF 第 {1} 页）', fig.label, fig.page + 1) : t('截取自原版 PDF 第 {0} 页的图', fig.page + 1), loading: 'lazy', decoding: 'async' });
        img.addEventListener('load', () => frame.classList.add('ready'), { once: true });
        frame.replaceChildren(img);
      } catch (e) {
        console.error(e);
        frame.closest('figure')?.classList.add('no-crop');
        frame.replaceChildren(h('button', { type: 'button', class: 'btn link', onclick: () => setView('pdf') }, t('这张图未能截取，到原版 PDF 第 {0} 页查看', fig.page + 1)));
      }
    }
  } finally { figs.busy = false; }
}

// Papers imported before v0.2 were split with the old parser (paragraphs run together, captions in the text,
// no figures). Re-read them from the stored PDF once, quietly, and keep everything the reader added.
const reflowSetting = 'marginalia.reflowAssist';
const reflowRuns = new Map();
const reflowViews = new WeakMap();
const readerWrites = new Map();
const reflowEnabled = () => localStorage.getItem(reflowSetting) !== '0';
const reflowRunKey = (paper, db = rawStore.currentDatabase()) => db + ':' + assistKey(paper);

function displayedPaper(paper = state.paper) {
  if (!paper) return null;
  const assist = paper.assist;
  if (assist?.key !== assistKey(paper) || assist.showOriginal) {
    return rawReflow(paper);
  }
  const cached = reflowViews.get(paper);
  if (cached?.assist === assist) return { ...paper, ...cached.layout };
  const view = assistedReflow(rawReflow(paper), assist);
  const { sections, outline, references, abstractSourceBlockIds } = view;
  const layout = { ...paperFront(view), sections, outline, references, abstractSourceBlockIds };
  reflowViews.set(paper, { assist, layout });
  return { ...paper, ...layout };
}

// These background writes update different fields of the same record. Read the latest
// record inside the queue so a late word lookup, analysis, or reparse keeps the other updates.
async function updateReaderPaper(id, db, update) {
  const key = db + ':' + id;
  const previous = readerWrites.get(key);
  const write = (previous?.catch(() => {}) ?? Promise.resolve()).then(async () => {
    if (rawStore.currentDatabase() !== db) return;
    return store.savePaper({ id }, { existingOnly: true,
      update: fresh => rawStore.currentDatabase() === db ? update(fresh) : undefined });
  });
  readerWrites.set(key, write);
  try { return await write; }
  finally { if (readerWrites.get(key) === write) readerWrites.delete(key); }
}

function publishReflow(paper, saved) {
  const front = { ...paperFront(saved), assist: saved.assist, reflowOriginal: saved.reflowOriginal };
  if (state.paper?.id === saved.id && assistKey(state.paper) === assistKey(saved)) {
    const anchor = state.view === 'flow' && flowReadingAnchor();
    Object.assign(state.paper, front);
    renderReflowStatus();
    repaintReflow(anchor);
  }
  Object.assign(paper, front);
  const entry = state.shelf.find(item => item.id === saved.id);
  if (entry && (entry.title !== saved.title || entry.authors !== saved.authors || entry.abstract !== saved.abstract)) {
    Object.assign(entry, paperFront(saved));
    homeArt?.update(state.shelf.map(item => item.title).filter(Boolean));
    if (!$('#empty').hidden && !bookScene && !shelf.editingMembership) {
      paintDesk();
      paintShelf();
    }
  }
}

function renderReflowStatus() {
  const paper = state.paper;
  const root = $('#reflow-assist');
  if (!paper) { root.hidden = true; return; }
  const key = reflowRunKey(paper);
  const run = reflowRuns.get(key);
  const available = paper.assist?.key === assistKey(paper);
  const original = paper.assist?.showOriginal === true;
  const phase = run?.phase ?? (available ? 'compact' : '');
  root.hidden = !phase;
  if (!phase) return;
  const button = (label, onclick, title) => h('button', {
    type: 'button', class: 'btn link reflow-action', title, 'aria-label': title, onclick,
  }, label);
  const toggle = async () => {
    const db = rawStore.currentDatabase();
    try {
      const saved = await updateReaderPaper(paper.id, db, fresh => {
        if (fresh.assist?.key !== assistKey(paper)) return;
        return withReflowAssist(fresh, { ...fresh.assist, showOriginal: !original, updatedAt: Date.now() });
      });
      if (!saved || rawStore.currentDatabase() !== db) return;
      if (reflowRuns.get(key)?.phase === 'done') reflowRuns.delete(key);
      publishReflow(paper, saved);
    } catch {
      toast(t('未能保存排版显示选项，请重试。'));
    }
  };
  const retry = () => {
    if (!llm.hasKey()) { openSettings(); return; }
    assistReflow(paper, { force: true });
  };
  const tip = original ? t('查看校对排版') : t('已由 LLM 校对排版，点击查看原始解析');
  const menu = h('details', { class: 'reflow-menu', onkeydown: event => {
    if (event.key === 'Escape' && event.currentTarget.open) {
      event.stopPropagation();
      event.currentTarget.open = false;
      $('summary', event.currentTarget).focus({ preventScroll: true });
    }
  } }, h('summary', { title: t('排版校对选项'), 'aria-label': t('排版校对选项') }, '⋯'),
  h('div', { class: 'reflow-menu-items' },
    available ? button(original ? t('查看校对排版') : t('查看原始解析'), toggle) : null,
    button(t('重新校对排版'), retry)));
  let label;
  if (phase === 'working') {
    label = h('span', {}, h('span', { role: 'status', class: 'reflow-working' }, t('正在校对排版…')),
      button(t('取消'), () => run.controller.abort('cancelled')));
  } else if (phase === 'failed') {
    label = h('span', {}, h('span', { role: 'status' }, available ? t('重新校对失败') : t('排版校对失败')),
      ' · ', button(t('重试'), retry), original ? t(' · 原始解析') : null);
  } else if (phase === 'done' && !original) {
    label = h('span', {}, h('span', { role: 'status' }, t('已校对排版')), ' · ', button(t('撤销'), toggle));
  } else {
    label = button(original ? t('原始解析') : '✓', toggle, tip);
  }
  const hadFocus = root.contains(document.activeElement);
  root.replaceChildren(...[
    h('span', { class: 'reflow-label' }, label),
    phase === 'working' ? null : menu,
  ].filter(Boolean));
  if (hadFocus) ($('.reflow-label button', root) ?? $('summary', root))?.focus({ preventScroll: true });
}

function repaintReflow(anchor) {
  const paper = displayedPaper();
  document.title = shortTitle(paper.title) + ' · Marginalia';
  if (bookScene?.paper === state.paper) {
    reflowPendingPaint.add(state.paper);
    return;
  }
  const previousTop = anchor?.scroller.scrollTop;
  const old = anchor?.block;
  const text = block => block && mathToPlain(readerTextParts(block)).trim();
  const oldText = text(old);
  const oldOffset = Math.floor((oldText?.length ?? 0) * (anchor?.fraction ?? 0));
  const before = oldText?.slice(Math.max(0, oldOffset - 48), oldOffset);
  const probes = [
    { text: oldText?.slice(oldOffset, oldOffset + 48), inset: 0 },
    { text: before, inset: before?.length },
  ].filter(probe => probe.text?.length >= 16);
  const currentBlocks = anchor ? readingBlocks() : [];
  const neighbors = currentBlocks.slice(currentBlocks.indexOf(old) + 1, currentBlocks.indexOf(old) + 5)
    .map(block => ({ text: text(block), id: block.id, top: block.getBoundingClientRect().top }));
  const openReferences = $('#refs:not(.collapsed)');
  clearInk(true);
  renderFlow();
  renderNotes();
  if (openReferences) $('#refs.collapsed button')?.click();
  renderToc();
  const notesHead = $('#pane-notes .notes > .index-card');
  if (notesHead) notesHead.replaceWith(notesHeader(paper));
  if (!anchor || state.view !== 'flow') {
    if (highlightState.focus) drawSpotlightLine();
    return;
  }
  const top = Math.max(0, $('#reader-tools').getBoundingClientRect().bottom);
  const candidates = readingBlocks();
  const match = candidates.find(block => (old.dataset.bid && hasBlockId(block, old.dataset.bid)) ||
    (old.id && block.id === old.id) || (oldText && text(block) === oldText));
  if (flowController?.mode === 'book') {
    const probeTarget = candidates.find(block => probes.some(probe => text(block).includes(probe.text)));
    const neighbor = neighbors.find(item => candidates.some(block => text(block) === item.text));
    const target = match || probeTarget || candidates.find(block => neighbor && text(block) === neighbor.text);
    if (target) jumpToReadingBlock(target, null, target === match ? anchor.fragment : 0);
    else restorePosition(paper);
    return;
  }
  let targetTop = previousTop;
  if (match) {
    const rect = match.getBoundingClientRect();
    targetTop += rect.top + anchor.fraction * rect.height - top - anchor.inset;
  } else {
    let located = false;
    for (const probe of probes) {
      const fragment = candidates.find(block => text(block).includes(probe.text));
      if (!fragment) continue;
      const value = text(fragment);
      const rect = fragment.getBoundingClientRect();
      const offset = value.indexOf(probe.text) + probe.inset;
      targetTop += rect.top + offset / value.length * rect.height - top - anchor.inset;
      located = true;
      break;
    }
    if (!located) {
      for (const neighbor of neighbors) {
        const block = candidates.find(candidate => (neighbor.id && candidate.id === neighbor.id) ||
          (neighbor.text && text(candidate) === neighbor.text));
        if (!block) continue;
        targetTop += block.getBoundingClientRect().top - neighbor.top;
        break;
      }
    }
  }
  anchor.scroller.scrollTo({ top: targetTop, behavior: 'instant' });
  if (highlightState.focus) drawSpotlightLine();
  trackProgress();
}

const reflowPendingPaint = new WeakSet();

async function assistReflow(paper, { force = false } = {}) {
  if (!paper.sections?.length) return;
  const db = rawStore.currentDatabase();
  const key = assistKey(paper);
  const runKey = reflowRunKey(paper, db);
  if (reflowRuns.get(runKey)?.phase === 'working') return;
  if (!force && paper.assist?.key === key) {
    if (paper.assist.frontVersion !== 2) {
      // A saved legacy edit may have cleared a field that applyOps now preserves.
      const corrected = assistedReflow(rawReflow(paper), paper.assist);
      if (Object.keys(paperFront(paper)).some(field => paper[field] !== corrected[field])) {
        try {
          const saved = await updateReaderPaper(paper.id, db, fresh => {
            if (fresh.assist?.key !== key || fresh.assist.frontVersion === 2 || fresh.assist.showOriginal) return;
            return withReflowAssist(fresh, fresh.assist);
          });
          if (saved && rawStore.currentDatabase() === db) publishReflow(paper, saved);
        } catch (error) {
          console.warn('Could not refresh saved reflow metadata', error);
        }
      }
    }
    return;
  }
  const settings = llm.loadSettings();
  if (!settings.key || (!force && !reflowEnabled())) return;
  const current = () => rawStore.currentDatabase() === db &&
    state.paper?.id === paper.id && assistKey(state.paper) === key;
  const controller = new AbortController();
  const run = { phase: 'working', controller };
  reflowRuns.set(runKey, run);
  if (current()) renderReflowStatus();
  const timer = setTimeout(() => controller.abort('timeout'), 40_000);
  const publish = saved => {
    if (rawStore.currentDatabase() === db) publishReflow(paper, saved);
  };
  const request = async () => {
    if (rawStore.currentDatabase() !== db) return;
    const fresh = await store.getPaper(paper.id);
    if (!fresh || rawStore.currentDatabase() !== db || assistKey(fresh) !== key) return;
    controller.signal.throwIfAborted();
    if (!force && fresh.assist?.key === key) {
      run.phase = 'compact';
      reflowRuns.delete(runKey);
      publish(fresh);
      return;
    }
    const skel = skeleton(rawReflow(fresh));
    const messages = buildPrompt(skel);
    const reply = await llm.chat(messages, { json: true, maxTokens: ASSIST_MAX_TOKENS, signal: controller.signal, settings });
    controller.signal.throwIfAborted();
    const ops = parseOps(reply, skel.ids);
    const saved = await updateReaderPaper(paper.id, db, fresh => {
      controller.signal.throwIfAborted();
      if (assistKey(fresh) !== key || (!force && fresh.assist?.key === key)) return;
      const assist = { key, ops, frontVersion: 2,
        showOriginal: fresh.assist?.showOriginal === true, model: settings.model, at: Date.now() };
      const tokens = {
        input: Math.ceil(messages.reduce((sum, message) => sum + message.content.length, 0) / 3.5),
        output: Math.ceil(JSON.stringify(reply).length / 3.5),
        estimated: true,
      };
      return withReflowAssist(fresh, { ...assist, tokens });
    });
    if (!saved) return;
    run.phase = 'done';
    publish(saved);
    const compact = () => {
      if (reflowRuns.get(runKey) !== run) return;
      if (current() && $('#reflow-assist').matches(':hover, :focus-within')) {
        setTimeout(compact, 400);
        return;
      }
      reflowRuns.delete(runKey);
      if (current()) renderReflowStatus();
    };
    setTimeout(compact, 3000);
  };
  try {
    // Tabs on the same origin share the cache and serialize requests for the same PDF.
    if (navigator.locks) await navigator.locks.request(runKey, { signal: controller.signal }, request);
    else await request();
  } catch {
    if (controller.signal.reason === 'cancelled') return;
    run.phase = 'failed';
    if (current()) renderReflowStatus();
  } finally {
    clearTimeout(timer);
    if (run.phase === 'working') {
      reflowRuns.delete(runKey);
      if (current()) renderReflowStatus();
    }
  }
}

async function upgradeParse(paper) {
  if (!paper.pdf || (paper.parseVersion || 1) >= PARSE_VERSION || paper._upgrading) return;
  paper._upgrading = true;
  const db = rawStore.currentDatabase();
  let doc = null;
  try {
    doc = await openPdf(new Uint8Array(paper.pdf));
    const pages = await extractPages(doc, () => {});
    const parsed = parseWithReflowGeometry(pages);
    const saved = await updateReaderPaper(paper.id, db, fresh => {
      if (fresh.parseVersion >= PARSE_VERSION) return;
      const raw = rawReflow(fresh);
      return {
        ...raw,
        outline: parsed.outline, sections: parsed.sections, references: parsed.references, stats: parsed.stats,
        keywords: raw.keywords?.length ? raw.keywords : parsed.keywords,
        abstract: trustedFront(raw).includes('abstract') ? raw.abstract : (parsed.abstract || raw.abstract || '').replace(/\s+/g, ' ').trim(),
        parseVersion: PARSE_VERSION, pdfFront: paperFront(parsed),
        assist: undefined, reflowOriginal: undefined, highlights: undefined,
      };
    });
    if (!saved || rawStore.currentDatabase() !== db) return;
    if (state.paper?.id === paper.id && (state.paper.parseVersion ?? 1) < PARSE_VERSION) {
      const anchor = state.view === 'flow' && flowReadingAnchor();
      Object.assign(state.paper, saved);
      renderReflowStatus();
      repaintReflow(anchor);
      toast(t('已用新版排版重新整理这篇论文的正文：段落分开，图片也排进来了。'));
    }
    void assistReflow(saved);
  } catch (e) {
    console.error('re-parse failed', e);
  } finally {
    delete paper._upgrading;
    if (doc && state.doc !== doc) doc.destroy().catch(() => {});
  }
}

const mathNodes = new WeakMap();
const restoredMathKey = id => 'marginalia.mathOriginal.' + id;
let restoredMath = new Set();
let formulaTimer, formulaCloseTimer, formulaAnchor, translationPopover;
let altOriginal = false;

function renderMathPart(part, key) {
  if (part.type === 'text') return part.value;
  const result = renderTex(part.tex, { display: part.display });
  if (!result.ok) return part.raw;
  const el = h('span', { class: 'm-math', dataset: { rawTex: part.tex, mathSrc: key ? 'llm' : 'metadata' },
    'aria-expanded': key ? 'false' : null, tabindex: key ? '0' : null, role: key ? 'button' : null,
    'aria-haspopup': key ? 'dialog' : null, 'aria-label': key ? t('公式原稿对照 · {0}', part.tex) : null });
  const rendered = h('span', { class: 'math-rendered' });
  rendered.innerHTML = result.html;
  el.append(rendered);
  if (key) el.append(h('span', { class: 'math-original' }, part.raw));
  mathNodes.set(el, { part, key });
  if (key) updateMathDisplay(el);
  return el;
}

function texElement(tag, attrs, value = '') {
  const parts = splitTex(value || '');
  const el = h(tag, attrs, parts.map(part => renderMathPart(part)));
  if (parts.some(part => part.type === 'math')) el.dataset.rawTex = value;
  return el;
}

function blockMathParts(block) {
  if (block.mathLatex) return [{ type: 'math', tex: block.mathLatex, raw: block.text, display: true }];
  return applyMathPatches(block.text || '', block.mathPatches);
}

function updateMathDisplay(el) {
  const { key } = mathNodes.get(el);
  const showOriginal = altOriginal || restoredMath.has(key);
  $('.math-original', el).hidden = !showOriginal;
  $('.math-rendered', el).hidden = showOriginal;
}

function refreshMathDisplay() {
  $$('#flow [data-math-src="llm"]').forEach(updateMathDisplay);
  flowController?.relayout();
  refreshReaderRanges();
}

function setAltOriginal(on) {
  if (altOriginal === on) return;
  altOriginal = on;
  refreshMathDisplay();
}

// The source and model strings use the same DOM parts, with different offsets for formulas.
function readerTextParts(block) {
  const parts = [];
  function read(node) {
    if (node.nodeType === Node.TEXT_NODE) {
      parts.push({ node, type: 'text', value: node.data });
    } else if (mathNodes.has(node)) {
      parts.push({ node, ...mathNodes.get(node).part });
    } else if (node.nodeType === Node.ELEMENT_NODE && !node.matches('.para-tools, .translation, .hl-badges, .num, button')) {
      node.childNodes.forEach(read);
    }
  }
  read(block);
  return parts;
}

function readerPlainOffset(block, node, offset) {
  let length = 0;
  const point = new Range();
  point.setStart(node, offset);
  point.collapse(true);
  for (const part of readerTextParts(block)) {
    if (part.node === node && part.type === 'text') return length + offset;
    if (part.node.contains(node)) return length;
    const boundary = new Range();
    boundary.selectNode(part.node);
    if (point.compareBoundaryPoints(Range.START_TO_START, boundary) <= 0) break;
    length += mathToPlain([part]).length;
  }
  return length;
}

function placeReaderPopover(popover, anchor) {
  const rect = anchor.getBoundingClientRect();
  const x = Math.max(8, Math.min(rect.left, innerWidth - popover.offsetWidth - 8));
  const below = rect.bottom + 8;
  const y = below + popover.offsetHeight <= innerHeight - 8
    ? below : Math.max(8, rect.top - popover.offsetHeight - 8);
  Object.assign(popover.style, { left: x + 'px', top: y + 'px' });
}

function hideFormula({ focus = false } = {}) {
  clearTimeout(formulaTimer);
  clearTimeout(formulaCloseTimer);
  $('#formula-pop')?.setAttribute('inert', '');
  if ($('#formula-pop')) showSurface($('#formula-pop'), false, { transform: 'translateY(-4px)' });
  if (focus) formulaAnchor?.focus({ preventScroll: true });
  formulaAnchor?.setAttribute('aria-expanded', 'false');
  formulaAnchor = null;
}

function showFormula(anchor, focus = false) {
  const info = mathNodes.get(anchor);
  if (!info?.key || !anchor.isConnected) return;
  clearTimeout(formulaCloseTimer);
  const popover = $('#formula-pop');
  formulaAnchor?.setAttribute('aria-expanded', 'false');
  formulaAnchor = anchor;
  anchor.setAttribute('aria-expanded', 'true');
  const { part, key } = info;
  const copy = h('button', { type: 'button', class: 'btn ghost sm', onclick: async () => {
    try { await navigator.clipboard.writeText(part.tex); copy.textContent = t('已复制'); }
    catch { toast(t('复制失败，请选中 LaTeX 源码后手动复制。')); }
  } }, t('复制 LaTeX'));
  const isOriginal = restoredMath.has(key);
  const storageKey = restoredMathKey(state.paper.id);
  const setOriginal = original => {
    let saved;
    try { saved = new Set(JSON.parse(localStorage.getItem(storageKey) || '[]')); }
    catch { saved = new Set(); }
    if (original) saved.add(key); else saved.delete(key);
    localStorage.setItem(storageKey, JSON.stringify([...saved]));
    if (state.paper && restoredMathKey(state.paper.id) === storageKey) {
      restoredMath = saved;
      refreshMathDisplay();
    }
  };
  popover.replaceChildren(h('h3', {}, t('公式原稿对照')),
    h('dl', {}, h('dt', {}, t('PDF 原文')), h('dd', {}, part.raw), h('dt', {}, t('LaTeX 源码')), h('dd', {}, h('code', {}, part.tex))),
    h('div', { class: 'row' }, copy,
      h('button', { type: 'button', class: 'btn ghost sm', onclick: () => {
        setOriginal(!isOriginal);
        hideFormula({ focus: true });
        if (!isOriginal) toast(t('已还原该公式为 PDF 原文'), { label: t('撤销'), run: () => setOriginal(false) });
      } }, isOriginal ? t('恢复公式排版') : t('还原为原文'))));
  showSurface(popover, true, { transform: 'translateY(-4px)' });
  placeReaderPopover(popover, anchor);
  if (focus) copy.focus({ preventScroll: true });
}

function bindReaderSurfaces() {
  const flow = $('#flow');
  const formula = h('div', { id: 'formula-pop', class: 'reader-pop', role: 'dialog',
    'aria-label': t('公式原稿对照'), hidden: true, inert: true });
  document.body.append(formula);
  const fromFormula = target => target?.closest?.('.m-math[data-math-src="llm"]');
  const deferClose = () => {
    clearTimeout(formulaCloseTimer);
    formulaCloseTimer = setTimeout(() => {
      if (!formula.contains(document.activeElement)) hideFormula();
    }, 240);
  };
  flow.addEventListener('pointerover', event => {
    const anchor = fromFormula(event.target);
    if (!anchor || anchor === fromFormula(event.relatedTarget) || event.pointerType === 'touch') return;
    clearTimeout(formulaTimer);
    clearTimeout(formulaCloseTimer);
    if (anchor !== formulaAnchor) formulaTimer = setTimeout(() => showFormula(anchor), 400);
  });
  flow.addEventListener('pointerout', event => {
    const anchor = fromFormula(event.target);
    if (!anchor || anchor === fromFormula(event.relatedTarget)) return;
    clearTimeout(formulaTimer);
    if (anchor === formulaAnchor) deferClose();
  });
  formula.addEventListener('pointerenter', () => clearTimeout(formulaCloseTimer));
  formula.addEventListener('pointerleave', deferClose);
  formula.addEventListener('focusout', event => {
    if (!formula.contains(event.relatedTarget)) deferClose();
  });
  flow.addEventListener('click', event => {
    const anchor = fromFormula(event.target);
    if (!anchor || !getSelection().isCollapsed) return;
    clearTimeout(formulaTimer);
    if (anchor === formulaAnchor && formula.contains(document.activeElement)) hideFormula({ focus: true });
    else showFormula(anchor, true);
  });
  flow.addEventListener('keydown', event => {
    const anchor = fromFormula(event.target);
    if (!anchor || !['Enter', ' '].includes(event.key)) return;
    event.preventDefault();
    showFormula(anchor, true);
  });
  document.addEventListener('pointerdown', event => {
    if (!formula.contains(event.target) && !fromFormula(event.target)) hideFormula();
    if (translationPopover && !translationPopover.el.contains(event.target) && !translationPopover.anchor.contains(event.target)) closeBookTranslation();
    if (!event.target.closest('.an-tools')) toggleHighlightFilter(false);
  });
  window.addEventListener('keydown', event => {
    if (event.key === 'Alt' && state.paper && state.view === 'flow' && !rv.open) setAltOriginal(true);
  });
  window.addEventListener('keyup', event => { if (event.key === 'Alt') setAltOriginal(false); });
  window.addEventListener('blur', () => setAltOriginal(false));
}

function renderFlow() {
  const p = displayedPaper();
  const art = $('#flow');
  destroyFlowLayout();
  hideFormula();
  closeBookTranslation();
  art.dataset.bookTitle = plainTex(p.title);
  const raw = rawReflow(state.paper);
  const rawIds = new Map();
  let rawSection, blockOffset;
  const records = reflowRecords(raw);
  for (const record of records) {
    if (record.section) {
      rawSection = record.section;
      blockOffset = 0;
    } else if (rawSection && record.code !== 'ref') {
      rawIds.set(rawSection.blocks[blockOffset++], record.id);
    }
  }
  const abstractId = records.find(record => record.code === 'ab')?.id;
  const kids = [
    texElement('h1', { class: 'm-title' }, p.title),
    p.authors ? h('p', { class: 'm-authors' }, p.authors) : null,
    h('div', { class: 'm-disc', id: 'flow-disc', lang: 'zh-CN' }, discChips(p)),
  ];
  if (p.abstract) {
    const sourceIds = p.abstractSourceBlockIds;
    const dataset = { sec: 'abstract', bid: sourceIds?.[0] ?? abstractId };
    if (sourceIds?.length) dataset.sourceBids = sourceIds.join(' ');
    if (!dataset.bid) delete dataset.bid;
    kids.push(h('div', { class: 'm-abstract', id: 'abstract' },
      h('h2', {}, 'ABSTRACT'),
      texElement('p', { class: 'para-abs', dataset }, p.abstract),
      p.keywords?.length ? h('p', { class: 'm-kw' }, h('i', {}, 'Keywords: '), p.keywords.join(' · ')) : null));
  }
  for (const s of p.sections || []) {
    const tag = s.level === 1 ? 'h2' : s.level === 2 ? 'h3' : 'h4';
    const heading = texElement(tag, { class: 'sec', dataset: /^b\d+$/.test(s.id) ? { bid: s.id, sec: s.id } : null }, s.title);
    if (s.number) heading.prepend(h('span', { class: 'num' }, s.number));
    const sec = h('section', { id: `sec-${s.id}`, dataset: { sec: s.id } }, heading);
    for (const b of s.blocks) {
      const bid = b.id || rawIds.get(b);
      const dataset = { sec: s.id, ...(bid ? { bid } : {}) };
      if (b.sourceBlockIds) dataset.sourceBids = b.sourceBlockIds.join(' ');
      const content = blockMathParts(b).map((part, index) => renderMathPart(part,
        part.type === 'math' ? JSON.stringify([bid, index, part.raw, part.tex]) : null));
      if (b.type === 'figure' && b.figure) {
        const figure = figureBlock(b.figure);
        Object.assign(figure.dataset, dataset);
        sec.append(figure);
      }
      else if (b.type === 'caption') sec.append(h('p', { class: 'caption' + (b.figureId ? ' fig-caption' : ''),
        id: b.figureId ? `cap-${b.figureId}` : null, dataset }, content));
      else if (b.type === 'equation' || b.mathLatex) sec.append(h('div', { class: 'equation', dataset }, content));
      else sec.append(h('p', { class: 'para', dataset },
        h('span', { class: 'para-tools' }, h('button', { title: t('翻译这一段'), 'aria-label': t('翻译这一段'), onclick: translatePara }, t('译'))),
        content));
    }
    kids.push(sec);
  }
  if (p.references?.length) {
    const refs = h('div', { class: 'refs collapsed', id: 'refs' }, h('h2', {}, 'References'),
      h('ol', {}, p.references.map((r, index) => h('li', { id: 'ref-' + (index + 1) }, r))));
    if (p.references.length > 8) refs.append(h('button', { class: 'btn link', onclick: e => { refs.classList.toggle('collapsed'); e.target.textContent = refs.classList.contains('collapsed') ? t('展开全部 {0} 条参考文献', p.references.length) : t('收起参考文献'); } }, t('展开全部 {0} 条参考文献', p.references.length)));
    kids.push(refs);
  }
  if (!p.sections?.length && !p.abstract) kids.push(h('div', { class: 'pane-empty', lang: 'zh-CN' },
    h('p', {}, t('没有提取到正文文字。可能是扫描件，可以切换到原版 PDF 浏览。')),
    h('button', { class: 'btn ghost', onclick: () => setView('pdf') }, t('切换原版 PDF'))));
  art.replaceChildren(...kids);
  hydrateFigures(state.paper, p.sections);
  indexReaderHighlights();
  refreshReaderRanges();
  if (!art.hidden && state.view === 'flow') mountFlowLayout();
}

const llmTimeoutSeconds = 25;
function startLlmTimeout(ctl) {
  return setTimeout(() => ctl.abort('timeout'), llmTimeoutSeconds * 1000);
}

function llmIssue(error, ctl, retry, fallback, timeoutSeconds = llmTimeoutSeconds) {
  if (ctl.signal.reason === 'timeout') {
    return { msg: t('接口等待超时（已超过 {0} 秒）。请确认网络通畅或本地服务正在运行，然后重试。', timeoutSeconds), action: [t('重试'), retry] };
  }
  const action = error.status === 401 || error.status === 403 ? [t('打开 API 设置'), openSettings]
    : [error.raw !== undefined ? t('重新解析') : t('重试'), retry];
  return { msg: error instanceof llm.LlmError ? error.message : fallback, raw: error.raw, action };
}

function renderIssue({ msg, raw, action }) {
  return h('div', { class: 'err', role: 'alert' }, h('p', {}, msg),
    raw !== undefined ? h('pre', { class: 'raw', tabindex: '0', 'aria-label': t('模型原始回复') }, raw || t('（原始回复为空）')) : null,
    action ? h('button', { type: 'button', class: 'btn ghost sm', onclick: action[1] }, action[0]) : null);
}

function translatePara(e) {
  const p = e.currentTarget.closest('p.para');
  if (flowController?.mode === 'book') {
    if (translationPopover?.block === p) closeBookTranslation({ focus: true });
    else runTranslation(p, e.currentTarget);
    return;
  }
  const next = p.nextElementSibling;
  if (!next?.classList.contains('translation')) { runTranslation(p); return; }
  if (next.inert) { next.remove(); runTranslation(p); return; }
  state.translations.get(p)?.abort();
  next.inert = true;
  motion(next, [{ opacity: 1, gridTemplateRows: '1fr' }, { opacity: 0, gridTemplateRows: '0fr' }],
    { duration: 180, easing: outEase }).then(() => next.remove());
}

function closeBookTranslation({ focus = false } = {}) {
  if (!translationPopover) return;
  const { el, block, anchor } = translationPopover;
  translationPopover = null;
  state.translations.get(block)?.abort();
  showSurface(el, false, { transform: 'translateY(-4px)' });
  setTimeout(() => el.remove(), 150);
  if (focus) anchor.focus({ preventScroll: true });
}

async function runTranslation(p, anchor = null) {
  const text = mathToPlain(readerTextParts(p));
  const box = h('div', { class: 'translation-body' });
  const fold = anchor ? h('div', { class: 'reader-pop book-translation', role: 'dialog',
    'aria-label': t('段落译文'), hidden: true, lang: 'zh-CN' },
    h('div', { class: 'row' }, h('h3', {}, t('段落译文')),
      h('button', { type: 'button', class: 'btn ghost sm', onclick: () => closeBookTranslation({ focus: true }) }, t('关闭'))), box)
    : h('div', { class: 'translation', lang: 'zh-CN' }, h('div', { class: 'translation-clip' }, box));
  const retry = () => { fold.remove(); runTranslation(p, anchor); };
  const position = () => { if (anchor && fold.isConnected) placeReaderPopover(fold, anchor); };
  if (anchor) {
    closeBookTranslation();
    translationPopover = { el: fold, block: p, anchor };
    document.body.append(fold);
    showSurface(fold, true, { transform: 'translateY(-4px)' });
    $('button', fold).focus({ preventScroll: true });
  } else {
    p.after(fold);
    motion(fold, [{ opacity: 0, gridTemplateRows: '0fr' }, { opacity: 1, gridTemplateRows: '1fr' }],
      { duration: 240, easing: revealEase });
  }
  if (!llm.hasKey()) {
    box.append(renderIssue({ msg: t('尚未配置 API Key。请打开「API 设置」填写密钥，再重试翻译。'), action: [t('打开 API 设置'), openSettings] }),
      h('button', { class: 'btn ghost sm', onclick: retry }, t('重试')));
    position();
    return;
  }
  const ctl = new AbortController();
  state.translations.set(p, ctl);
  const label = h('span', {}, t('正在翻译这一段…'));
  box.append(h('p', { class: 'status-line' }, label,
    h('button', { class: 'btn link', onclick: () => {
      ctl.abort();
      box.replaceChildren(renderIssue({ msg: t('已取消翻译。'), action: [t('重试'), retry] }));
    } }, t('取消'))));
  position();
  const timer = setTimeout(() => { label.textContent = t('正在翻译这一段… 已等待 10 秒'); position(); }, 10000);
  const timeout = startLlmTimeout(ctl);
  try {
    const translation = await llm.translateParagraph(text, { paper: displayedPaper(), signal: ctl.signal });
    ctl.signal.throwIfAborted();
    box.textContent = translation;
  } catch (err) {
    if (ctl.signal.aborted && ctl.signal.reason !== 'timeout') return;
    box.replaceChildren(renderIssue(llmIssue(err, ctl, retry, t('翻译失败。请检查网络和 API 设置后重试。'))));
  } finally {
    clearTimeout(timer);
    clearTimeout(timeout);
    position();
    if (state.translations.get(p) === ctl) state.translations.delete(p);
  }
}

// TOC
function renderToc() {
  const p = displayedPaper();
  const list = $('#toc-list');
  const active = $('a.active', list)?.dataset.target;
  const indicator = $('.motion-indicator', list);
  if (!p) { list.replaceChildren(h('p', { class: 'toc-empty' }, t('导入论文后，这里会列出章节。'))); $('#toc-meta').replaceChildren(); return; }
  $('#toc-meta').replaceChildren(...discChips(p));
  const counts = {};
  for (const word of state.vocab.values()) {
    if (word.paperId !== p.id) continue;
    const sectionId = findSectionOf(word.context) || word.sectionId;
    if (sectionId) counts[sectionId] = (counts[sectionId] || 0) + 1;
  }
  // level-1 sections show the total of their subsections
  const agg = {}; let cur = null;
  for (const o of p.outline || []) { if (o.level === 1) cur = o.id; if (cur) agg[cur] = (agg[cur] || 0) + (counts[o.id] || 0); }
  const items = [];
  if (p.abstract) items.push(h('a', { href: '#abstract', class: 'l1', dataset: { target: 'abstract' } }, h('span', { class: 'num' }, ''), h('span', { class: 't' }, 'Abstract'), counts.abstract ? h('span', { class: 'wc', title: t('本节收藏的词') }, `· ${counts.abstract}`) : null));
  for (const o of p.outline || []) {
    const n = o.level === 1 ? agg[o.id] : counts[o.id];
    items.push(h('a', { href: `#sec-${o.id}`, class: `l${o.level}`, dataset: { target: `sec-${o.id}` } },
      h('span', { class: 'num' }, o.number || ''), texElement('span', { class: 't' }, o.title), n ? h('span', { class: 'wc', title: t('本节收藏的词') }, `· ${n}`) : null));
  }
  if (p.references?.length) items.push(h('a', { href: '#refs', class: 'l1', dataset: { target: 'refs' } }, h('span', { class: 'num' }, ''), h('span', { class: 't' }, 'References'), h('span', { class: 'wc', style: 'color:var(--muted)' }, p.references.length)));
  if (!(p.outline || []).length) items.push(h('div', { class: 'toc-empty' }, h('p', {}, t('未能自动提取目录。这篇 PDF 缺少标准章节标题，正文仍可正常阅读与划词。')), h('button', { class: 'btn link', onclick: () => { closeDialog($('#dlg-toc')); setView('pdf'); } }, t('切换原版 PDF 查看'))));
  list.replaceChildren(indicator || document.createTextNode(''), ...items);
  updateSpotlightToc();
  if (active) {
    const link = items.find(item => item.dataset.target === active);
    link?.classList.add('active');
    slideIndicator(list, link);
  }
  list.onclick = e => {
    const a = e.target.closest('a'); if (!a) return;
    e.preventDefault();
    const drawer = $('#dlg-toc');
    const fromDrawer = drawer.open;
    if (fromDrawer) closeDialog(drawer).then(() => { if (!drawer.open) $('#reader').focus({ preventScroll: true }); });
    if (state.view !== 'flow') setView('flow');
    jumpToReadingBlock(document.getElementById(a.dataset.target));
  };
}

let sectionObserver;
function observeSections() {
  sectionObserver?.disconnect();
  if (state.view !== 'flow' || $('#flow').hidden || flowController?.mode === 'book') return;
  const links = () => $$('#toc-list a');
  sectionObserver = new IntersectionObserver(entries => {
    for (const en of entries) if (en.isIntersecting) {
      const id = en.target.closest('section[id], #abstract, #refs')?.id;
      const all = links();
      const active = all.find(a => a.dataset.target === id);
      all.forEach(a => a.classList.toggle('active', a === active));
      slideIndicator($('#toc-list'), active);
    }
  }, { root: mobileReader() ? null : $('#reader'), rootMargin: '0px 0px -75% 0px' });
  $$('#flow section, #abstract, #refs').forEach(section => {
    const target = flowController?.mode === 'masonry' ? readingDestination(section) : section;
    if (target) sectionObserver.observe(target);
  });
}

// ---------- views ----------
async function setView(v, { page = false, animated = true } = {}) {
  const previous = state.view;
  if (v === 'pdf' && previous === 'flow') {
    flushProgress();
    destroyFlowLayout();
    clearHighlightRanges();
  }
  hideFormula();
  closeBookTranslation();
  toggleHighlightFilter(false);
  if (v === 'flow') stopPdfFetch();
  state.view = v;
  clearTimeout(clickLookupTimer);
  $$('#view-seg button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.view === v)));
  clearInk(true);
  const next = v === 'flow' ? $('#flow') : $('#pdfview');
  if (page) showPage(next, { animated });
  // Book pagination measures horizontal offsets in layout pixels during the view transition.
  else swapPanels(currentPage(), next, { kind: v === 'flow' && flowMode === 'book' ? 'segment' : 'view' });
  const seg = $('#view-seg');
  slideIndicator(seg, $('[aria-selected="true"]', seg));
  $('#flow-zoom').hidden = v !== 'flow' || !state.paper;
  $('#reader-tools').hidden = !state.paper;
  zoomWheelAcc = 0;
  $('#reader').classList.toggle('pdf-mode', v === 'pdf');
  if (v === 'flow' && state.paper) {
    if (!flowController) mountFlowLayout();
    if (page || previous === 'pdf') restorePosition(state.paper);
  }
  await syncPdfView();
}

const zoomModes = {
  pdf: {
    key: 'marginalia.pdfZoom',
    steps: [0.5, 0.67, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3],
    label: t('PDF 缩放'),
    reset: t('适合宽度'),
  },
  flow: {
    key: 'marginalia.flowZoom',
    steps: [0.8, 0.9, 1, 1.1, 1.2, 1.35, 1.5, 1.75, 2],
    label: t('重排正文缩放'),
    reset: t('默认大小'),
  },
};
const clampPdfScale = scale => Math.max(0.25, Math.min(4.5, scale));
const pdfZoom = zoomModes.pdf;
pdfZoom.value = Math.max(pdfZoom.steps[0], Math.min(pdfZoom.steps.at(-1), Number(localStorage.getItem(pdfZoom.key)) || 1));
const flowZoom = zoomModes.flow;
const savedFlowZoom = Number(localStorage.getItem(flowZoom.key));
flowZoom.value = flowZoom.steps.includes(savedFlowZoom) ? savedFlowZoom : 1;

let pdfView;
let pdfResizeTimer;
let zoomWheelAcc = 0, zoomWheelAt = 0;

function createZoomBar(mode) {
  const zoom = zoomModes[mode];
  const button = (text, onclick, label, className = '') =>
    h('button', { type: 'button', class: `btn ghost sm ${className}`, 'aria-label': label, onclick }, text);
  const reset = () => setReadingZoom(mode, 1);
  const bar = h('div', { class: 'pdf-zoom', role: 'group', 'aria-label': zoom.label },
    button('−', () => stepReadingZoom(mode, -1), t('缩小')),
    button('', reset, null, 'pdf-zoom-value'),
    button('+', () => stepReadingZoom(mode, 1), t('放大')),
    button(zoom.reset, reset));
  updateZoomBar(bar, mode);
  return bar;
}

function updateZoomBar(bar, mode) {
  const { value, steps, reset } = zoomModes[mode];
  const [out, percent, zoomIn] = bar.children;
  out.disabled = value <= steps[0];
  const pct = Math.round(value * 100);
  percent.textContent = `${pct}%`;
  percent.setAttribute('aria-label', t('当前缩放 {0}%，点击恢复{1}', pct, reset));
  percent.title = t('恢复{0}', reset);
  zoomIn.disabled = value >= steps.at(-1);
}

function stepReadingZoom(mode, direction) {
  const { value, steps } = zoomModes[mode];
  const next = direction > 0 ? steps.find(zoom => zoom > value) : steps.findLast(zoom => zoom < value);
  if (next !== undefined) setReadingZoom(mode, next);
}

const flowModes = { continuous: t('连续'), masonry: t('瀑布'), book: t('翻书') };
const flowModeKey = 'marginalia.flowMode';
const flowAnchorKey = paper => 'marginalia.flowAnchor.' + paper.id;
const bookHintKey = 'marginalia.bookHintSeen';
const savedFlowMode = localStorage.getItem(flowModeKey);
let flowMode = Object.hasOwn(flowModes, savedFlowMode) ? savedFlowMode : 'continuous';
let flowController, flowPageFrame, readerSearch, lastBookPage;
const readingBlocks = () => $$('#flow :is(h1, h2, h3, h4, p, .equation, .m-figure, .refs li)')
  .filter(block => !block.closest('.book-page-slice, .translation, .book-footer, .flow-empty'));

function destroyFlowLayout() {
  cancelAnimationFrame(flowPageFrame);
  flowController?.destroy();
  flowController = null;
  lastBookPage = null;
  closeReaderSearch();
}

function refreshReaderRanges() {
  markSavedWords();
  refreshHighlightRanges();
}

function onBookPageChange({ page }) {
  if (lastBookPage !== page) {
    closeBookTranslation();
    hideFormula();
    clearInk(true);
  }
  lastBookPage = page;
  cancelAnimationFrame(flowPageFrame);
  flowPageFrame = requestAnimationFrame(() => {
    if (flowController?.mode !== 'book' || $('#flow').hidden) return;
    const anchor = flowReadingAnchor()?.block;
    const section = anchor?.closest('section[id], #abstract, #refs');
    const link = $$('#toc-list a').find(link => link.dataset.target === section?.id);
    $$('#toc-list a.active').forEach(item => item.classList.remove('active'));
    link?.classList.add('active');
    slideIndicator($('#toc-list'), link);
    refreshReaderRanges();
    drawSpotlightLine();
    trackProgress();
  });
}

function mountFlowLayout(anchor) {
  updateFlowModeControls();
  flowController = setFlowMode($('#flow'), flowMode, { anchor, onPageChange: flowMode === 'book' ? onBookPageChange : undefined });
  refreshReaderRanges();
  observeSections();
  const hint = $('#flow .book-hint');
  if (hint && flowController.pageInfo().pages > 1) {
    if (localStorage.getItem(bookHintKey)) hint.hidden = true;
    else {
      localStorage.setItem(bookHintKey, '1');
      showSurface(hint, true, { transform: 'none' });
      setTimeout(() => showSurface(hint, false, { transform: 'none' }), 5500);
    }
  }
}

function readingDestination(target) {
  if (!target) return null;
  if (target.matches('section, #abstract, #refs')) return target.querySelector('.sec, h2, h3, h4, [data-bid]') || target;
  return target;
}

function jumpToReadingBlock(target, range = null, fragment = 0) {
  target = readingDestination(target);
  if (!target || !$('#flow').contains(target)) return;
  if (flowController?.mode === 'book') {
    const rect = range?.getClientRects()[0] || (fragment > 0 ? target.getClientRects()[fragment] : null);
    if (!rect) {
      setFlowMode($('#flow'), 'book', { anchor: target });
      return;
    }
    const track = $('.book-track', $('#flow'));
    const style = getComputedStyle(track);
    const pitch = parseFloat(style.columnWidth) + parseFloat(style.columnGap);
    const viewport = track.parentElement;
    const bounds = viewport.getBoundingClientRect();
    const scale = bounds.width / viewport.clientWidth;
    const { page } = flowController.pageInfo();
    if (pitch > 0 && scale > 0) flowController.goTo(page + Math.floor(((rect.left - bounds.left) / scale + 1) / pitch));
    else setFlowMode($('#flow'), 'book', { anchor: target });
  } else {
    const { scroller } = readingScroll();
    const top = Math.max(0, $('#reader-tools').getBoundingClientRect().bottom);
    scroller.scrollBy({ top: target.getBoundingClientRect().top - top - 24, behavior: 'instant' });
  }
}

function scrollToFlowAnchor({ block, fraction = 0, inset = 24 }) {
  const { scroller } = readingScroll();
  const rect = block.getBoundingClientRect();
  const top = Math.max(0, $('#reader-tools').getBoundingClientRect().bottom);
  scroller.scrollBy({ top: rect.top + fraction * rect.height - top - inset, behavior: 'instant' });
}

function storedFlowAnchor(paper) {
  try {
    const locator = JSON.parse(localStorage.getItem(flowAnchorKey(paper)));
    const bid = locator?.bid;
    const id = typeof locator === 'string' ? locator : locator?.id;
    const block = (bid && readingBlocks().find(block => hasBlockId(block, bid))) || (id && document.getElementById(id));
    if (block) return { block: readingDestination(block), fragment: locator?.fragment, fraction: locator?.fraction, inset: locator?.inset };
  } catch { /* An older reader may only have a fractional position. */ }
  return null;
}

function changeFlowMode(mode) {
  if (mode === flowMode || !state.paper || state.view !== 'flow') return;
  const anchor = flowReadingAnchor();
  closeBookTranslation();
  hideFormula();
  closeReaderSearch();
  flowMode = mode;
  if (mode === 'book') {
    $$('#flow .translation').forEach(fold => {
      state.translations.get(fold.previousElementSibling)?.abort();
      fold.remove();
    });
  }
  localStorage.setItem(flowModeKey, mode);
  mountFlowLayout(anchor?.block);
  if (anchor && mode !== 'book') scrollToFlowAnchor(anchor);
  if (highlightState.focus) drawSpotlightLine();
  trackProgress();
}

function updateFlowModeControls() {
  $$('#flow-mode-seg button').forEach(button => {
    const selected = button.dataset.mode === flowMode;
    button.setAttribute('aria-selected', String(selected));
    button.tabIndex = selected ? 0 : -1;
  });
  slideIndicator($('#flow-mode-seg'), $('#flow-mode-seg [aria-selected="true"]'));
  $('#btn-find-book').hidden = flowMode !== 'book';
}

function closeReaderSearch() {
  if (!readerSearch) return;
  readerSearch = null;
  CSS.highlights?.delete('book-find');
  showSurface($('#book-find'), false, { transform: 'translateY(-4px)' });
}

function openReaderSearch() {
  const pop = $('#book-find');
  if (readerSearch) { $('input', pop).focus(); return; }
  const input = h('input', { class: 'input', type: 'search', placeholder: t('查找正文'), 'aria-label': t('查找正文') });
  const status = h('span', { role: 'status', class: 'hint' });
  const search = readerSearch = { index: -1, hits: [] };
  function move(step) {
    const count = search.hits.length;
    if (!count) { status.textContent = input.value.trim() ? t('未找到匹配') : ''; return; }
    search.index = (search.index + step + count) % count;
    const { block, range } = search.hits[search.index];
    jumpToReadingBlock(block, range);
    if (range && window.Highlight) CSS.highlights?.set('book-find', new Highlight(range));
    status.textContent = (search.index + 1) + ' / ' + count;
  }
  input.oninput = () => {
    CSS.highlights?.delete('book-find');
    const query = input.value.trim().toLowerCase();
    search.hits = [];
    search.index = -1;
    if (query) {
      const pattern = new RegExp(escRe(query), 'giu');
      for (const block of readingBlocks()) {
        const parts = readerTextParts(block);
        for (const match of sourceText(parts).matchAll(pattern)) {
          search.hits.push({ block, range: sourceRange(parts, match.index, match.index + match[0].length) });
        }
      }
    }
    move(1);
  };
  input.onkeydown = event => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    move(event.shiftKey ? -1 : 1);
  };
  const close = () => { closeReaderSearch(); $('#btn-find-book').focus(); };
  pop.replaceChildren(input, h('button', { type: 'button', class: 'btn ghost sm', 'aria-label': t('上一处'), onclick: () => move(-1) }, '↑'),
    h('button', { type: 'button', class: 'btn ghost sm', 'aria-label': t('下一处'), onclick: () => move(1) }, '↓'),
    h('button', { type: 'button', class: 'btn ghost sm', onclick: close }, t('关闭')), status);
  showSurface(pop, true, { transform: 'translateY(-4px)' });
  input.focus();
}

function flowReadingAnchor() {
  const { scroller } = readingScroll();
  if (flowController?.mode === 'book') {
    const viewport = $('.book-viewport', $('#flow')).getBoundingClientRect();
    for (const block of readingBlocks()) {
      const rects = Array.from(block.getClientRects());
      const fragment = rects.findIndex(rect => rect.height && rect.right > viewport.left + 1 && rect.left < viewport.right - 1);
      if (fragment >= 0) return { scroller, block, inset: 0, fraction: fragment / rects.length, fragment };
    }
    return null;
  }
  if (scroller.scrollTop <= 0) return null;
  const top = Math.max(0, $('#reader-tools').getBoundingClientRect().bottom);
  const blocks = readingBlocks();
  for (const block of blocks) {
    const rect = block.getBoundingClientRect();
    if (!rect.height || rect.bottom <= top) continue;
    return { scroller, block, inset: Math.max(0, rect.top - top), fraction: Math.max(0, (top - rect.top) / rect.height) };
  }
  return null;
}

function setReadingZoom(mode, value) {
  const zoom = zoomModes[mode];
  if (zoom.value === value) return;
  const anchor = mode === 'flow' ? flowReadingAnchor() : null;
  zoom.value = value;
  localStorage.setItem(zoom.key, String(value));
  clearInk(true);
  if (mode === 'flow') {
    $('#flow').style.setProperty('--reading-scale', value);
    updateZoomBar(flowZoomBar, mode);
    flowController?.relayout();
    if (anchor && flowController?.mode !== 'book') {
      const { scroller, block, inset, fraction } = anchor;
      const rect = block.getBoundingClientRect();
      const top = Math.max(0, $('#reader-tools').getBoundingClientRect().bottom);
      scroller.scrollTo({ top: scroller.scrollTop + rect.top + fraction * rect.height - top - inset, behavior: 'instant' });
    }
    refreshReaderRanges();
    if (highlightState.focus) drawSpotlightLine();
  } else if (pdfView?.pages?.isConnected) {
    updateZoomBar(pdfView.bar, mode);
    layoutPdfView(pdfView, 150);
  }
}

const flowZoomBar = createZoomBar('flow');
flowZoomBar.append(h('div', { id: 'reflow-assist', hidden: '' }));
const flowSeg = h('div', { id: 'flow-mode-seg', class: 'seg', role: 'tablist', 'aria-label': t('阅读版式') },
  Object.entries(flowModes).map(([mode, label]) => h('button', { type: 'button', role: 'tab', 'aria-controls': 'flow',
    dataset: { mode }, onclick: event => {
      changeFlowMode(mode);
      if (mode === 'book' && event.detail) {
        event.currentTarget.blur();
        $('#flow').focus({ preventScroll: true });
      }
    } }, label)));
flowSeg.onkeydown = event => {
  const buttons = $$('button', flowSeg);
  const index = buttons.indexOf(event.target);
  if (index === -1 || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
  event.preventDefault();
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
    : (index + (event.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length;
  changeFlowMode(buttons[next].dataset.mode);
  buttons[next].focus();
};
const bookFind = h('div', { class: 'book-find-wrap' },
  h('button', { id: 'btn-find-book', type: 'button', class: 'btn ghost sm', onclick: openReaderSearch }, t('查找')),
  h('div', { id: 'book-find', class: 'an-filter', role: 'search', hidden: true, inert: true }));
$('#flow-zoom').append(flowZoomBar, flowSeg, bookFind);
updateFlowModeControls();
$('#flow').style.setProperty('--reading-scale', flowZoom.value);

// Touchpad pinches arrive as many small ctrl+wheel events. Accumulate them before zooming.
function onReadingZoomShortcut(event) {
  if (!(event.ctrlKey || event.metaKey) || event.altKey || !state.paper) return;
  if ($('dialog[open]') || !$('#review').hidden) return;
  const mode = state.view;
  let direction;
  if (event.type === 'wheel') {
    const now = performance.now();
    if (now - zoomWheelAt > 300) zoomWheelAcc = 0;
    zoomWheelAt = now;
    const unit = event.deltaMode;
    zoomWheelAcc += event.deltaY * (unit === 1 ? 30 : unit === 2 ? innerHeight : 1);
    event.preventDefault();
    event.stopPropagation();
    const step = isMacUA() ? PINCH_STEP.mac : PINCH_STEP.other;
    if (Math.abs(zoomWheelAcc) < step) return;
    direction = -Math.sign(zoomWheelAcc);
    zoomWheelAcc = 0;
  } else {
    direction = ({ '=': 1, '+': 1, '-': -1, '0': 0 })[event.key];
    if (direction === undefined) return;
    event.preventDefault();
    event.stopPropagation();
  }
  if (direction === 0) setReadingZoom(mode, 1);
  else stepReadingZoom(mode, direction);
}

window.addEventListener('keydown', onReadingZoomShortcut, { capture: true });
window.addEventListener('wheel', onReadingZoomShortcut, { capture: true, passive: false });
window.addEventListener('resize', () => {
  clearTimeout(pdfResizeTimer);
  pdfResizeTimer = setTimeout(() => {
    if (pdfView?.pages?.isConnected) layoutPdfView(pdfView);
  }, 200);
});
$('#pdfview').addEventListener('scroll', () => clearInk(false), { passive: true });

function syncPdfView() {
  if (pdfView && pdfView.paper !== state.paper) {
    releasePdfView(pdfView);
    pdfView = null;
  }
  if (state.view !== 'pdf' || !state.paper) {
    // A hidden PDF view keeps no page bitmaps; they are redrawn when the view comes back.
    pdfView?.slots?.forEach(releasePdfPage);
    return;
  }
  if (!pdfView || !$('#pdfview').childElementCount) return renderPdfView();
  if (pdfView?.pages?.isConnected) {
    layoutPdfView(pdfView);
    renderNearbyPdfPages(pdfView);
  }
}

// Each rendered page is a canvas of width x height x dpr² x 4 bytes (about 8 MB for a letter page at 1.4x on a
// 1.5x screen). Pages far from the viewport give their bitmap back; the slot keeps its size so scrolling is stable.
function releasePdfPage(slot) {
  if (!slot?.content) return;
  for (const canvas of slot.content.querySelectorAll('canvas')) canvas.width = canvas.height = 0;
  slot.content = null;
  slot.renderedScale = 0;
  slot.requestedRevision = null;
  slot.holder.replaceChildren();
}
function releasePdfView(view) {
  view.observer?.disconnect();
  view.keeper?.disconnect();
  clearTimeout(view.renderTimer);
  view.slots?.forEach(releasePdfPage);
}
async function renderPdfView() {
  const paper = state.paper;
  if (!paper || state.view !== 'pdf') return;
  const box = $('#pdfview');
  if (pdfView) releasePdfView(pdfView);
  const view = pdfView = { paper, box, scale: 0, revision: 0, nearby: new Set() };
  if (!paper.pdf && !state.doc && !(await fetchMissingPdf(paper, box))) return;
  const isCurrent = () => pdfView === view && state.paper === paper;
  if (!isCurrent() || state.view !== 'pdf') return;
  box.replaceChildren(h('p', { class: 'pdf-loading' }, t('正在打开原版 PDF…')));
  try {
    const doc = state.doc || await openPdf(new Uint8Array(paper.pdf));
    if (!isCurrent()) { if (doc !== state.doc) await doc.destroy(); return; }
    view.doc = state.doc = doc;
    view.slots = await Promise.all(Array.from({ length: doc.numPages }, async (_, index) => {
      const n = index + 1;
      const page = await doc.getPage(n);
      const { width, height } = page.getViewport({ scale: 1 });
      return { n, width, height, holder: h('div', { class: 'pdf-page-slot', dataset: { n } }) };
    }));
    if (!isCurrent()) return;
    view.bar = createZoomBar('pdf');
    view.pages = h('div', { class: 'pdf-pages' }, view.slots.map(slot => slot.holder));
    box.replaceChildren(h('div', { class: 'pdf-document' }, view.bar, view.pages));
    layoutPdfView(view);
    view.observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        const slot = view.slots[Number(entry.target.dataset.n) - 1];
        if (entry.isIntersecting) view.nearby.add(slot);
        else view.nearby.delete(slot);
      }
      renderNearbyPdfPages(view);
    }, { root: box, rootMargin: '600px 0px' });
    view.keeper = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) releasePdfPage(view.slots[Number(entry.target.dataset.n) - 1]);
      }
    }, { root: box, rootMargin: '2400px 0px' });
    for (const slot of view.slots) {
      view.observer.observe(slot.holder);
      view.keeper.observe(slot.holder);
    }
  } catch (e) {
    if (!isCurrent()) return;
    releasePdfView(view);
    view.doc?.destroy().catch(console.error);
    if (state.doc === view.doc) state.doc = null;
    console.error(e);
    box.replaceChildren(h('div', { class: 'pdf-loading' },
      renderIssue({ msg: t('无法打开原版 PDF。可以重试，或切换到重排正文继续阅读。'), action: [t('重试'), renderPdfView] }),
      h('button', { class: 'btn ghost sm', onclick: () => setView('flow') }, t('切换重排正文'))));
  }
}

function pdfViewportCenter(view) {
  const { left, top } = view.box.getBoundingClientRect();
  return {
    x: left + view.box.clientWidth / 2,
    y: top + (view.box.clientHeight + view.bar.offsetHeight) / 2,
  };
}

function layoutPdfView(view, renderDelay = 0) {
  const { box, pages, slots } = view;
  if (state.view !== 'pdf' || !box.clientWidth) return;
  const padding = parseFloat(getComputedStyle(pages).paddingInlineStart);
  const fitScale = Math.min(1.5, (box.clientWidth - 2 * padding - 2) / slots[0].width);
  const scale = clampPdfScale(fitScale * pdfZoom.value);
  if (scale === view.scale) return;

  const center = pdfViewportCenter(view);
  const anchor = view.scale && (slots.find(slot => slot.holder.getBoundingClientRect().bottom >= center.y) || slots.at(-1));
  const bounds = anchor && anchor.holder.getBoundingClientRect();
  const ratioX = bounds && Math.max(0, Math.min(1, (center.x - bounds.left) / bounds.width));
  const ratioY = bounds && Math.max(0, Math.min(1, (center.y - bounds.top) / bounds.height));
  view.scale = scale;
  view.revision++;
  for (const slot of slots) {
    slot.holder.style.width = `${slot.width * scale}px`;
    slot.holder.style.height = `${slot.height * scale}px`;
    if (slot.content) slot.content.style.transform = `scale(${scale / slot.renderedScale})`;
    slot.error?.remove();
  }

  if (anchor) {
    const nextCenter = pdfViewportCenter(view);
    const next = anchor.holder.getBoundingClientRect();
    box.scrollBy({
      left: next.left + next.width * ratioX - nextCenter.x,
      top: next.top + next.height * ratioY - nextCenter.y,
      behavior: 'instant',
    });
    const selection = getSelection();
    if (box.contains(selection.anchorNode)) selection.removeAllRanges();
    clearInk(true);
  }

  clearTimeout(view.renderTimer);
  view.renderTimer = setTimeout(() => {
    view.renderTimer = 0;
    renderNearbyPdfPages(view);
  }, renderDelay);
}

function renderNearbyPdfPages(view) {
  if (view !== pdfView || !view.pages.isConnected || state.view !== 'pdf' || !view.scale || view.renderTimer) return;
  for (const slot of view.nearby) renderPdfPage(view, slot);
}

async function renderPdfPage(view, slot) {
  const { scale, revision, doc } = view;
  if (slot.renderedScale === scale || slot.requestedRevision === revision) return;
  slot.requestedRevision = revision;
  const { holder, n } = slot;
  const tmp = document.createElement('div');
  const isCurrent = () => view === pdfView && holder.isConnected && view.revision === revision;
  slot.error?.remove();
  if (!slot.content) holder.replaceChildren(h('p', { class: 'hint' }, t('正在渲染第 {0} 页…', n)));
  try {
    const content = await renderPage(doc, n, tmp, scale);
    if (!isCurrent()) return;
    slot.content = content;
    slot.renderedScale = scale;
    holder.replaceChildren(content);
  } catch (e) {
    if (!isCurrent()) return;
    console.error(e);
    slot.error = renderIssue({ msg: t('第 {0} 页渲染失败。可以单独重试这一页。', n),
      action: [t('重试'), () => {
        slot.requestedRevision = null;
        renderPdfPage(view, slot);
      }] });
    holder.replaceChildren(...(slot.content ? [slot.content, slot.error] : [slot.error]));
  }
}

// ---------- selection → ink → word card ----------
function cleanSelection(s) {
  return s.replace(/\s+/g, ' ').trim().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
}

function onSelection() {
  if (!state.paper) return;
  const sel = getSelection();
  if (!sel.rangeCount || sel.isCollapsed) return;
  const range = sel.getRangeAt(0);
  if (!$('#reader').contains(range.commonAncestorContainer)) return;
  const anc = range.commonAncestorContainer.nodeType === 1 ? range.commonAncestorContainer : range.commonAncestorContainer.parentElement;
  if (anc.closest('.translation, .para-tools, .home, button, .m-math')) return;
  const block = anc.closest('p, h1, h2, h3, h4, .equation');
  const text = block && block.querySelector('.m-math') ?
    mathToPlain(readerTextParts(block)).slice(readerPlainOffset(block, range.startContainer, range.startOffset),
      readerPlainOffset(block, range.endContainer, range.endOffset)) : sel.toString();
  lookupRange(range, cleanSelection(text));
}

function lookupRange(range, text) {
  if (!text || !/\p{Script=Latin}/u.test(text)) return false;
  if (text.length > 80) { toast(t('当前选中了 {0} 个字符，更像一整段话。请框选单个英文词或 2~4 词的术语短语。', text.length)); return false; }
  const key = rangeKey(range);
  const same = state.current?.word.toLowerCase() === text.toLowerCase() && state.current.rangeKey === key;
  if (same && !$('#pane-card').hidden && $('#ink').childElementCount) return true;
  state.lastRangeKey = key;
  switchTab('card');
  drawInk(range);
  if (!same) {
    flyWord(range, text);
    lookup(text, contextOf(range, text));
  }
  return true;
}
const rangeNodes = new WeakMap();
let nextRangeNode = 0;
function rangeNodeId(node) {
  if (!rangeNodes.has(node)) rangeNodes.set(node, ++nextRangeNode);
  return rangeNodes.get(node);
}

function rangeKey(range) {
  const text = range.toString();
  const start = text.match(/^[^\p{L}\p{N}]+/u)?.[0].length ?? 0;
  const end = text.length - (text.match(/[^\p{L}\p{N}]+$/u)?.[0].length ?? 0);
  if (start >= end) return null;
  const { startContainer, endContainer, startOffset, endOffset } = range;
  if (startContainer === endContainer && startContainer.nodeType === Node.TEXT_NODE) {
    const id = rangeNodeId(startContainer);
    return [id, startOffset + start, id, startOffset + end].join('|');
  }
  const walker = document.createTreeWalker(range.commonAncestorContainer, NodeFilter.SHOW_TEXT);
  let offset = 0;
  let from;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!range.intersectsNode(node)) continue;
    const first = node === startContainer ? startOffset : 0;
    const last = node === endContainer ? endOffset : node.length;
    const length = last - first;
    if (from === undefined && start < offset + length) from = [rangeNodeId(node), first + start - offset];
    if (end <= offset + length) return [...from, rangeNodeId(node), first + end - offset].join('|');
    offset += length;
  }
  return null;
}

const clickLookupKey = 'marginalia.clickLookup';
const clickLookupSeenKey = 'marginalia.clickLookupSeen';
const clickLookupEnabled = () => localStorage.getItem(clickLookupKey) !== '0';
const clickLookupExcluded = 'button, a, img, figure, .para-tools, .translation, .m-disc, .pane-empty, .endOfContent, .m-math';
const pointTolerance = 4;
let readerPress = null, clickLookupTimer = 0;

function onReaderMouseDown(e) {
  readerPress = null;
  if (e.button !== 0) return;
  clearTimeout(clickLookupTimer);
  if (!state.paper || e.target.closest(clickLookupExcluded) || !e.target.closest('#flow, #pdfview .textLayer')) return;
  readerPress = { x: e.clientX, y: e.clientY, at: e.timeStamp, paper: state.paper, view: state.view, ready: false };
}

function onReaderMouseUp(e) {
  if (e.button !== 0) return;
  const press = readerPress;
  const selection = getSelection();
  if (!selection.isCollapsed || e.detail > 1) clearTimeout(clickLookupTimer);
  if (press) {
    press.ready = e.detail <= 1 && selection.isCollapsed && e.timeStamp - press.at <= 500
      && Math.hypot(e.clientX - press.x, e.clientY - press.y) <= pointTolerance;
  }
  setTimeout(onSelection, 0);
}

function clickedWordRange(x, y, area) {
  const pos = document.caretPositionFromPoint?.(x, y);
  const fallback = pos ? null : document.caretRangeFromPoint?.(x, y);
  const node = pos?.offsetNode ?? fallback?.startContainer;
  const offset = pos?.offset ?? fallback?.startOffset;
  if (node?.nodeType !== Node.TEXT_NODE || !area.contains(node) || node.parentElement.closest(clickLookupExcluded)) return null;

  // A caret lands between two characters. Check both character boxes and prefer the closest one.
  const text = node.data;
  const range = document.createRange();
  let index = -1, bestDistance = Infinity, bestCenter = Infinity;
  for (const at of [offset - 1, offset]) {
    if (at < 0 || at >= text.length) continue;
    const code = text.charCodeAt(at);
    const start = code >= 0xdc00 && code <= 0xdfff && at > 0 ? at - 1 : at;
    const end = start + (text.codePointAt(start) > 0xffff ? 2 : 1);
    range.setStart(node, start);
    range.setEnd(node, end);
    for (const rect of range.getClientRects()) {
      if (!rect.width || !rect.height) continue;
      const distance = Math.hypot(Math.max(rect.left - x, 0, x - rect.right), Math.max(rect.top - y, 0, y - rect.bottom));
      const center = Math.abs(x - (rect.left + rect.right) / 2);
      if (distance < bestDistance || (distance === bestDistance && center < bestCenter)) {
        index = start;
        bestDistance = distance;
        bestCenter = center;
      }
    }
  }
  if (bestDistance > pointTolerance) return null;
  const bounds = wordBoundsAt(text, index);
  if (!bounds) return null;
  range.setStart(node, bounds.start);
  range.setEnd(node, bounds.end);
  return range;
}

function savedEntryAt(range) {
  const word = range.toString().toLowerCase();
  const single = state.vocab.get(word);
  if (single) return single;
  const text = range.startContainer.data.toLowerCase();
  const start = range.startOffset, end = range.endOffset;
  for (const entry of state.vocab.values()) {
    if (!entry.word.includes(' ')) continue;
    const at = text.lastIndexOf(entry.word, start);
    if (at < 0 || at + entry.word.length < end) continue;
    const first = wordBoundsAt(text, at);
    const last = wordBoundsAt(text, at + entry.word.length - 1);
    if (first?.start !== at || last?.end !== at + entry.word.length) continue;
    range.setStart(range.startContainer, at);
    range.setEnd(range.startContainer, at + entry.word.length);
    return entry;
  }
}

function onReaderClick(e) {
  const press = readerPress;
  readerPress = null;
  if (e.detail !== 1 || !press?.ready || press.paper !== state.paper || press.view !== state.view
      || !getSelection().isCollapsed || e.target.closest(clickLookupExcluded)) return;
  const area = e.target.closest(state.view === 'flow' ? '#flow' : '#pdfview .textLayer');
  if (area?.id === 'flow' && flowMode !== 'book' && e.target.closest('[data-bid]')) {
    const entry = highlightAtPoint(e.clientX, e.clientY);
    if (entry) { openHighlightEntry(entry, { fromReader: true }); return; }
  }
  if (!area || (!clickLookupEnabled() && !state.vocab.size)) return;
  const range = clickedWordRange(e.clientX, e.clientY, area);
  if (!range) return;

  // Give a subsequent click time to form a native double/triple-click selection.
  clearTimeout(clickLookupTimer);
  clickLookupTimer = setTimeout(() => {
    if ($('dialog[open]') || !$('#review').hidden) return;
    if (state.paper !== press.paper || state.view !== press.view || !area.contains(range.startContainer)
        || range.collapsed || !getSelection().isCollapsed) return;
    const entry = savedEntryAt(range);
    if (entry) {
      drawInk(range);
      showSavedCard(entry, { animate: true, range });
      return;
    }
    const text = range.toString();
    if (!clickLookupEnabled()) return;
    if (lookupRange(range, text) && !localStorage.getItem(clickLookupSeenKey)) {
      localStorage.setItem(clickLookupSeenKey, '1');
      toast(t('已开启点读：单击单词即可查词，拖选可以查短语。可在「API 设置」里关闭。'));
    }
  }, 260); // long enough for a double-click to start; a double-click then selects the same word anyway
}

function sentenceAround(text, offset) {
  const re = /[^.!?]+(?:[.!?]+(?=\s+[A-Z(\[]|\s*$)|$)/g;
  let m, best = '';
  // simple splitter that does not break on "e.g." / "Fig." / "et al."
  const safe = text.replace(/\$[^$\n]+\$|\b(e\.g|i\.e|et al|Fig|Eq|Sec|vs|cf|etc|Tab|No|approx)\./gi,
    value => value.replace(/[.!?]/g, char => ({ '.': '․', '!': 'ǃ', '?': t('？') })[char]));
  while ((m = re.exec(safe))) {
    if (m.index <= offset && offset <= m.index + m[0].length) { best = m[0]; break; }
    if (!m[0]) break;
  }
  best = (best || safe.slice(Math.max(0, offset - 160), offset + 160)).replace(/[․ǃ？]/g, char => ({ '․': '.', 'ǃ': '!', '？': '?' })[char]).trim();
  return best.length > 420 ? best.slice(0, 420) + '…' : best;
}

function contextOf(range, word) {
  const startEl = range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement;
  let full = '', offset = 0, sectionId = '', sectionTitle = '';
  const block = startEl.closest('p.para, p.para-abs, .caption, .equation, .refs li, .m-title, .sec, .m-authors, .m-kw');
  if (block) {
    offset = readerPlainOffset(block, range.startContainer, range.startOffset);
    full = mathToPlain(readerTextParts(block));
    const secEl = block.closest('[data-sec]') || block;
    sectionId = secEl.dataset.sec || '';
  } else {
    const layer = startEl.closest('.textLayer');
    if (layer) {
      const spans = $$('span:not(.markedContent)', layer);
      const anchor = startEl.closest('span');
      const parts = [];
      for (const s of spans) { if (s === anchor) offset = parts.join(' ').length + (parts.length ? 1 : 0) + range.startOffset; parts.push(s.textContent); }
      full = parts.join(' ').replace(/(\w)- (\w)/g, '$1$2');
      // The text layer carries headers, emails, line breaks. Find the same spot in the parsed text instead.
      const norm = s => s.replace(/\s+/g, ' ').toLowerCase();
      const around = norm(full.slice(offset, offset + 48)).trim();
      for (const probeLen of [40, 28, 18]) {
        const probe = around.slice(0, probeLen);
        if (probe.length < Math.min(probeLen, word.length + 6)) continue;
        const hit = locateInPaper(probe, norm);
        if (hit) { full = hit.text; offset = hit.index; sectionId = hit.sectionId; break; }
      }
    }
  }
  let sentence = full ? sentenceAround(full, offset) : '';
  if (!sentence.toLowerCase().includes(word.toLowerCase().split(' ')[0])) {
    // fall back to the first sentence of the paper containing the word
    sentence = findSentence(word) || sentence;
  }
  if (!sectionId) sectionId = findSectionOf(sentence);
  if (sectionId === 'abstract') sectionTitle = 'Abstract';
  else {
    const s = displayedPaper().sections?.find(x => x.id === sectionId);
    if (s) sectionTitle = `${s.number ? s.number + ' ' : ''}${s.title}`;
  }
  return { sentence, sectionId, sectionTitle };
}

function locateInPaper(probe, norm) {
  const p = displayedPaper();
  const blocks = [{ text: p.abstract || '', sectionId: 'abstract' }];
  for (const s of p.sections || []) for (const b of s.blocks) {
    if (b.text) blocks.push({ ...b, sectionId: s.id });
  }
  for (const b of blocks) {
    const index = norm(b.text).indexOf(probe);
    if (index < 0) continue;
    const text = b.text.replace(/\s+/g, ' ');
    if (!b.mathLatex && !b.mathPatches?.length && b.sectionId !== 'abstract') return { text, index, sectionId: b.sectionId };
    const parts = b.sectionId === 'abstract' ? splitTex(b.text) : blockMathParts(b);
    const match = locateQuote(b.text, text.slice(index, index + probe.length));
    if (!match) return { text, index, sectionId: b.sectionId };
    let rawOffset = match.start, plainOffset = 0;
    for (const part of parts) {
      const length = (part.type === 'math' ? part.raw : part.value).length;
      if (rawOffset < length) {
        if (part.type === 'text') plainOffset += rawOffset;
        break;
      }
      rawOffset -= length;
      plainOffset += mathToPlain([part]).length;
    }
    return { text: mathToPlain(parts), index: plainOffset, sectionId: b.sectionId };
  }
  return null;
}

function findSentence(word) {
  const re = new RegExp(`\\b${escRe(word)}\\b`, 'i');
  const p = displayedPaper();
  if (re.test(p.abstract || '')) {
    const text = mathToPlain(splitTex(p.abstract));
    return sentenceAround(text, text.search(re));
  }
  for (const s of p.sections || []) for (const b of s.blocks) {
    if (!re.test(b.text || '')) continue;
    const text = mathToPlain(blockMathParts(b));
    const offset = text.search(re);
    if (offset >= 0) return sentenceAround(text, offset);
  }
  return '';
}
function findSectionOf(sentence) {
  if (!sentence) return '';
  const probe = sentence.slice(0, 50);
  const p = displayedPaper();
  if ((p.abstract || '').includes(probe)) return 'abstract';
  for (const s of p.sections || []) if (s.blocks.some(b => b.text?.includes(probe))) return s.id;
  return '';
}

// ink layer
function lineRects(range) {
  const rects = [...range.getClientRects()].filter(r => r.width > 1 && r.height > 1);
  const lines = [];
  for (const r of rects) {
    const l = lines.find(x => Math.abs(x.bottom - r.bottom) < 4);
    if (l) { l.left = Math.min(l.left, r.left); l.right = Math.max(l.right, r.right); l.top = Math.min(l.top, r.top); }
    else lines.push({ left: r.left, right: r.right, top: r.top, bottom: r.bottom });
  }
  return lines.sort((a, b) => a.top - b.top || a.left - b.left);
}

const SVGNS = 'http://www.w3.org/2000/svg';
function svg(tag, attrs) { const el = document.createElementNS(SVGNS, tag); for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v); return el; }

// The looked-up words keep a soft wash; a copy of them lifts off the page and drifts to the word card.
const reducedMotion = reduced;

function drawInk(range) {
  const layer = $('#ink');
  clearTimeout(state.inkTimer);
  layer.classList.remove('leaving', 'leaving-fast');
  layer.replaceChildren();
  const lines = lineRects(range);
  if (!lines.length) return;
  lines.forEach(l => layer.append(svg('rect', { class: 'wash', x: l.left - 2, y: l.top, width: l.right - l.left + 4, height: l.bottom - l.top, rx: 2 })));
}

// One flight at a time. renderCard() asks whenLanded() before revealing the headword and typing the text.
// The selected letters come apart, rise on their own arcs and re-assemble as the headword (core/letterflight.js).
const flight = { el: null, ctl: null, landed: Promise.resolve(), done: null };
function whenLanded() { return flight.landed; }

// soft: a new lookup is starting — ghosts in the air wash out over 120ms instead of vanishing.
function cancelFlight({ soft = false } = {}) {
  flight.finishTyping?.();
  const ctl = flight.ctl;
  flight.ctl = null;
  flight.el = null;
  ctl?.finish();
  if (soft) flushTrails(); else clearStage();
  flight.done?.();
  flight.done = null;
  $('#pane-card .card-word.awaiting')?.classList.replace('awaiting', 'landed');
  $('#pane-card .index-card.awaiting-word')?.classList.remove('awaiting-word');
}

const glyphCanvas = document.createElement('canvas').getContext('2d');
// Per-character boxes of the text inside `range` (or of an element), as glyph centre + baseline.
function measureGlyphs(range) {
  const out = [];
  const root = range.commonAncestorContainer;
  const walker = document.createTreeWalker(root.nodeType === 3 ? root.parentNode : root, NodeFilter.SHOW_TEXT);
  const r = document.createRange();
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!range.intersectsNode(node)) continue;
    const from = node === range.startContainer ? range.startOffset : 0;
    const to = node === range.endContainer ? range.endOffset : node.data.length;
    const el = node.parentElement;
    if (!el || el.closest('.translation, .para-tools')) continue;
    const cs = getComputedStyle(el);
    const size = parseFloat(cs.fontSize) || 16;
    glyphCanvas.font = `${cs.fontWeight} ${size}px ${cs.fontFamily}`;
    for (let i = from; i < to; i++) {
      const ch = node.data[i];
      if (/\s/.test(ch)) { if (out.length && !out[out.length - 1].space) out.push({ ch: ' ', space: true }); continue; }
      r.setStart(node, i); r.setEnd(node, i + 1);
      const box = r.getClientRects()[0];
      if (!box || !box.width) continue;
      const m = glyphCanvas.measureText(ch);
      const asc = m.fontBoundingBoxAscent ?? size * 0.8, desc = m.fontBoundingBoxDescent ?? size * 0.2;
      out.push({ ch, x: box.left + box.width / 2, y: box.top + (box.height - (asc + desc)) / 2 + asc, size, box });
    }
  }
  // Match cleanSelection(): no punctuation or spaces at either end.
  const word = g => !g.space && /[\p{L}\p{N}]/u.test(g.ch);
  while (out.length && !word(out[0])) out.shift();
  while (out.length && !word(out[out.length - 1])) out.pop();
  return out;
}

function flyWord(range, text) {
  cancelFlight({ soft: true });
  if (reducedMotion() || mobileReader()) return;
  const source = measureGlyphs(range);
  if (!source.some(g => !g.space)) return;
  const token = {};
  flight.el = token;
  flight.landed = new Promise(resolve => { flight.done = resolve; });
  // The card is rendered right after this call; aim at its headword on the next task.
  setTimeout(() => {
    try { launch(token, source, text); }
    catch (e) { console.error(e); if (flight.el === token) cancelFlight(); }
  }, 0);
}

function launch(token, source, text) {
  if (flight.el !== token) return;
  const target = $('#pane-card .card-word');
  const tr = target?.getBoundingClientRect();
  const visible = tr && tr.width > 0 && tr.bottom > 0 && tr.top < innerHeight && tr.right > 0 && tr.left < innerWidth;
  if (!visible) { cancelFlight(); return; }
  const range = document.createRange();
  range.selectNodeContents(target);
  // Up to 32 letters fly; a longer phrase sends its first 31 and an ellipsis, and appears whole on landing.
  const MAX = 32;
  let dest = measureGlyphs(range);
  const allDest = dest.filter(g => !g.space);
  if (allDest.length > MAX) {
    const cut = dest.indexOf(allDest[MAX - 2]) + 1;
    dest = [...dest.slice(0, cut), { ...allDest[MAX - 1], ch: '…' }];
  }
  const destLetters = dest.filter(g => !g.space);
  const srcAll = source.filter(g => !g.space);
  const srcLetters = allDest.length > MAX ? srcAll.slice(0, Math.round(srcAll.length * (MAX - 1) / allDest.length)).concat(srcAll.slice(-1)) : srcAll;
  const veil = state.view === 'flow';
  if (!destLetters.length) { cancelFlight(); return; }
  // Pair letters in order; when the counts differ (a cleaned-up headword), spread the sources evenly.
  let k = 0;
  const letters = dest.map(g => {
    if (g.space) return { ch: ' ', space: true };
    const i = destLetters.length === srcLetters.length ? k
      : Math.round(k * (srcLetters.length - 1) / Math.max(1, destLetters.length - 1));
    k++;
    const src = srcLetters[Math.min(i, srcLetters.length - 1)];
    return { ch: g.ch, from: { x: src.x, y: src.y, size: src.size }, to: { x: g.x, y: g.y },
      veil: veil ? { x: src.box.left, y: src.box.top, w: src.box.width, h: src.box.height } : null };
  });
  const tcs = getComputedStyle(target);
  const land = () => {
    if (flight.el !== token) return;
    // Hand over in the same frame: the real headword appears where the letters stopped.
    const word = $('#pane-card .card-word');
    word?.classList.replace('awaiting', 'landed');
    word?.closest('.index-card')?.classList.remove('awaiting-word');
    flight.el = null;
    flight.ctl = null;
    flight.done?.();
    flight.done = null;
  };
  flight.ctl = startLetterFlight({
    letters, seed: text,
    font: { family: tcs.fontFamily, weight: tcs.fontWeight },
    fontSize: parseFloat(tcs.fontSize) || 24,
    topbar: $('.topbar').getBoundingClientRect().bottom,
    onHandoff: land,
  });
}

// Reveal the card's explanation in reading order. ~16ms a step, ≤650ms a section, ≤1.8s in all.
// Click the card or press Space / Enter to show everything at once.
function typeReveal(root, card) {
  if (reducedMotion()) return;
  const sections = [...root.children].map(sec => {
    const nodes = [];
    const walker = document.createTreeWalker(sec, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) if (n.textContent.trim() && !n.parentElement.closest('h3')) nodes.push({ n, full: n.textContent });
    return { sec, nodes, len: nodes.reduce((a, x) => a + x.full.length, 0) };
  }).filter(s => s.len);
  if (!sections.length) return;
  for (const s of sections) { s.nodes.forEach(x => { x.n.textContent = ''; }); s.sec.classList.add('pending'); }
  root.classList.add('typing');
  const STEP = 16, SEC_MAX = 650, GAP = 130, TOTAL_MAX = 1800;
  // Characters per step: fit each section in 650ms and the whole card in 1.8s.
  const budget = Math.max(400, TOTAL_MAX - GAP * (sections.length - 1));
  const allLen = sections.reduce((a, s) => a + s.len, 0);
  for (const s of sections) {
    const ms = Math.min(SEC_MAX, budget * s.len / allLen, s.len * STEP);
    s.per = Math.max(1, Math.ceil(s.len / Math.max(1, Math.floor(ms / STEP))));
  }
  let si = 0, ni = 0, timer = 0, stopped = false;
  const finish = () => {
    if (stopped) return;
    stopped = true;
    clearTimeout(timer);
    for (const s of sections) { s.nodes.forEach(x => { x.n.textContent = x.full; }); s.sec.classList.remove('pending'); }
    root.classList.remove('typing');
    card?.removeEventListener('click', finish);
    removeEventListener('keydown', onKey, true);
    if (flight.finishTyping === finish) flight.finishTyping = null;
  };
  const onKey = e => {
    if ($('dialog[open]') || !$('#review').hidden) return;
    if (e.key === 'Escape') { finish(); return; }
    if ((e.key === ' ' || e.key === 'Enter') && !e.target.closest?.('input, textarea, button, [role="button"]')) { e.preventDefault(); finish(); }
  };
  flight.finishTyping?.();
  flight.finishTyping = finish;
  card?.addEventListener('click', finish);
  addEventListener('keydown', onKey, true);
  const step = () => {
    if (stopped) return;
    if (!root.isConnected) { finish(); return; }
    const s = sections[si];
    s.sec.classList.remove('pending');
    let left = s.per;
    while (left > 0 && ni < s.nodes.length) {
      const x = s.nodes[ni], have = x.n.textContent.length, add = Math.min(left, x.full.length - have);
      x.n.textContent = x.full.slice(0, have + add);
      left -= add;
      if (x.n.textContent.length === x.full.length) ni++;
    }
    if (ni < s.nodes.length) { timer = setTimeout(step, STEP); return; }
    si++; ni = 0;
    if (si >= sections.length) { finish(); return; }
    timer = setTimeout(step, GAP); // a breath between sections
  };
  whenLanded().then(() => { if (!stopped) step(); });
}

function clearInk(fast) {

  const layer = $('#ink');
  if (!layer.childElementCount) return;
  const departing = [...layer.children];
  layer.classList.add(fast ? 'leaving-fast' : 'leaving');
  clearTimeout(state.inkTimer);
  state.inkTimer = setTimeout(() => {
    departing.forEach(node => node.remove());
    layer.classList.remove('leaving', 'leaving-fast');
  }, 180);
}

// ---------- word card ----------
function renderCardEmpty() {
  const pointLookup = clickLookupEnabled();
  $('#pane-card').replaceChildren(h('div', { class: 'pane-empty' },
    h('h3', {}, pointLookup ? t('点击或框选正文里的英文词') : t('在正文框选一个英文词')),
    h('p', {}, pointLookup ? t('单击单词即可查词，拖选可查短语；页边会给出释义、所属知识领域，以及它在当前句子里的作用。')
      : t('拖选单词或短语，页边会给出释义、所属知识领域，以及它在当前句子里的作用。')),
    h('p', { class: 'hint' }, t('已收藏的词在正文里有一条朱色点线，点一下就能回看。')),
    h('p', { class: 'hint' }, t('把鼠标移到段落左侧，可以整段翻译'))));
}

function quoteWithMark(sentence, word) {
  const q = h('p', { class: 'card-quote' });
  if (!sentence) { q.textContent = t('（没有找到原句）'); return q; }
  const re = new RegExp('(' + escRe(word) + ')', 'i');
  const needle = word.toLowerCase();
  for (const part of splitTex(sentence)) {
    if (part.type === 'math') q.append(renderMathPart(part));
    else for (const text of part.value.split(re)) q.append(text.toLowerCase() === needle ? h('mark', {}, text) : text);
  }
  return q;
}

function cacheKey(word) { return word.toLowerCase(); }

async function lookup(word, ctx, { force = false } = {}) {
  const paper = state.paper;
  if (!paper) return;
  switchTab('card');
  state.cardCtl?.abort();
  const key = cacheKey(word);
  const saved = state.vocab.get(key);
  const current = state.current = { word, ctx, data: null, rangeKey: state.lastRangeKey };
  const retry = () => lookup(word, ctx, { force: true });
  const lookupArgs = { word, sentence: ctx.sentence, paper: displayedPaper(paper), section: ctx.sectionTitle };
  const cached = paper.wordCache && Object.hasOwn(paper.wordCache, key) ? paper.wordCache[key] : null;
  const savedData = saved?.meaning && saved.paperId === paper.id ? entryToData(saved) : null;
  if (!force && (cached || savedData)) {
    const known = cached || savedData;
    let data;
    // A definition written in the other language is shown as is, with a badge; 「重新解析」 regenerates it.
    if ((known.lang || 'zh-CN') !== getLang()) data = { ...known, lang: known.lang || 'zh-CN', reusedFromPaper: true };
    else {
      if (!cached) lookupArgs.paper = { ...lookupArgs.paper, wordCache: { ...paper.wordCache, [key]: savedData } };
      data = await llm.explainWord(lookupArgs);
    }
    if (state.current !== current) return;
    current.data = data;
    renderCard({ word, ctx, data, animate: true, reparse: retry });
    return;
  }
  renderCard({ word, ctx, data: null, loading: true, animate: true });
  if (!llm.hasKey()) {
    renderCard({ word, ctx, reparse: retry, error: { msg: t('尚未配置 API Key，暂时无法解析词义。你可以先收藏这个词和原句，或打开「API 设置」填好后再查。'), action: [t('打开 API 设置'), openSettings] } });
    return;
  }
  const ctl = state.cardCtl = new AbortController();
  const t0 = Date.now();
  const label = $('#card-status-text');
  const timer = setInterval(() => {
    const seconds = Math.round((Date.now() - t0) / 1000);
    if (seconds >= 3) label.textContent = t('正在结合上下文解析「{0}」… {1}s', word, seconds);
  }, 500);
  const timeout = startLlmTimeout(ctl);
  try {
    const data = await llm.explainWord(lookupArgs, { signal: ctl.signal, force });
    ctl.signal.throwIfAborted();
    if (state.current !== current) return;
    data._model = llm.loadSettings().model;
    current.data = data;
    const { reusedFromPaper, ...cacheData } = data;
    paper.wordCache = { ...paper.wordCache, [key]: cacheData };
    persistPaperSoon(paper);
    renderCard({ word, ctx, data, reveal: true, reparse: retry });
    if (saved && state.vocab.has(key)) { await store.saveWord({ ...dataToEntry(word, ctx, data), word: key }); await refreshVocab(); }
  } catch (error) {
    if (state.current !== current || (ctl.signal.aborted && ctl.signal.reason !== 'timeout')) return;
    const issue = llmIssue(error, ctl, retry, t('词义解析失败。请检查网络和 API 设置后重试。'));
    renderCard({ word, ctx, error: issue, reparse: issue.action[1] === openSettings ? retry : null });
  } finally { clearInterval(timer); clearTimeout(timeout); }
}

function entryToData(e) {
  return { word: e.display || e.word, lemma: e.lemma, phonetic: e.phonetic, pos: e.pos, meaning: e.meaning, senses: e.senses || [],
    domain: { field: e.domain || '', explain: e.domainExplain || '' }, role: e.role, collocations: e.collocations || [], level: e.level, _model: e._model, lang: e.lang || 'zh-CN' };
}
function dataToEntry(word, ctx, data) {
  const d = data || {};
  const paper = displayedPaper();
  return {
    display: word, lemma: d.lemma || '', phonetic: d.phonetic || '', pos: d.pos || '',
    meaning: d.meaning || '', senses: d.senses || [], domain: d.domain?.field || '', domainExplain: d.domain?.explain || '',
    role: d.role || '', collocations: d.collocations || [], level: d.level || '',
    context: ctx.sentence || '', sectionId: ctx.sectionId || '', sectionTitle: ctx.sectionTitle || '',
    paperId: paper?.id || '', paperTitle: paper?.title || '',
    discipline: discLabel(paper?.disciplinesLLM?.[0] || paper?.disciplines?.[0]),
    lang: d.lang || (d.meaning ? 'zh-CN' : getLang()),
  };
}

// Content an LLM wrote in the other interface language: shown as is, with a badge and a way to regenerate.
const otherLang = data => !!data && (data.lang || 'zh-CN') !== getLang();
function langBadge(data, regenerate) {
  if (!otherLang(data)) return null;
  return h('p', { class: 'lang-badge' },
    h('span', { class: 'chip' }, t('以{0}生成', t(langMeta(data.lang || 'zh-CN').label))),
    regenerate ? h('button', { type: 'button', class: 'btn ghost sm', onclick: regenerate }, t('用{0}重新生成', t(langMeta().label))) : null);
}

function renderCard({ word, ctx, data, loading, error, animate, reveal, reparse }) {
  const key = cacheKey(word);
  const isSaved = state.vocab.has(key);
  const awaiting = Boolean(flight.el && flight.done);
  // While a word is flying in, the card only fades (a sliding card would move the landing spot).
  const card = h('div', { class: 'index-card' + (animate ? ' card-fade' : '') + (awaiting ? ' awaiting-word' : '') });
  const saveBtn = h('button', { class: 'save-btn', 'aria-pressed': String(isSaved), title: isSaved ? t('点击取消收藏') : t('收藏这个词和原句'), onclick: () => toggleSave(word, ctx, saveBtn) },
    h('span', { class: 'seal', 'aria-hidden': 'true' }, t('藏')), h('span', { class: 'lbl' }, isSaved ? t('已收藏') : t('收藏')));
  card.append(saveBtn, h('h2', { class: 'card-word' + (awaiting ? ' awaiting' : '') }, word));
  const sub = [data?.phonetic && `/${data.phonetic.replace(/^\/|\/$/g, '')}/`, data?.pos, data?.level].filter(Boolean).join(' · ');
  card.append(h('p', { class: 'card-sub' }, sub || ' '));

  const typing = Boolean(data && (reveal || (animate && awaiting))) && !reducedMotion();
  const body = h('div', { class: reveal && !typing ? 'reveal' : '' });
  const explain = h('div', { class: 'card-explain' });
  if (data) {
    body.append(explain);
    explain.append(h('div', { class: 'card-sec' }, h('h3', {}, t('释义')), h('p', {}, data.meaning || '—'),
      data.senses?.length ? h('ul', {}, data.senses.slice(0, 3).map(s => h('li', {}, s))) : null));
    explain.append(h('div', { class: 'card-sec' }, h('h3', {}, t('所属领域')),
      data.domain?.field ? h('span', { class: 'field-tag' }, data.domain.field) : null, h('p', {}, data.domain?.explain || '—')));
    explain.append(h('div', { class: 'card-sec' }, h('h3', {}, t('本文作用')), h('p', {}, data.role || '—')));
  } else if (loading) {
    for (const tv of [t('释义'), t('所属领域'), t('本文作用')]) body.append(h('div', { class: 'card-sec' }, h('h3', {}, tv), h('div', { class: 'skeleton' }, h('i'), h('i'), h('i'))));
    body.append(h('p', { class: 'status-line', id: 'card-status' }, h('span', { id: 'card-status-text' }, t('正在结合上下文解析「{0}」…', word)),
      h('button', { class: 'btn link', onclick: () => { state.cardCtl?.abort(); renderCard({ word, ctx, error: { msg: t('已取消解析。'), action: [t('重新解析'), () => lookup(word, ctx, { force: true })] } }); } }, t('取消'))));
  }
  if (error) body.append(renderIssue(error));
  body.append(h('div', { class: 'card-sec' }, texElement('h3', {}, ctx.sectionTitle ? t('原句出处 · {0}', ctx.sectionTitle) : t('原句出处')), quoteWithMark(ctx.sentence, word)));
  if (data?.collocations?.length) body.append(h('div', { class: 'card-sec' }, h('h3', {}, t('常见搭配')), h('p', { style: 'font-family:var(--font-serif);font-size:15px' }, data.collocations.join(' · '))));
  card.append(body);

  const foot = h('div', { class: 'card-foot' });
  if (otherLang(data)) card.insertBefore(langBadge(data, reparse), body);
  else if (data?.reusedFromPaper) foot.append(h('p', { class: 'hint word-reused' }, t('已复用本文查词记录（未消耗 token）')));
  if (reparse) foot.append(h('button', { class: 'btn ghost sm', onclick: reparse }, data?.reusedFromPaper ? t('结合本句重查') : t('重新解析')));
  if (data) {
    const copy = h('button', { class: 'btn ghost sm', onclick: async () => {
      const txt = t('{0} {1}\n释义：{2}\n所属领域：{3} — {4}\n本文作用：{5}\n原句：{6}', word, sub, data.meaning, data.domain?.field || '', data.domain?.explain || '', data.role, ctx.sentence);
      try { await navigator.clipboard.writeText(txt); copy.textContent = t('已复制'); setTimeout(() => copy.textContent = t('复制词卡'), 1500); } catch { toast(t('复制失败，浏览器没有给剪贴板权限。')); }
    } }, t('复制词卡'));
    foot.append(copy);
    if (data._model) foot.append(h('span', { class: 'meta' }, data._model));
  }
  if (foot.childElementCount) card.append(foot);
  $('#pane-card').replaceChildren(card);
  if (typing) typeReveal(explain, card);
}

async function toggleSave(word, ctx, btn) {
  const key = cacheKey(word);
  if (state.vocab.has(key)) {
    const old = state.vocab.get(key);
    await store.deleteWord(key);
    await refreshVocab();
    btn.setAttribute('aria-pressed', 'false'); $('.lbl', btn).textContent = t('收藏'); btn.title = t('收藏这个词和原句');
    toast(t('已将「{0}」移出收藏词', word), { label: t('撤销'), run: async () => { await store.updateWord(old); await refreshVocab(); if (state.current?.word === word) { btn.setAttribute('aria-pressed', 'true'); $('.lbl', btn).textContent = t('已收藏'); } } });
    return;
  }
  const data = state.current?.word === word ? state.current.data : null;
  await store.saveWord({ ...dataToEntry(word, ctx, data), word: key, srs: srs.newCard(), createdAt: Date.now() });
  await refreshVocab();
  btn.setAttribute('aria-pressed', 'true'); $('.lbl', btn).textContent = t('已收藏'); btn.title = t('点击取消收藏');
  btn.classList.remove('stamping');
  void btn.offsetWidth;
  btn.classList.add('stamping');
}

function showSavedCard(entry, { animate, range } = {}) {
  cancelFlight();
  switchTab('card');
  state.cardCtl?.abort();
  const source = state.paper?.id === entry.paperId && displayedPaper();
  const sectionId = source && findSectionOf(entry.context) || entry.sectionId;
  const section = source?.sections?.find(value => value.id === sectionId);
  const sectionTitle = sectionId === 'abstract' ? 'Abstract' :
    section ? [section.number, section.title].filter(Boolean).join(' ') : entry.sectionTitle;
  const ctx = { sentence: entry.context, sectionId, sectionTitle };
  const word = entry.display || entry.word;
  const data = entry.meaning ? entryToData(entry) : null;
  state.lastRangeKey = range ? rangeKey(range) : null;
  const current = state.current = { word, ctx, data, rangeKey: state.lastRangeKey };
  const inSource = !!entry.paperId && state.paper?.id === entry.paperId;
  const reparse = async () => {
    if (!inSource) {
      const paper = entry.paperId && await store.getPaper(entry.paperId);
      if (state.current !== current) return;
      if (!paper) {
        renderCard({ word, ctx, data, error: { msg: t('书库中找不到所属论文。可以前往书库，重新导入原论文后再解析。'), action: [t('前往书库'), openShelf] } });
        return;
      }
      await openPaper(paper);
    }
    lookup(word, ctx, { force: true });
  };
  if (data) renderCard({ word, ctx, data, animate, reparse });
  else if (!inSource) {
    renderCard({ word, ctx, animate, error: { msg: t('这个收藏词还没有释义。请打开所属论文，用原文语境解析。'), action: [t('打开所属论文'), reparse] } });
  } else if (llm.hasKey()) {
    renderCard({ word, ctx, animate, error: { msg: t('这个收藏词还没有释义。可以用原句解析词义。'), action: [t('解析词义'), reparse] } });
  } else {
    renderCard({ word, ctx, animate, reparse, error: { msg: t('这个收藏词还没有释义。请配置 API 后再解析。'), action: [t('打开 API 设置'), openSettings] } });
  }
}

const paperTimers = new Map();
function persistPaperSoon(paper) {
  clearTimeout(paperTimers.get(paper.id));
  const db = rawStore.currentDatabase();
  paperTimers.set(paper.id, setTimeout(() => {
    paperTimers.delete(paper.id);
    updateReaderPaper(paper.id, db, fresh => ({ ...fresh, wordCache: { ...fresh.wordCache, ...paper.wordCache } })).catch(console.error);
  }, 600));
}

// saved-word highlights in the reflowed text (CSS Custom Highlight API)
function markSavedWords() {
  if (!window.CSS?.highlights || !window.Highlight) return;
  CSS.highlights.delete('saved-words');
  if (!state.paper || !state.vocab.size || $('#flow').hidden && !$('#flow').childElementCount) return;
  const words = [...state.vocab.keys()].sort((a, b) => b.length - a.length).map(escRe);
  if (!words.length) return;
  const re = new RegExp(`\\b(?:${words.join('|')})\\b`, 'gi');
  const hl = new Highlight();
  const walker = document.createTreeWalker($('#flow'), NodeFilter.SHOW_TEXT, {
    acceptNode: n => n.parentElement.closest('.para-tools, .translation, .m-math, .m-disc, .refs, h1, h2, h3, h4, button') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
  });
  let n, count = 0;
  while ((n = walker.nextNode()) && count < 4000) {
    re.lastIndex = 0; let m;
    while ((m = re.exec(n.textContent))) {
      const r = new Range(); r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length); hl.add(r); count++;
    }
  }
  CSS.highlights.set('saved-words', hl);
}

// ---------- paper highlights ----------
const highlightKinds = { metric: t('关键数据'), claim: t('核心结论'), source: t('同源数据') };
const highlightNames = ['hl-metric', 'hl-claim', 'hl-s1', 'hl-s2', 'hl-s3', 'hl-s4', 'hl-dimmed'];
const sourceMarks = ['①', '②', '③', '④', '⑤', '⑥'];
const highlightState = {
  enabled: new Set(Object.keys(highlightKinds)), entries: [], focus: null, run: null, error: false,
  tab: 'overview', overview: {},
};
function highlightData() {
  const paper = state.paper;
  const highlights = paper?.highlights;
  return highlights?.version === ANALYSIS_VERSION &&
    (highlights.parseVersion ?? paper.parseVersion ?? 1) === (paper.parseVersion ?? 1) ? highlights.data : null;
}
const hasBlockId = (block, id) => block.dataset.bid === id || block.dataset.sourceBids?.split(' ').includes(id);

function sourceText(parts) {
  return parts.map(part => part.type === 'math' ? part.raw : part.value).join('');
}

function sourceRange(parts, start, end) {
  const range = new Range();
  let at = 0;
  let started = false;
  for (const part of parts) {
    const next = at + (part.type === 'math' ? part.raw : part.value).length;
    if (!started && start < next) {
      if (part.type === 'math') range.setStartBefore(part.node);
      else range.setStart(part.node, start - at);
      started = true;
    }
    if (started && end <= next) {
      if (part.type === 'math') range.setEndAfter(part.node);
      else range.setEnd(part.node, end - at);
      return range.collapsed ? null : range;
    }
    at = next;
  }
  return null;
}

function clearHighlightRanges() {
  highlightNames.forEach(name => CSS.highlights?.delete(name));
  clearSpotlightLine();
}

function resetHighlights() {
  highlightState.run?.controller.abort();
  Object.assign(highlightState, { run: null, error: false, entries: [], focus: null, tab: 'overview', overview: {} });
  clearHighlightRanges();
  toggleHighlightFilter(false);
  showSurface(highlightBanner, false, { transform: 'none' });
}

function indexReaderHighlights() {
  const data = highlightData();
  highlightState.entries = [];
  if (!data) {
    highlightState.focus = null;
    return;
  }
  const blocks = new Map();
  for (const block of $$('#flow [data-bid]')) {
    if (block.closest('.book-page-slice')) continue;
    for (const id of block.dataset.sourceBids?.split(' ') || [block.dataset.bid]) {
      if (!blocks.has(id)) blocks.set(id, []);
      blocks.get(id).push(block);
    }
  }
  const original = blockIndex(state.paper);
  const locate = ref => {
    const evidence = original.get(ref.blockId);
    if (!evidence || !locateQuote(evidence.text, ref.quote)) return null;
    for (const block of blocks.get(ref.blockId) || []) {
      const parts = readerTextParts(block);
      const visible = sourceText(parts);
      // Prefer the original contributing paragraph when merged blocks repeat the same phrase.
      const origin = block.dataset.sourceBids ? locateQuote(visible, evidence.text) : null;
      let offset = origin && locateQuote(visible.slice(origin.start, origin.end), ref.quote);
      if (offset) offset = { start: offset.start + origin.start, end: offset.end + origin.start };
      else offset = locateQuote(visible, ref.quote);
      if (offset) return { ...ref, block, parts, offset, sectionId: block.dataset.sec,
        sectionTitle: evidence.sectionTitle || 'Abstract' };
    }
    return null;
  };
  for (const [kind, items] of [['metric', data.metrics], ['claim', data.claims], ['source', data.sources]]) {
    for (const [index, item] of (items || []).entries()) {
      const refs = (item.refs || [item]).map(locate).filter(Boolean);
      if (!refs.length || (kind === 'source' && new Set(refs.map(ref => ref.blockId)).size < 2)) continue;
      const tone = index % 4 + 1;
      const mark = kind === 'source' ? sourceMarks[Number(item.id.slice(1)) - 1] : kind === 'metric' ? '◆' : '★';
      const name = item.name || item.title || highlightKinds[kind];
      highlightState.entries.push({ ...item, kind, tone, mark, name, refs, no: highlightState.entries.length + 1 });
    }
  }
  if (!highlightState.entries.some(entry => entry.id === highlightState.focus)) highlightState.focus = null;
}

function highlightAttrs(entry) {
  return entry.kind === 'source' ? { hlKind: entry.kind, hlTone: entry.tone } : { hlKind: entry.kind };
}

function refreshHighlightRanges() {
  clearHighlightRanges();
  const { focus, enabled, entries } = highlightState;
  const blocks = new Map();
  const ranges = new Map();
  for (const entry of entries) {
    if (!enabled.has(entry.kind)) continue;
    const dimmed = Boolean(focus && entry.id !== focus);
    const name = dimmed ? 'hl-dimmed' : entry.kind === 'source' ? 'hl-s' + entry.tone : 'hl-' + entry.kind;
    for (const ref of entry.refs) {
      ref.range = sourceRange(ref.parts, ref.offset.start, ref.offset.end);
      if (ref.range) {
        if (!ranges.has(name)) ranges.set(name, []);
        ranges.get(name).push(ref.range);
      }
      if (!blocks.has(ref.block)) blocks.set(ref.block, new Set());
      blocks.get(ref.block).add(entry);
    }
  }
  for (const wrapper of $$('#flow .hl-badges')) {
    if (blocks.has(wrapper.parentElement)) continue;
    showSurface(wrapper, false, { transform: 'none' });
  }
  for (const [block, entries] of blocks) {
    let wrapper = $(':scope > .hl-badges', block);
    if (!wrapper) {
      wrapper = h('span', { class: 'hl-badges', hidden: true });
      block.prepend(wrapper);
    }
    const next = [...entries];
    const badgeKey = JSON.stringify(next.map(({ id, kind, name, tone, no }) => [id, kind, name, tone, no]));
    if (wrapper.dataset.entries !== badgeKey) {
      wrapper.replaceChildren(...next.map(entry => h('button', {
        type: 'button', class: 'hl-badge', dataset: { entry: entry.id, ...highlightAttrs(entry) },
        title: `${entry.no}. ${entry.name}`, 'aria-label': `${entry.no}. ${entry.name}`,
        onclick: () => {
          const current = highlightState.entries.find(item => item.id === entry.id);
          if (current) openHighlightEntry(current, { fromReader: true });
        },
      }, h('span', { class: 'hl-mark', 'aria-hidden': 'true' }, entry.mark), h('span', { class: 'hl-no number' }, entry.no))));
      wrapper.dataset.entries = badgeKey;
    }
    for (const button of wrapper.children) {
      const entry = next.find(item => item.id === button.dataset.entry);
      if (entry.kind === 'source') button.setAttribute('aria-pressed', String(button.dataset.entry === focus));
      button.classList.toggle('hl-dimmed', Boolean(focus && button.dataset.entry !== focus));
    }
    showSurface(wrapper, true, { transform: 'none' });
  }
  const cards = new Map();
  for (const [block, blockEntries] of blocks) {
    const card = block.closest('.flow-masonry-card');
    if (!card) continue;
    if (!cards.has(card)) cards.set(card, new Set());
    for (const entry of blockEntries) cards.get(card).add(entry);
  }
  for (const card of $$('#flow .flow-masonry-card')) {
    const entries = [...(cards.get(card) ?? [])];
    const focused = entries.find(entry => entry.id === focus);
    const marker = focused ?? entries.find(entry => entry.kind === 'source') ?? entries[0];
    if (marker) card.dataset.hlKind = marker.kind;
    else delete card.dataset.hlKind;
    if (marker?.kind === 'source') card.dataset.hlTone = marker.tone;
    else delete card.dataset.hlTone;
    card.classList.toggle('hl-dimmed', Boolean(focus && !focused));
  }
  if (state.view === 'flow' && CSS.highlights && window.Highlight) {
    for (const [name, refs] of ranges) {
      const highlight = new Highlight(...refs);
      highlight.priority = name === 'hl-dimmed' ? 1 : 2;
      CSS.highlights.set(name, highlight);
    }
  }
  updateHighlightControls();
}

function highlightAtPoint(x, y) {
  return highlightState.entries.toSorted((a, b) => Number(b.kind === 'source') - Number(a.kind === 'source'))
    .find(entry => highlightState.enabled.has(entry.kind) && entry.refs.some(ref => ref.range &&
      [...ref.range.getClientRects()].some(rect => x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom)));
}

function updateSpotlightToc() {
  const entry = highlightState.entries.find(entry => entry.id === highlightState.focus);
  const sections = new Set(entry?.refs.map(ref => ref.sectionId === 'abstract' ? 'abstract' : 'sec-' + ref.sectionId));
  for (const link of $$('#toc-list a')) {
    const current = $('.toc-spot', link);
    if (entry && sections.has(link.dataset.target)) {
      if (current?.textContent === entry.mark) {
        showSurface(current, true, { transform: 'none' });
        continue;
      }
      current?.remove();
      const marker = h('span', { class: 'toc-spot', dataset: highlightAttrs(entry),
        'aria-label': t('同一数据来源 {0}', entry.id), hidden: true }, entry.mark);
      link.append(marker);
      showSurface(marker, true, { transform: 'none' });
    } else if (current) showSurface(current, false, { transform: 'none' });
  }
}

function clearSpotlightLine() {
  $('#ink .spotlight-line')?.remove();
}

$('#pane-notes').addEventListener('scroll', clearSpotlightLine, { passive: true });

function drawSpotlightLine() {
  clearSpotlightLine();
  if (!highlightState.focus || $('#pane-notes').hidden || state.view !== 'flow') return;
  const entry = highlightState.entries.find(entry => entry.id === highlightState.focus);
  const card = $('.an-card[aria-current="true"]');
  if (!entry || !card) return;
  const anchor = card.getBoundingClientRect();
  const viewport = $('.book-viewport', $('#flow')) || $('#reader');
  const bounds = viewport.getBoundingClientRect();
  if (!anchor.width || anchor.bottom < 0 || anchor.top > innerHeight) return;
  const top = Math.max(0, bounds.top, $('#reader-tools').getBoundingClientRect().bottom);
  const rect = entry.refs.flatMap(ref => ref.range ? [...ref.range.getClientRects()] : []).find(rect =>
    rect.bottom > top && rect.top < Math.min(bounds.bottom, innerHeight) &&
    rect.right > bounds.left && rect.right < bounds.right);
  if (!rect) return;
  const x = rect.right, y = (rect.top + rect.bottom) / 2;
  const endX = anchor.left, endY = anchor.top + Math.min(30, anchor.height / 2);
  if (endX <= x) return;
  const half = (endX - x) / 2;
  const line = svg('path', { class: 'spotlight-line', 'data-hl-tone': entry.tone,
    d: 'M' + x + ',' + y + ' C' + (x + half) + ',' + y + ' ' + (endX - half) + ',' + endY + ' ' + endX + ',' + endY });
  $('#ink').append(line);
  motion(line, [{ opacity: 0 }, { opacity: .8 }], { duration: 170 });
}

function jumpToHighlight(ref) {
  if (state.view !== 'flow') setView('flow');
  const range = ref.range;
  jumpToReadingBlock(ref.block, range);
  if (range && CSS.highlights && window.Highlight) {
    const flash = new Highlight(range);
    flash.priority = 3;
    CSS.highlights.set('hl-jump', flash);
    setTimeout(() => {
      if (CSS.highlights.get('hl-jump') === flash) CSS.highlights.delete('hl-jump');
    }, reduced() ? 150 : 650);
  }
  motion(ref.block, [{ opacity: .68 }, { opacity: 1 }], { duration: 280 });
}

function openHighlightEntry(entry, { fromReader = false } = {}) {
  highlightState.tab = 'highlights';
  switchTab('notes');
  if (entry.kind === 'source') {
    highlightState.enabled.add('source');
    setHighlightFocus(highlightState.focus === entry.id ? null : entry.id);
  } else {
    renderNotes();
  }
  if (fromReader) {
    const card = $('.an-card[data-entry="' + entry.id + '"]');
    const button = card && $('header button, section button', card);
    button?.focus({ preventScroll: true });
    button?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    drawSpotlightLine();
  }
}

function setHighlightFocus(id) {
  const previous = document.activeElement?.closest('.an-card')?.dataset.entry;
  highlightState.focus = id;
  refreshHighlightRanges();
  renderNotes();
  if (previous) $('.an-card[data-entry="' + previous + '"] header button')?.focus({ preventScroll: true });
  updateSpotlightToc();
  drawSpotlightLine();
}

const highlightPill = h('button', { type: 'button', class: 'an-pill', 'aria-expanded': 'false',
  'aria-controls': 'highlight-filter', onclick: () => {
    if (highlightData()) toggleHighlightFilter(highlightFilter.inert, { focus: true });
    else {
      showHighlightsTab();
      if (llm.hasKey()) void runHighlights();
    }
  } }, t('标重点'));
const highlightFilter = h('div', { id: 'highlight-filter', class: 'an-filter', role: 'group',
  'aria-label': t('高亮筛选'), hidden: true, inert: true });
const highlightBanner = h('div', { class: 'an-spotlight', hidden: true, inert: true });
const highlightTools = h('div', { class: 'an-tools' }, highlightPill, highlightFilter);
$('#flow-zoom').append(highlightTools, highlightBanner);

function toggleHighlightFilter(open, { focus = false } = {}) {
  highlightPill.setAttribute('aria-expanded', String(open));
  showSurface(highlightFilter, open, { transform: 'translateY(-4px)' });
  if (focus) (open ? $('input', highlightFilter) : highlightPill)?.focus();
}

function updateHighlightControls() {
  const data = highlightData();
  const { enabled, entries, focus } = highlightState;
  highlightPill.textContent = data ? (enabled.size ? t('高亮 ▾') : t('高亮已隐藏')) : t('标重点');
  const update = () => {
    if (focus && !enabled.has('source')) setHighlightFocus(null);
    else refreshHighlightRanges();
    renderNotes();
  };
  const checkboxes = Object.entries(highlightKinds).map(([kind, label]) => {
    const input = h('input', { type: 'checkbox', checked: enabled.has(kind), dataset: { kind },
      onchange: () => {
        if (input.checked) enabled.add(kind); else enabled.delete(kind);
        update();
      } });
    const count = entries.filter(entry => entry.kind === kind).length;
    return h('label', {}, input, label + ' (' + count + (kind === 'source' ? t(' 组)') : ')'));
  });
  const focused = document.activeElement;
  const focusIndex = $$('input, button', highlightFilter).indexOf(focused);
  highlightFilter.replaceChildren(...checkboxes,
    h('button', { type: 'button', class: 'btn link', onclick: () => {
      if (enabled.size) enabled.clear();
      else Object.keys(highlightKinds).forEach(kind => enabled.add(kind));
      update();
    } }, enabled.size ? t('全部隐藏') : t('显示全部')),
    h('button', { type: 'button', class: 'btn link', onclick: () => {
      toggleHighlightFilter(false);
      showHighlightsTab();
      void runHighlights(true);
    } }, t('重新分析')));
  if (focusIndex >= 0 && !highlightFilter.inert) $$('input, button', highlightFilter)[focusIndex]?.focus();
  const active = entries.find(entry => entry.id === focus);
  const signature = active && JSON.stringify([active.id, active.name, active.refs.length]);
  if (active && highlightBanner.dataset.entry !== signature) {
    highlightBanner.replaceChildren(h('span', { role: 'status' }, t('正在聚焦「{0}」· 共 {1} 处', active.name, active.refs.length)),
      h('button', { type: 'button', class: 'btn link', onclick: () => { setHighlightFocus(null); highlightPill.focus(); } }, t('退出聚焦')));
    highlightBanner.dataset.entry = signature;
  }
  if (!active) delete highlightBanner.dataset.entry;
  showSurface(highlightBanner, Boolean(active), { transform: 'none' });
}

function showHighlightsTab() {
  highlightState.tab = 'highlights';
  switchTab('notes');
  renderNotes();
  $('#notes-mode [aria-selected="true"]')?.focus({ preventScroll: true });
}

async function runHighlights(force = false) {
  const paper = state.paper;
  if (!paper || highlightState.run) return;
  if (!llm.hasKey()) { openSettings(); return; }
  const controller = new AbortController();
  const run = { controller, start: Date.now(), parseVersion: paper.parseVersion };
  const db = rawStore.currentDatabase();
  const model = llm.loadSettings().model;
  highlightState.run = run;
  highlightState.error = false;
  renderNotes();
  const timer = setInterval(() => {
    const label = $('#highlight-elapsed');
    const seconds = Math.floor((Date.now() - run.start) / 1000);
    if (label && seconds >= 10) label.textContent = t('已用时 {0}s', seconds);
  }, 500);
  const timeoutSeconds = 60;
  const timeout = setTimeout(() => controller.abort('timeout'), timeoutSeconds * 1000);
  const current = () => paper === state.paper && highlightState.run === run && db === rawStore.currentDatabase();
  const retry = () => runHighlights(true);
  try {
    const data = await llm.analyzeHighlights(paper, { signal: controller.signal, force });
    controller.signal.throwIfAborted();
    if (!current()) return;
    const highlights = { version: ANALYSIS_VERSION, parseVersion: run.parseVersion ?? 1, at: Date.now(), model, data };
    const saved = await updateReaderPaper(paper.id, db, fresh => {
      controller.signal.throwIfAborted();
      if (fresh.parseVersion !== run.parseVersion) return;
      return { ...fresh, highlights };
    });
    if (!current()) return;
    if (!saved) {
      highlightState.error = { msg: t('分析期间论文排版已更新。请按当前版本重新分析。'), action: [t('重试'), retry] };
      return;
    }
    paper.highlights = saved.highlights;
    highlightState.focus = null;
    indexReaderHighlights();
    refreshHighlightRanges();
    updateSpotlightToc();
  } catch (error) {
    if (current() && (!controller.signal.aborted || controller.signal.reason === 'timeout')) {
      highlightState.error = llmIssue(error, controller, retry, t('无法完成论文分析。请检查网络和 API 设置后重试。'), timeoutSeconds);
    }
  } finally {
    clearInterval(timer);
    clearTimeout(timeout);
    if (current()) {
      highlightState.run = null;
      renderNotes();
    }
  }
}

function highlightCard(entry) {
  const { focus } = highlightState;
  const isSource = entry.kind === 'source';
  const expanded = !isSource || focus === entry.id;
  const sections = new Set(entry.refs.map(ref => ref.sectionId)).size;
  const label = isSource ? t('{0} 同一数据来源 · 横跨 {1} 节 / {2} 处', entry.mark, sections, entry.refs.length) : highlightKinds[entry.kind];
  const kind = h('span', { class: 'an-kind' }, h('span', { class: 'an-no number' }, entry.no), label);
  const jumps = entry.refs.map(ref => h('li', {},
    h('button', { type: 'button', class: 'btn link', onclick: () => jumpToHighlight(ref) }, '§ ' + ref.sectionTitle + ' →'),
    h('blockquote', {}, ref.quote), ref.role ? h('p', { class: 'hint' }, ref.role) : null));
  return h('article', { class: 'an-card' + (focus && focus !== entry.id ? ' hl-dimmed' : ''),
    dataset: { entry: entry.id, ...highlightAttrs(entry) }, 'aria-current': focus === entry.id ? 'true' : null },
    h('header', {}, isSource ? h('h3', {}, h('button', { type: 'button', class: 'btn link an-source-toggle',
      'aria-expanded': String(expanded), onclick: () => openHighlightEntry(entry) },
      kind, h('span', {}, entry.name)))
      : [kind, h('h3', {}, entry.name)]),
    expanded && isSource ? h('section', {}, h('h4', {}, t('为什么这几种方法都用它')), h('p', {}, entry.why || t('未给出共用原因。'))) : null,
    expanded ? h('section', {}, isSource ? h('h4', {}, t('文中出现位置')) : null, h('ul', {}, jumps)) : null);
}

function highlightNotes() {
  const body = h('div', { class: 'an-notes' });
  const data = highlightData();
  const { entries, run, error } = highlightState;
  const canRun = llm.hasKey();
  const analyze = (label, force) => h('button', { type: 'button', class: 'btn ghost',
    onclick: canRun ? () => runHighlights(force) : openSettings }, canRun ? label : t('先配置 API'));
  if (run) {
    const elapsed = Math.floor((Date.now() - run.start) / 1000);
    body.append(h('div', { class: 'pane-empty' }, h('p', { class: 'status-line', role: 'status' },
      t('正在通读全文，标注关键数据与同源线索…'), h('span', { id: 'highlight-elapsed' }, elapsed >= 10 ? t('已用时 {0}s', elapsed) : ''),
      h('button', { type: 'button', class: 'btn link', onclick: () => run.controller.abort('cancelled') }, t('取消')))));
  } else if (error) {
    body.append(renderIssue(error));
  } else if (!data) {
    body.append(h('div', { class: 'pane-empty' }, h('h3', {}, t('尚未标注重点')),
      h('p', {}, t('分析会高亮文中的关键数据与结论，并把引用同一数据集或样本的段落串在一起。')), analyze(t('分析这篇论文'), false)));
  } else if (!entries.length) {
    const unmatched = data.dropped || data.metrics?.length || data.claims?.length || data.sources?.length;
    body.append(h('div', { class: 'pane-empty' }, h('p', {}, unmatched
      ? t('模型返回的引文无法在原文中精确定位，已忽略未核对条目。') : t('这次分析未找到可标注的重点。')), analyze(t('重新分析'), true)));
  } else {
    if (!entries.some(entry => entry.kind === 'source')) {
      body.append(h('p', { class: 'hint' }, t('未发现跨段落共用的同一数据来源。关键数据与结论仍已为你标出。')));
    }
    const badge = langBadge(data, () => runHighlights(true));
    if (badge) body.append(badge);
    body.append(...entries.map(highlightCard));
  }
  return body;
}

// ---------- notes (achievements & limitations) ----------
function renderPanesEmpty() {
  $('#pane-notes').replaceChildren(h('div', { class: 'pane-empty' }, h('h3', {}, t('还没有打开论文')), h('p', {}, t('导入论文后，这里会给出主要成就与局限的评注。')),
    h('button', { class: 'btn ghost', onclick: openImport }, t('导入论文'))));
  renderCardEmpty();
  renderToc();
}

function notesHeader(p) {
  return h('div', { class: 'index-card plain' },
    h('p', { class: 'label-caps' }, t('论文评注')),
    texElement('h2', { class: 'notes-title', style: 'margin-top:4px' }, p.title || t('未命名论文')),
    h('div', { class: 'disc-row' }, discChips(p)),
    h('p', { class: 'hint', style: 'margin-top:8px' }, [
      p.stats?.pages && t('{0} 页', p.stats.pages), p.stats?.words && t('约 {0} 词', p.stats.words.toLocaleString()),
      p.outline?.length && t('{0} 个章节', p.outline.length), p.references?.length && t('{0} 条参考文献', p.references.length),
    ].filter(Boolean).join(' · ')));
}

function renderNotes(opts) {
  if (opts) highlightState.overview = opts;
  opts = highlightState.overview;
  const p = displayedPaper(); if (!p) return;
  const pane = $('#pane-notes');
  const isOverview = highlightState.tab === 'overview';
  const focusedMode = document.activeElement?.closest('#notes-mode button')?.dataset.mode;
  const select = (mode, focus = true) => {
    highlightState.tab = mode;
    renderNotes();
    if (focus) $('#notes-mode [aria-selected="true"]')?.focus({ preventScroll: true });
    if (mode === 'highlights') drawSpotlightLine();
  };
  const modes = h('div', { id: 'notes-mode', class: 'seg', role: 'tablist', 'aria-label': t('论文评注'),
    onkeydown: event => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      select(event.key === 'Home' || (event.key !== 'End' && !isOverview) ? 'overview' : 'highlights');
    },
  }, [['overview', t('概览')], ['highlights', t('标重点')]].map(([mode, name]) => h('button', {
    type: 'button', role: 'tab', id: 'notes-tab-' + mode, dataset: { mode },
    'aria-selected': String(highlightState.tab === mode), 'aria-controls': 'notes-' + mode,
    tabindex: highlightState.tab === mode ? '0' : '-1', onclick: () => select(mode),
  }, name)));
  const wrap = h('div', { class: 'notes', id: 'notes-overview', role: 'tabpanel',
    'aria-labelledby': 'notes-tab-overview', hidden: !isOverview }, notesHeader(p));
  const a = p.analysis;
  if (opts.loading) {
    wrap.append(h('div', { class: 'index-card' },
      ...[t('主要成就'), t('局限与边界')].map(tv => h('div', { class: 'card-sec' }, h('h3', {}, tv), h('div', { class: 'skeleton' }, h('i'), h('i'), h('i')))),
      h('p', { class: 'status-line', id: 'notes-status' }, t('正在通读摘要与正文，提炼成就与局限…'),
        h('button', { class: 'btn link', onclick: () => state.noteCtl?.abort() }, t('取消')))));
  } else if (opts.error) {
    wrap.append(renderIssue(opts.error));
  } else if (!a) {
    const ok = llm.hasKey();
    wrap.append(h('div', { class: 'pane-empty' }, h('h3', {}, t('尚未生成论文评注')),
      h('p', {}, t('评注会提炼这篇论文的主要成就与方法局限，帮你快速把握阅读重点。')),
      h('button', { class: 'btn ghost', onclick: ok ? runAnalysis : openSettings }, ok ? t('生成评注') : t('先配置 API'))));
  } else {
    const card = h('div', { class: 'index-card' + (opts.reveal ? ' card-enter' : '') });
    const body = h('div', { class: opts.reveal ? 'reveal' : '' });
    const badge = langBadge(a, runAnalysis);
    if (badge) body.append(badge);
    if (a.oneLine) body.append(h('p', { class: 'one-line' }, a.oneLine));
    if (a.problem || a.method) body.append(h('div', { class: 'card-sec' }, h('h3', {}, t('问题与方法')),
      a.problem ? h('p', {}, a.problem) : null, a.method ? h('p', { style: 'margin-top:var(--space-2)' }, a.method) : null));
    body.append(h('div', { class: 'card-sec' }, h('h3', {}, t('主要成就')),
      h('ol', { class: 'items ach' }, (a.achievements || []).map(x => h('li', {}, h('b', {}, x.title), h('span', {}, x.detail))))));
    body.append(h('div', { class: 'card-sec' }, h('h3', {}, t('局限与边界')),
      h('ol', { class: 'items lim' }, (a.limitations || []).map(x => h('li', {}, h('b', {}, x.title), h('span', {}, x.detail))))));
    if (a.readingTips?.length) body.append(h('div', { class: 'card-sec' }, h('h3', {}, t('阅读建议')), h('ul', {}, a.readingTips.map(tv => h('li', {}, tv)))));
    card.append(body);
    const m = p.analysisMeta || {};
    card.append(h('div', { class: 'card-foot' }, h('button', { class: 'btn ghost sm', onclick: runAnalysis }, t('重新生成')),
      h('span', { class: 'meta' }, [m.model && t('由 {0} 生成', m.model), m.sec && t('耗时 {0}s', m.sec)].filter(Boolean).join(' · '))));
    wrap.append(card);
  }
  const highlights = highlightNotes();
  highlights.id = 'notes-highlights';
  highlights.setAttribute('role', 'tabpanel');
  highlights.setAttribute('aria-labelledby', 'notes-tab-highlights');
  highlights.hidden = isOverview;
  pane.replaceChildren(modes, wrap, highlights);
  slideIndicator(modes, $('[aria-selected="true"]', modes));
  if (focusedMode) $('[data-mode="' + focusedMode + '"]', modes)?.focus({ preventScroll: true });
  if (!pane.hidden && (opts.reveal || !isOverview)) {
    staggerIn(isOverview ? $$('.items li, .notes ol:not(.items) li', wrap) : [...highlights.children]);
  }
}

async function runAnalysis() {
  const p = state.paper; if (!p) return;
  if (!llm.hasKey()) { openSettings(); return; }
  state.noteCtl?.abort();
  const ctl = state.noteCtl = new AbortController();
  const db = rawStore.currentDatabase();
  renderNotes({ loading: true });
  if ($('#pane-card').hidden && $('#pane-vocab').hidden) switchTab('notes');
  const t0 = Date.now();
  const timer = setInterval(() => {
    const seconds = Math.round((Date.now() - t0) / 1000);
    const label = $('#notes-status')?.firstChild;
    if (label && seconds >= 10) label.textContent = t('正在通读摘要与正文，提炼成就与局限… 已用时 {0}s', seconds);
  }, 500);
  const timeout = startLlmTimeout(ctl);
  const isCurrent = () => state.paper === p && state.noteCtl === ctl;
  try {
    const a = await llm.analyzePaper(p, { signal: ctl.signal });
    ctl.signal.throwIfAborted();
    if (!isCurrent()) return;
    p.analysis = a;
    p.analysisMeta = { model: llm.loadSettings().model, sec: Math.round((Date.now() - t0) / 1000) };
    if (Array.isArray(a.disciplines) && a.disciplines.length) p.disciplinesLLM = a.disciplines.filter(d => d && (d.zh || d.ja)).slice(0, 3);
    await updateReaderPaper(p.id, db, fresh => ({ ...fresh, analysis: a, analysisMeta: p.analysisMeta, disciplinesLLM: p.disciplinesLLM }));
    if (!isCurrent() || ctl.signal.aborted) return;
    renderNotes({ reveal: true });
    $('#flow-disc')?.replaceChildren(...discChips(p));
    renderToc();
    toast(t('论文评注已生成'));
  } catch (error) {
    if (!isCurrent()) return;
    if (ctl.signal.aborted && ctl.signal.reason !== 'timeout') {
      renderNotes({ error: { msg: t('已取消生成评注。'), action: [t('生成评注'), runAnalysis] } });
    } else {
      renderNotes({ error: llmIssue(error, ctl, runAnalysis, t('无法生成评注。请检查网络和 API 设置后重试。')) });
    }
  } finally { clearInterval(timer); clearTimeout(timeout); }
}

// ---------- vocabulary pane ----------
function statusOf(e) {
  const c = e.srs || srs.newCard(0);
  if (srs.isDue(c)) return { t: t('待复习'), due: true };
  const days = Math.ceil((c.due - Date.now()) / 86400000);
  if (c.interval >= 30) return { t: t('已掌握') };
  return { t: days <= 1 ? t('明天') : t('{0} 天后', days) };
}

function renderVocab() {
  const pane = $('#pane-vocab');
  const restoreSearchFocus = document.activeElement?.getAttribute('aria-label') === t('搜索收藏词');
  const all = [...state.vocab.values()];
  const mine = state.paper ? all.filter(w => w.paperId === state.paper.id) : [];
  if (!all.length) {
    pane.replaceChildren(h('div', { class: 'pane-empty' }, h('h3', {}, t('还没有收藏的词')),
      h('p', {}, t('读论文时框选生词，在词卡右上角点「收藏」，它会连同原句一起存到这里。')),
      state.paper ? h('button', { class: 'btn ghost', onclick: () => { switchTab('card'); $('#reader').focus(); } }, t('返回论文'))
        : h('button', { class: 'btn ghost', onclick: openImport }, t('导入论文'))));
    return;
  }
  const filterButton = (filter, label) => h('button', { role: 'tab', dataset: { vocabFilter: filter }, onclick: () => {
    state.vocabFilter = filter;
    renderVocab();
  } }, label);
  const existingTools = $('.vocab-tools', pane);
  const seg = existingTools?.querySelector('.seg') || h('div', { class: 'seg', role: 'tablist', 'aria-label': t('收藏词范围') },
    filterButton('all', t('全部')), filterButton('mine', t('本文')));
  const [allButton, mineButton] = $$('button', seg);
  allButton.textContent = t('全部 {0}', all.length);
  mineButton.textContent = t('本文 {0}', mine.length);
  mineButton.disabled = !state.paper;
  for (const button of [allButton, mineButton]) button.setAttribute('aria-selected', String(button.dataset.vocabFilter === state.vocabFilter));
  const search = h('input', { class: 'input', placeholder: t('搜单词、释义或学科…'), value: state.vocabQuery, 'aria-label': t('搜索收藏词') });
  search.addEventListener('input', () => { state.vocabQuery = search.value; renderList(); });
  const ul = h('ul', { class: 'vocab-list' });
  const oldSearch = existingTools?.querySelector('input');
  const foot = h('div', { class: 'card-foot', style: 'border:0' },
    h('button', { class: 'btn ghost sm', onclick: openReview }, t('开始复习')),
    h('button', { class: 'btn ghost sm', onclick: exportVocab }, t('导出 CSV')));
  function renderList() {
    const q2 = state.vocabQuery.toLowerCase();
    const items = (state.vocabFilter === 'mine' ? mine : all).filter(w => !q2 || [w.word, w.meaning, w.domain, w.discipline].some(x => (x || '').toLowerCase().includes(q2)));
    ul.replaceChildren(...items.map(w => {
      const st = statusOf(w);
      return h('li', { class: 'vocab-item', tabindex: '0', onclick: () => showSavedCard(w), onkeydown: e => { if (e.target === e.currentTarget && e.key === 'Enter') showSavedCard(w); } },
        h('span', { class: 'w' }, w.display || w.word),
        h('span', { class: 'st' + (st.due ? ' due' : '') }, st.t),
        h('button', { class: 'btn ghost sm del', title: t('移出收藏词'), onclick: async ev => {
          ev.stopPropagation();
          await store.deleteWord(w.word); await refreshVocab();
          toast(t('已将「{0}」移出收藏词', w.display || w.word), { label: t('撤销'), run: async () => { await store.updateWord(w); await refreshVocab(); } });
        } }, t('移出')),
        h('span', { class: 'm' }, (tx => [tx?.meaning || (w.meaning ? t('（{0}释义）', t(langMeta(w.lang || 'zh-CN').label)) : t('（未解析）')), tx?.domain].filter(Boolean).join(' · '))(wordText(w).text)));
    }));
    if (!items.length) ul.append(h('li', { class: 'pane-empty' },
      h('p', { class: 'hint' }, t('没有匹配的词。可以清空筛选，查看全部收藏词。')),
      h('button', { class: 'btn ghost sm', onclick: () => {
        state.vocabFilter = 'all'; state.vocabQuery = '';
        renderVocab();
        $('#pane-vocab input').focus();
      } }, t('清空筛选'))));
  }
  renderList();
  if (existingTools) {
    oldSearch.replaceWith(search);
    $('.vocab-list', pane).replaceWith(ul);
    $('.card-foot', pane).replaceWith(foot);
  } else {
    pane.replaceChildren(h('div', { class: 'vocab-tools' }, seg, search), ul, foot);
  }
  slideIndicator(seg, $('[aria-selected="true"]', seg));
  if (!pane.hidden) staggerIn(ul.children);
  if (restoreSearchFocus) search.focus();
}

function exportVocab() {
  const rows = [['word', 'phonetic', 'pos', 'meaning', 'domain', 'role', 'context', 'paper']];
  for (const w of state.vocab.values()) rows.push([w.display || w.word, w.phonetic, w.pos, w.meaning, w.domain, w.role, w.context, w.paperTitle]);
  const csv = '﻿' + rows.map(r => r.map(c => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
  const a = h('a', { href: URL.createObjectURL(new Blob([csv], { type: 'text/csv' })), download: 'marginalia-vocab.csv' });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ---------- folders ----------
// Folder names live on each paper (paper.folders, synced with the library). The list of names is
// the union of those plus empty folders kept per account in localStorage.
const RESERVED_FOLDERS = [t('全部'), t('未归档')];
const foldersKey = () => 'marginalia.folders.' + rawStore.currentDatabase();
function folderList() {
  let saved = [];
  try { saved = JSON.parse(localStorage.getItem(foldersKey()) || '[]'); } catch {}
  const used = (state.shelf || []).flatMap(p => p.folders || []);
  return [...new Set([...saved, ...used])].sort((a, b) => a.localeCompare(b, 'zh-CN'));
}
function saveFolderList(list, { stamp = true } = {}) { localStorage.setItem(foldersKey(), JSON.stringify([...new Set(list)])); if (stamp) touchAccountSettings('folders'); }
function folderNameError(name, { except = null } = {}) {
  if (!name) return t('请输入文件夹名称。');
  if (name.length > 24) return t('文件夹名称最多 24 个字。');
  if (RESERVED_FOLDERS.includes(name)) return t('「{0}」为系统筛选名称，请使用其他名称。', name);
  if (name !== except && folderList().includes(name)) return t('已经存在名为「{0}」的文件夹，请换一个名称。', name);
  return '';
}
function addFolder(name) { saveFolderList([...folderList(), name]); }
async function renameFolder(from, to) {
  saveFolderList(folderList().map(f => f === from ? to : f));
  for (const p of state.shelf.filter(p => p.folders?.includes(from))) {
    await store.setPaperFolders(p.id, p.folders.map(f => f === from ? to : f));
  }
  await refreshShelfCount({ repaint: false });
}
async function removeFolder(name) {
  saveFolderList(folderList().filter(f => f !== name));
  for (const p of state.shelf.filter(p => p.folders?.includes(name))) {
    await store.setPaperFolders(p.id, p.folders.filter(f => f !== name));
  }
  await refreshShelfCount({ repaint: false });
}

// Inline "new folder" row: input + 创建 + 取消, Enter submits, Esc cancels.
function newFolderRow({ placeholder = t('输入文件夹名称，如 精读、多模态'), submit = t('创建'), onDone, onCancel, autofocus = true }) {
  const input = h('input', { class: 'input', placeholder, maxlength: '24', 'aria-label': t('文件夹名称') });
  const msg = h('p', { class: 'form-msg bad', role: 'status' });
  const go = () => {
    const name = input.value.trim();
    const err = folderNameError(name);
    if (err) { msg.textContent = err; input.focus(); return; }
    addFolder(name);
    onDone(name);
  };
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); go(); }
    if (e.key === 'Escape' && onCancel) { e.preventDefault(); e.stopPropagation(); onCancel(); }
  });
  const row = h('div', { class: 'folder-new' }, h('div', { class: 'input-row' }, input,
    h('button', { type: 'button', class: 'btn ghost sm', onclick: go }, submit),
    onCancel ? h('button', { type: 'button', class: 'btn link', onclick: onCancel }, t('取消')) : null), msg);
  if (autofocus) setTimeout(() => input.focus(), 0);
  return row;
}

// Multi-select popover anchored to a button. onChange(list) runs on every tick (or once, on confirm).
let openPopover = null;
let folderOutside, folderClosed, finishFolderExit;
function closeFolderPopover({ immediate = false } = {}) {
  if (immediate) finishFolderExit?.();
  const pop = openPopover;
  if (!pop) return;
  openPopover = null;
  folderOutside?.abort();
  const closed = folderClosed;
  folderClosed = null;
  shelf.editingMembership = false;
  pop.inert = true;
  const finish = () => {
    if (finishFolderExit !== finish) return;
    finishFolderExit = null;
    pop.remove();
    closed?.();
  };
  finishFolderExit = finish;
  if (immediate) finish();
  else motion(pop, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.94) translateY(4px)' }],
    { duration: 120, easing: outEase }).then(finish);
}
function folderPopover(anchor, selected, { onChange, confirmLabel = null, onConfirm = null, onClose = null } = {}) {
  closeFolderPopover({ immediate: true });
  const chosen = new Set(selected);
  const pop = h('div', { class: 'folder-pop', role: 'dialog', 'aria-label': t('所属文件夹') });
  const paint = () => {
    const names = folderList();
    const list = names.length
      ? h('div', { class: 'folder-checks' }, names.map(name => h('label', { class: 'check' },
          h('input', { type: 'checkbox', checked: chosen.has(name), onchange: e => {
            e.target.checked ? chosen.add(name) : chosen.delete(name);
            if (!onConfirm) onChange?.([...chosen]);
          } }), h('span', {}, name))))
      : h('p', { class: 'hint' }, t('还没有自定义文件夹，在下方新建一个即可开始整理。'));
    const add = newFolderRow({ placeholder: t('新建文件夹并放入…'), submit: t('新建'), autofocus: !names.length, onDone: name => {
      chosen.add(name);
      if (!onConfirm) onChange?.([...chosen]);
      paint();
    } });
    pop.replaceChildren(
      h('p', { class: 'label-caps' }, t('所属文件夹')),
      h('p', { class: 'hint' }, t('一篇论文可同时放入多个文件夹')),
      list, add,
      h('div', { class: 'row end' },
        onConfirm ? h('button', { type: 'button', class: 'btn primary sm', onclick: () => { closeFolderPopover(); onConfirm([...chosen]); } }, confirmLabel || t('完成'))
          : h('button', { type: 'button', class: 'btn ghost sm', onclick: closeFolderPopover }, t('完成'))));
  };
  paint();
  // Inside a modal dialog the popover must live in the dialog's top layer.
  (anchor.closest('dialog') || document.body).append(pop);
  const r = anchor.getBoundingClientRect();
  const w = 260;
  pop.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left)) + 'px';
  const ph = pop.offsetHeight;
  const up = r.bottom + 6 + ph > innerHeight && r.top - 6 - ph > 0;
  pop.style.top = (up ? r.top - 6 - ph : Math.min(r.bottom + 6, Math.max(8, innerHeight - ph - 8))) + 'px';
  pop.style.transformOrigin = up ? 'left bottom' : 'left top';
  openPopover = pop;
  folderClosed = onClose;
  motion(pop, [{ opacity: 0, transform: 'scale(.94) translateY(4px)' }, { opacity: 1, transform: 'none' }],
    { duration: 170, easing: revealEase });
  ($('input[type="checkbox"]', pop) || $('input', pop))?.focus({ preventScroll: true });
  folderOutside = new AbortController();
  const signal = folderOutside.signal;
  document.addEventListener('pointerdown', e => {
    if (!pop.contains(e.target) && !anchor.contains(e.target)
        && !e.target.closest('.book, .desk-book, .bookplate .btn.primary')) closeFolderPopover();
  }, { capture: true, signal });
  anchor.closest('dialog')?.addEventListener('close', closeFolderPopover, { once: true, signal });
  pop.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); closeFolderPopover(); anchor.focus(); } });
  return pop;
}

// Folder chips in the import dialog: which folders the next import goes into.
function renderImportFolders() {
  const box = $('#import-folders');
  if (!box) return;
  const chosen = new Set(state.importFolders || []);
  const names = folderList();
  const chips = names.map(name => h('button', { type: 'button', class: 'chip toggle', 'aria-pressed': String(chosen.has(name)), onclick: () => {
    chosen.has(name) ? chosen.delete(name) : chosen.add(name);
    state.importFolders = [...chosen];
    renderImportFolders();
  } }, name));
  const add = h('button', { type: 'button', class: 'btn link', onclick: () => {
    box.append(newFolderRow({ onDone: name => { state.importFolders = [...chosen, name]; renderImportFolders(); }, onCancel: renderImportFolders }));
    add.hidden = true;
  } }, t('+ 新建'));
  box.replaceChildren(h('span', { class: 'label' }, t('放入文件夹（可多选，不选则进入未归档）')), h('div', { class: 'chips' }, chips, add));
}

// ---------- shelf with folders ----------
function paintShelf({ creating = false, renaming = false, transition = false, focusFilter = false, initial = false } = {}) {
  const list = state.shelf || [];
  const box = $('#shelf-folders');
  const names = folderList();
  if (!['all', 'unfiled', ...names].includes(state.shelfFilter)) state.shelfFilter = 'all';
  const filter = state.shelfFilter;

  const count = name => list.filter(p => p.folders?.includes(name)).length;
  const unfiled = list.filter(p => !p.folders?.length).length;
  const tab = (key, label, n) => h('button', { type: 'button', class: 'folder-tab', dataset: { filter: key }, 'aria-pressed': String(filter === key),
    onclick: () => { state.shelfFilter = key; paintShelf({ transition: true, focusFilter: true }); } }, label, h('span', { class: 'n' }, String(n)));
  const limit = state.showAllFolders ? names.length : 7;
  const shownFolders = names.slice(0, limit);
  if (names.includes(filter) && !shownFolders.includes(filter)) shownFolders.push(filter);
  const tabs = h('div', { class: 'folder-tabs', role: 'toolbar', 'aria-label': t('按文件夹筛选') },
    tab('all', t('全部'), list.length), tab('unfiled', t('未归档'), unfiled),
    names.length ? h('span', { class: 'sep', 'aria-hidden': 'true' }) : null,
    shownFolders.map(n => tab(n, n, count(n))),
    names.length > 7 ? h('button', { type: 'button', class: 'btn link', onclick: () => { state.showAllFolders = !state.showAllFolders; paintShelf(); } },
      state.showAllFolders ? t('收起文件夹') : t('展开全部文件夹（+{0}）', names.length - 7)) : null);
  tabs.append(h('button', { type: 'button', class: 'btn ghost sm', onclick: () => paintShelf({ creating: true }) }, t('+ 新建文件夹')));
  const parts = [];
  if (creating) parts.push(newFolderRow({ onDone: name => { state.shelfFilter = name; paintShelf({ transition: true, focusFilter: true }); toast(t('已新建文件夹「{0}」', name)); }, onCancel: () => paintShelf() }));
  const custom = filter !== 'all' && filter !== 'unfiled';
  if (custom && renaming) {
    const input = h('input', { class: 'input', value: filter, maxlength: '24', 'aria-label': t('新的文件夹名称') });
    const msg = h('p', { class: 'form-msg bad', role: 'status' });
    const save = async () => {
      const to = input.value.trim();
      if (to === filter) { paintShelf(); return; }
      const err = folderNameError(to, { except: filter });
      if (err) { msg.textContent = err; input.focus(); return; }
      await renameFolder(filter, to);
      state.shelfFilter = to;
      paintShelf({ transition: true, focusFilter: true });
      toast(t('已将文件夹重命名为「{0}」', to));
    };
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); save(); }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); paintShelf(); }
    });
    parts.push(h('div', { class: 'folder-bar' }, h('div', { class: 'input-row' }, input,
      h('button', { type: 'button', class: 'btn ghost sm', onclick: save }, t('保存')),
      h('button', { type: 'button', class: 'btn link', onclick: () => paintShelf() }, t('取消'))), msg));
    setTimeout(() => { input.focus(); input.select(); }, 0);
  } else if (custom) {
    const n = count(filter);
    parts.push(h('div', { class: 'folder-bar' }, h('span', {}, t('{0} · {1} 篇', filter, n)), h('span', { class: 'spacer' }),
      h('button', { type: 'button', class: 'btn link', onclick: () => paintShelf({ renaming: true }) }, t('重命名')),
      h('button', { type: 'button', class: 'btn link danger', onclick: async () => {
        const ok = await confirmDlg(t('删除文件夹「{0}」？', filter),
          n ? t('里面的 {0} 篇论文不会被删除，仍保留在书架中；未归入其他文件夹的论文会回到「未归档」。', n) : t('这个文件夹里目前没有论文，删除后无法恢复。'),
          t('删除文件夹'), t('取消'));
        if (!ok) return;
        const name = filter;
        await removeFolder(name);
        state.shelfFilter = 'all';
        paintShelf({ transition: true, focusFilter: true });
        toast(t('已删除文件夹「{0}」，论文均已保留在书架中', name));
      } }, t('删除文件夹'))));
  }
  const previous = document.activeElement;
  box.replaceChildren(tabs);
  $('#shelf-folder-edit').replaceChildren(...parts);
  if (focusFilter || previous?.dataset.filter) {
    $$('.folder-tab', box).find(button => button.dataset.filter === (focusFilter ? filter : previous.dataset.filter))?.focus({ preventScroll: true });
  }
  if (!creating && !renaming) paintShelfRows({ transition, initial });
}

const shelf = {
  sort: 'recent', query: '', width: 0, rows: [], buttons: new Map(), papers: new Map(),
  focusId: null, anchor: null, lifted: null, hoverTimer: 0, hideTimer: 0,
  exits: new Set(), editingMembership: false, rendered: false,
};
const shelfGap = 4;
const shelfInset = 34;
const paperDiscipline = p => discLabel(p.disciplinesLLM?.[0] || p.disciplines?.[0]) || t('未分类');
const paperProgress = p => Math.max(0, Math.min(1, Number(p.progress) || 0));
const readPercent = p => t('已读 {0}%', Math.round(paperProgress(p) * 100));
const authorLine = p => Array.isArray(p.authors) ? p.authors.map(a => a?.name || a).join(', ') : p.authors;

function openShelf() {
  goHome({ scrollToShelf: true });
}

function bindBookshelf() {
  const grid = $('#shelf-rows'), card = $('#bookplate');
  const resize = new ResizeObserver(() => {
    clearTimeout(shelf.resizeTimer);
    shelf.resizeTimer = setTimeout(() => {
      const width = grid.clientWidth;
      if (width && width !== shelf.width && !bookScene) paintShelfRows();
    }, 120);
  });
  resize.observe(grid);
  grid.addEventListener('keydown', shelfKey);
  grid.addEventListener('focusout', scheduleBookplateClose);
  card.addEventListener('pointerenter', () => clearTimeout(shelf.hideTimer));
  card.addEventListener('pointerleave', scheduleBookplateClose);
  card.addEventListener('focusout', scheduleBookplateClose);
  card.addEventListener('keydown', e => {
    const back = e.key === 'Tab' && e.shiftKey && e.target === $('button', card);
    const forward = e.key === 'Tab' && !e.shiftKey && e.target === $$('button', card).at(-1);
    if (e.key !== 'Escape' && !back && !forward) return;
    e.preventDefault();
    e.stopPropagation();
    if (forward) {
      closeBookplate();
      const recommendations = $('#home-recs');
      ($('button:not(:disabled), a[href]', recommendations) || recommendations).focus();
      return;
    }
    const anchor = shelf.anchor;
    if (anchor) restoreShelfFocus(anchor);
    if (!back) closeBookplate();
  });
  document.addEventListener('pointerdown', e => {
    if (!e.target.closest('#bookplate, .book') && !shelf.editingMembership) closeBookplate();
  }, true);
  window.addEventListener('scroll', positionBookplate, { capture: true, passive: true });
  window.addEventListener('resize', positionBookplate);
  $('#shelf-query').addEventListener('input', e => {
    shelf.query = e.target.value;
    filterShelf();
  });
  $('#shelf-sort').addEventListener('change', e => {
    shelf.sort = e.target.value;
    paintShelfRows({ transition: true });
  });
}

function makeSpine(paper, metrics) {
  const progress = paperProgress(paper);
  const title = plainTex(paper.title) || t('未命名论文');
  const foot = spineFoot(paper, metrics.width);
  let pressTimer;
  let previewed = false;
  const button = h('button', {
    type: 'button', class: 'book', role: 'gridcell', tabindex: '-1', dataset: { id: paper.id, band: metrics.band },
    'aria-label': [title, paper.stub ? t('正文待同步') : null, progress ? readPercent(paper) : null].filter(Boolean).join(' · '),
    'aria-keyshortcuts': 'Enter Space F Delete', 'aria-controls': 'bookplate',
    onfocus: () => {
      setShelfFocus(button);
      if (!restoringShelfFocus && button.matches(':focus-visible')) showBookplate(paper, button);
    },
    onpointerenter: e => { if (e.pointerType !== 'touch') showBookplate(paper, button); },
    onpointerleave: () => { clearTimeout(pressTimer); scheduleBookplateClose(); },
    onpointerdown: e => {
      previewed = false;
      if (e.pointerType === 'mouse') return;
      clearTimeout(pressTimer);
      pressTimer = setTimeout(() => {
        if (!button.isConnected) return;
        previewed = true;
        showBookplate(paper, button, true);
        shelf.pinned = button;
      }, 440);
    },
    onpointerup: () => clearTimeout(pressTimer),
    onpointercancel: () => clearTimeout(pressTimer),
    oncontextmenu: e => {
      if (e.pointerType === 'mouse') return;
      e.preventDefault();
      previewed = true;
      showBookplate(paper, button, true);
      shelf.pinned = button;
    },
    onclick: () => { if (!previewed) openBook(paper, button); previewed = false; },
  }, h('span', { class: 'spine-title', 'aria-hidden': 'true' }, spineTitle(title) || title),
    h('span', { class: 'spine-head', 'aria-hidden': 'true' }, spineYear(paper)),
    h('span', { class: 'spine-foot', title: foot.text, 'aria-hidden': 'true', style: `--foot-size:${foot.size}px;--foot-track:${foot.tracking}em` },
      foot.lines.map(line => h('span', {}, line))),
    h('span', { class: 'spine-ribbon', 'aria-hidden': 'true', hidden: !progress }));
  for (const [name, value] of Object.entries({
    '--spine-width': `${metrics.width}px`, '--spine-height': `${metrics.height}px`,
    '--spine-cloth': metrics.color, '--spine-ink': metrics.textColor, '--ribbon-length': `${12 + progress * 30}px`,
  })) button.style.setProperty(name, value);
  button.classList.toggle('book-wide', metrics.width >= 46);
  button.classList.toggle('book-stub', !!paper.stub);
  button.classList.toggle('book-finished', progress >= .95);
  button.classList.toggle('book-current', paper.id === (state.paper?.id || shelf.currentId));
  return button;
}

let restoringShelfFocus = false;
function restoreShelfFocus(target) {
  restoringShelfFocus = true;
  try { target.focus({ preventScroll: true }); }
  finally { restoringShelfFocus = false; }
}

function setShelfFocus(book) {
  if (shelf.focusId !== book.dataset.id) shelf.buttons.get(shelf.focusId)?.setAttribute('tabindex', '-1');
  shelf.focusId = book.dataset.id;
  book.tabIndex = 0;
}

function shelfKey(e) {
  const active = e.target.closest('.book');
  if (!active || e.altKey || e.ctrlKey || e.metaKey || e.isComposing) return;
  const key = e.key;
  const index = Number(active.dataset.row);
  const row = shelf.rows[index];
  const column = row.findIndex(item => item.el === active);
  let next;
  switch (key) {
    case 'ArrowLeft': next = row[column - 1]; break;
    case 'ArrowRight': next = row[column + 1]; break;
    case 'ArrowUp': next = nearestInRow(shelf.rows, index - 1, row[column].x); break;
    case 'ArrowDown': next = nearestInRow(shelf.rows, index + 1, row[column].x); break;
    case 'Home': next = row[0]; break;
    case 'End': next = row.at(-1); break;
    case 'Enter':
    case ' ': if (!e.repeat) active.click(); break;
    case 'f':
    case 'F':
      if (!e.repeat) {
        showBookplate(shelf.papers.get(shelf.focusId), active, true);
        editBookFolders(shelf.papers.get(shelf.focusId), active);
      }
      break;
    case 'Delete': if (!e.repeat) removeBook(shelf.papers.get(shelf.focusId)); break;
    case 'Escape': closeBookplate(); break;
    case 'Tab':
      if (e.shiftKey || shelf.anchor !== active) return;
      if ($('#bookplate').hidden) showBookplate(shelf.papers.get(active.dataset.id), active, true);
      $('#bookplate button')?.focus();
      break;
    default: return;
  }
  e.preventDefault();
  e.stopPropagation();
  if (next && next.el !== active) {
    // Key repeats navigate the final geometry immediately, even mid-FLIP.
    stopShelfMotion();
    closeBookplate({ immediate: true });
    next.el.focus();
  }
}

function stopShelfMotion() {
  for (const book of shelf.buttons.values()) for (const animation of book.getAnimations()) animation.cancel();
  for (const ghost of shelf.exits) ghost.remove();
  shelf.exits.clear();
}

function shelfPositions() {
  const positions = new Map();
  const top = Math.max(0, $('#reader').getBoundingClientRect().top);
  for (const layer of $$('#shelf-rows > .shelf-layer')) {
    const bounds = layer.getBoundingClientRect();
    if (bounds.bottom < top || bounds.top > innerHeight) continue;
    for (const el of $$('.book', layer)) {
      const rect = el.getBoundingClientRect();
      if (rect.width && rect.bottom >= top && rect.top <= innerHeight) {
        const style = getComputedStyle(el);
        positions.set(el.dataset.id, { el, rect, opacity: style.opacity, transform: style.transform });
      }
    }
  }
  return positions;
}

function animateShelfRows(previous, initial) {
  let entered = 0;
  for (const [id, { el, rect }] of shelfPositions()) {
    const before = previous.get(id)?.rect;
    previous.delete(id);
    const dx = before ? before.left - rect.left : 0;
    const dy = before ? before.top - rect.top : 12;
    if (before && Math.abs(dx) + Math.abs(dy) < 1) continue;
    const delay = before || reduced() ? 0 : Math.min(entered++, 8) * (initial ? 28 : 18);
    const duration = initial ? Math.min(240, 420 - delay) : 260 - delay;
    motion(el, [{ transform: `translate(${dx}px,${dy}px)`, opacity: before ? Number(getComputedStyle(el).opacity) : 0 },
      { transform: 'none', opacity: Number(getComputedStyle(el).opacity) }],
    { duration, delay, easing: revealEase });
  }
  for (const [id, { el, rect, opacity }] of previous) {
    if (shelf.buttons.has(id)) continue;
    const ghost = el.cloneNode(true);
    ghost.classList.add('book-exit');
    ghost.inert = true;
    ghost.setAttribute('aria-hidden', 'true');
    const viewport = $('#reader').getBoundingClientRect();
    ghost.style.setProperty('--book-exit-clip', `inset(${Math.max(0, viewport.top - rect.top, -rect.top)}px 0 ${Math.max(0, rect.bottom - innerHeight, rect.bottom - viewport.bottom)}px)`);
    Object.assign(ghost.style, {
      left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px`,
    });
    document.body.append(ghost);
    shelf.exits.add(ghost);
    motion(ghost, [{ opacity: Number(opacity), transform: 'none' },
      { opacity: 0, transform: 'translateY(10px)' }], { duration: 110, easing: outEase })
      .then(() => { ghost.remove(); shelf.exits.delete(ghost); });
  }
}

function shelfLabel(group) {
  return h('div', { class: 'shelf-plaque', 'aria-hidden': 'true' },
    number(`${group.roman}.`), ' ', group.label, ' · ', number(String(group.papers.length).padStart(2, '0')));
}

function shelfLayer(cells, plaque = null, label = null) {
  return h('div', { class: 'shelf-layer', role: 'row', 'aria-label': label },
    plaque, h('div', { class: 'shelf-spines', role: 'presentation' }, cells));
}

function emptyShelf(filter) {
  if (!state.shelf.length) {
    return [shelfLayer(h('div', { class: 'shelf-empty-content', role: 'gridcell' },
      h('span', { class: 'ghost-book', 'aria-hidden': 'true' }, t('待上架')),
      h('div', { class: 'shelf-empty-copy' }, h('h3', {}, t('书架还空着')), h('p', {}, t('导入的论文会立在这里。')),
        h('div', { class: 'row' }, h('button', { class: 'btn primary', onclick: openImport }, t('导入第一篇论文')),
          h('button', { class: 'btn ghost', onclick: () => openSearch() }, t('去找论文')))))),
      shelfLayer(h('span', { role: 'gridcell', 'aria-hidden': 'true' }))];
  }
  const unfiled = filter === 'unfiled';
  return [shelfLayer(h('div', { class: 'shelf-empty-content', role: 'gridcell' },
    h('div', { class: 'shelf-empty-copy' },
      h('h3', {}, unfiled ? t('所有论文都已归入文件夹') : t('「{0}」里还没有论文', filter)),
      h('p', {}, unfiled ? t('你可以切回「全部」浏览书架，或点开各个文件夹查看。') : t('在「全部」里打开论文的藏书签，点「文件夹」即可把它放进这里。')),
      h('button', { class: 'btn ghost', onclick: () => { state.shelfFilter = 'all'; paintShelf({ transition: true, focusFilter: true }); } }, t('查看全部论文')))))];
}

function paintShelfRows({ transition = false, initial = false } = {}) {
  const grid = $('#shelf-rows');
  const width = grid.clientWidth;
  if (!width) return;
  const active = document.activeElement;
  const hadFocus = grid.contains(active) && active.matches('.book');
  const previous = transition ? shelfPositions() : null;
  const oldOrder = [...shelf.buttons.keys()], oldIndex = oldOrder.indexOf(shelf.focusId);
  closeBookplate({ immediate: true });
  stopShelfMotion();
  shelf.width = width;
  shelf.rows = [];
  shelf.buttons.clear();
  shelf.papers.clear();
  const filter = state.shelfFilter || 'all', folders = folderList();
  const groups = groupShelves(state.shelf, { filter, folders, sort: shelf.sort });
  const plaques = filter === 'all' && folders.length;
  const layers = [];
  for (const group of groups) {
    const metrics = group.papers.map(spineMetrics);
    const rows = packRows(metrics.map(book => book.width), Math.max(0, width - shelfInset * 2), shelfGap);
    rows.forEach((indices, i) => {
      let left = shelfInset;
      const row = indices.map(index => {
        const paper = group.papers[index], metricsForBook = metrics[index];
        const el = makeSpine(paper, metricsForBook);
        el.dataset.row = shelf.rows.length;
        shelf.buttons.set(paper.id, el);
        shelf.papers.set(paper.id, paper);
        const item = { el, x: left + metricsForBook.width / 2 };
        left += metricsForBook.width + shelfGap;
        return item;
      });
      shelf.rows.push(row);
      layers.push(shelfLayer(row.map(item => item.el), plaques && i === 0 ? shelfLabel(group) : null,
        plaques && i === 0 ? t('{0}. {1}，{2} 篇', group.roman, group.label, group.papers.length) : null));
    });
  }
  for (const animation of $('.ghost-book', grid)?.getAnimations() || []) animation.cancel();
  grid.replaceChildren(...(layers.length ? layers : emptyShelf(filter)));
  const ghost = $('.ghost-book', grid);
  if (ghost && !reduced() && !document.hidden) {
    motion(ghost, [{ opacity: .68 }, { opacity: 1 }, { opacity: .68 }], { duration: 2400, iterations: 2 });
  }
  filterShelf({ animated: false });
  if (previous) animateShelfRows(previous, initial);
  const next = shelf.buttons.get(shelf.focusId) || [...shelf.buttons.values()][Math.max(0, Math.min(oldIndex, shelf.buttons.size - 1))];
  if (next) setShelfFocus(next);
  if (hadFocus) restoreShelfFocus(next || $('#bookshelf-title'));
}

function filterShelf({ animated = true } = {}) {
  const query = shelf.query.trim();
  const hits = new Set(query ? groupShelves([...shelf.papers.values()], { query })[0].papers.map(p => p.id) : []);
  const visible = animated ? shelfPositions() : new Map();
  const quiet = reduced();
  const changes = [];
  for (const [id, book] of shelf.buttons) {
    const hit = !!query && hits.has(id);
    const muted = !!query && !hit;
    const wasHit = book.classList.contains('is-match');
    if (wasHit === hit && book.classList.contains('is-muted') === muted) continue;
    changes.push({ book, hit, muted, wasHit, before: visible.get(id) });
  }
  for (const { book, hit, muted } of changes) {
    book.classList.toggle('is-match', hit);
    book.classList.toggle('is-muted', muted);
  }
  for (const { book, hit, muted, wasHit, before } of changes) {
    // Read before the class updates above. Offscreen books only receive the new classes.
    if (!before) continue;
    const opacity = muted && !book.classList.contains('book-lifted') ? .28 : 1;
    const lift = book.matches('.book-current') ? 2 : 8;
    const offset = quiet || hit === wasHit || book.matches('.book-lifted') ? 0 : lift * (hit ? 1 : -1);
    const translate = `translateY(${offset}px)`;
    const transform = before.transform === 'none' ? translate : `${translate} ${before.transform}`;
    motion(book, [{ opacity: Number(before.opacity), transform }, { opacity, transform: 'none' }],
      { duration: muted ? 110 : 260, easing: revealEase, fromCurrent: false });
  }
  $('#shelf-match-status').textContent = query ? (hits.size ? t('{0} 本匹配', hits.size) : t('找不到匹配的书脊')) : '';
}

function liftSpine(book, lift) {
  if (!book?.isConnected || book.classList.contains('book-lifted') === lift) return;
  book.classList.toggle('book-lifted', lift);
  const y = lift ? 14 : -14;
  const angle = lift ? 1.5 : -1.5;
  motion(book, [{ transform: `translateY(${y}px) rotate(${angle}deg)` }, { transform: 'none' }],
    { duration: 180, easing: revealEase });
}

function positionBookplate() {
  const card = $('#bookplate'), anchor = shelf.anchor;
  if (card.hidden || !anchor?.isConnected) return;
  const rect = anchor.getBoundingClientRect();
  const viewport = $('#reader').getBoundingClientRect();
  if (rect.bottom < Math.max(0, viewport.top) || rect.top > innerHeight) {
    if (!shelf.editingMembership) closeBookplate();
    return;
  }
  const width = card.offsetWidth, height = card.offsetHeight;
  const center = rect.left + rect.width / 2;
  const left = Math.max(8, Math.min(innerWidth - width - 8, center - width / 2));
  const header = Math.max(8, Math.min($('.topbar').getBoundingClientRect().bottom + 8, innerHeight - height - 8));
  const upper = rect.top - header >= height + 10 || rect.top - header > innerHeight - rect.bottom;
  const top = upper ? rect.top - height - 10 : rect.bottom + 10;
  card.style.left = `${left}px`;
  card.style.top = `${Math.max(header, Math.min(innerHeight - height - 8, top))}px`;
  card.style.setProperty('--plate-pointer', `${Math.min(width - 14, Math.max(14, center - left))}px`);
  card.dataset.side = upper ? 'above' : 'below';
}

function closeBookplate({ immediate = false } = {}) {
  clearTimeout(shelf.hoverTimer);
  clearTimeout(shelf.hideTimer);
  shelf.anchor?.removeAttribute('aria-describedby');
  const card = $('#bookplate');
  const old = shelf.lifted;
  if (immediate) {
    old?.classList.remove('book-lifted');
    card.hidden = card.inert = true;
    elVisibility.set(card, { visible: false });
    for (const animation of card.getAnimations()) animation.cancel();
  } else {
    liftSpine(old, false);
    showSurface(card, false);
  }
  shelf.anchor = shelf.lifted = shelf.pinned = null;
}

function scheduleBookplateClose() {
  clearTimeout(shelf.hideTimer);
  shelf.hideTimer = setTimeout(() => {
    const card = $('#bookplate'), anchor = shelf.anchor;
    if (!shelf.pinned && !shelf.editingMembership && !card.matches(':hover, :focus-within') && !anchor?.matches(':hover, :focus-visible')) closeBookplate();
  }, 170);
}

function showBookplate(paper, book, immediate = false) {
  if (bookScene || shelf.editingMembership || $('#empty').hidden) return;
  clearTimeout(shelf.hideTimer);
  if (shelf.anchor === book && !immediate) return;
  closeBookplate();
  shelf.anchor = shelf.lifted = book;
  liftSpine(book, true);
  const card = $('#bookplate');
  const show = () => {
    if (shelf.anchor !== book || !book.isConnected || $('#empty').hidden) return;
    paintBookplate(paper, book);
    card.hidden = false;
    positionBookplate();
    if (shelf.anchor !== book) { card.hidden = true; return; }
    showSurface(card, true);
    book.setAttribute('aria-describedby', 'bookplate-summary');
  };
  if (immediate) show();
  else shelf.hoverTimer = setTimeout(show, reduced() ? 0 : 120);
}

function paintBookplate(paper, book) {
  const progress = paperProgress(paper);
  const words = [...state.vocab.values()].filter(word => word.paperId === paper.id).length;
  const meta = [paperDiscipline(paper), sourceLabel(paper), paper.stats?.pages ? t('{0} 页', paper.stats.pages) : t('页数未知')];
  const title = paper.title || t('未命名论文');
  $('#bookplate').replaceChildren(h('div', { class: 'bookplate-body' },
    texElement('h3', {}, title), authorLine(paper) ? h('p', { class: 'bookplate-author' }, authorLine(paper)) : null,
    h('p', { id: 'bookplate-summary' }, meta.join(' · ')),
    h('div', { class: 'bookplate-progress' }, h('span', { class: 'bookplate-track', 'aria-hidden': 'true' },
      h('span', { style: `--read-progress: ${progress}` })), number(readPercent(paper))),
    h('p', {}, t('收藏 {0} 词', words)),
    paper.folders?.length ? h('div', { class: 'bookplate-tags' }, paper.folders.map(name => h('span', { class: 'chip sm' }, name))) : null,
    h('div', { class: 'row' },
      h('button', { type: 'button', class: 'btn primary sm', onclick: () => openBook(paper, book) }, t('打开')),
      h('button', { type: 'button', class: 'btn ghost sm bookplate-folder', onclick: () => editBookFolders(paper, book) }, t('文件夹')),
      h('button', { type: 'button', class: 'btn ghost sm', onclick: () => removeBook(paper) }, t('移除')))));
}

function editBookFolders(paper, book) {
  if (!paper || shelf.editingMembership) return;
  const anchor = $('#bookplate .bookplate-folder') || book;
  let updates = Promise.resolve(), changed = false;
  folderPopover(anchor, paper.folders || [], {
    onChange: list => {
      changed = true;
      updates = updates.then(async () => {
        await store.setPaperFolders(paper.id, list);
        paper.folders = list;
        await refreshShelfCount({ repaint: false });
      }).catch(error => { console.error(error); toast(t('更新所属文件夹失败，请重试。')); });
    },
    onClose: async () => {
      await updates;
      if ($('#empty').hidden || bookScene || shelf.editingMembership) return;
      const lostFocus = document.activeElement === document.body;
      const inPlate = $('#bookplate').contains(document.activeElement);
      if (changed) paintShelf({ transition: true });
      if (lostFocus || (changed && inPlate)) restoreShelfFocus(shelf.buttons.get(paper.id) || $('#bookshelf-title'));
    },
  });
  shelf.editingMembership = true;
}

async function removeBook(paper) {
  if (!paper) return;
  const words = [...state.vocab.values()].filter(w => w.paperId === paper.id).length;
  const ok = await confirmDlg(t('从书架移除《{0}》？', shortTitle(paper.title)), t('正文缓存与论文评注会被删除；你从这篇论文收藏的 {0} 个词会保留在「收藏词」里。', words), t('移除论文'), t('保留'));
  if (!ok) return;
  closeBookplate({ immediate: true });
  if (state.paper?.id === paper.id) { state.cardCtl?.abort(); state.noteCtl?.abort(); }
  clearTimeout(paperTimers.get(paper.id));
  paperTimers.delete(paper.id);
  await store.deletePaper(paper.id);
  if (state.paper?.id === paper.id) resetReader();
  if (shelf.currentId === paper.id) shelf.currentId = null;
  await refreshShelfCount();
  restoreShelfFocus(shelf.buttons.get(shelf.focusId) || $('#bookshelf-title'));
  toast(t('已从书架移除《{0}》', shortTitle(paper.title)));
}

// ---------- 找论文 (search) ----------
const srch = { mode: 'keyword', q: '', entity: null, sort: 'relevance', page: 1, results: [], total: 0, notice: null, loading: false, ctl: null, error: null, searched: false };
const SEARCH_PLACEHOLDER = {
  keyword: t('输入论文标题、术语或研究主题，例如 attention mechanism'),
  institution: t('输入大学、企业或研究所英文名，例如 Stanford、DeepMind'),
  author: t('输入教授或研究者英文名，例如 Kaiming He'),
};
const KIND_LABEL = { university: t('高校'), company: t('企业'), institute: t('研究所'), other: t('机构') };

function openSearch(restore = null) {
  ++pageIntent;
  finishBookReturn?.();
  cancelBookScene({ restore: false });
  if (!$('#review').hidden) closeReview();
  paintSearch();
  if (state.paper) resetReader($('#search'));
  else showPage($('#search'));
  updateIndicators();
  document.title = t('找论文 · Marginalia');
  const { scroller } = readingScroll();
  scroller.scrollTo({ top: restore?.top || 0, behavior: 'instant' });
  if (restore) {
    const toggles = $$('#search .abs-wrap .btn');
    for (const index of restore.expanded) toggles[index]?.click();
    $$('#search .acts')[restore.card]?.querySelector('.btn')?.focus({ preventScroll: true });
  } else {
    $('#search-q')?.focus({ preventScroll: true });
  }
}

function stopSearch() {
  srch.ctl?.abort();
  srch.ctl = null;
  if (srch.loading) srch.searched = srch.results.length > 0;
  srch.loading = false;
  clearTimeout(suggestTimer);
  suggestCtl?.abort();
}

let paintedResults;
function paintSearch({ modeChange = false } = {}) {
  const root = $('#search');
  const head = $('.home-head', root) || h('header', { class: 'home-head' },
    h('p', { class: 'kicker' }, 'OPENALEX · OPEN ACCESS'),
    h('h1', {}, t('找论文')),
    h('p', { class: 'sub' }, t('只检索可免费获取全文的英文论文，找到后可打开阅读或加入书架。')));
  const seg = $('.search-mode', root) || h('div', { class: 'seg search-mode', role: 'tablist', 'aria-label': t('搜索方式') }, [['keyword', t('关键词')], ['institution', t('机构')], ['author', t('作者')]].map(([k, label]) =>
    h('button', { type: 'button', role: 'tab', dataset: { mode: k }, 'aria-selected': String(srch.mode === k), onclick: () => {
      if (srch.mode === k) return;
      stopSearch();
      srch.mode = k; srch.entity = null; paintSearch({ modeChange: true }); $('#search-q').focus();
    } }, label)));
  const input = h('input', { class: 'input search-q', id: 'search-q', type: 'search', autocomplete: 'off', value: srch.q,
    placeholder: srch.entity ? (srch.mode === 'author' ? t('可继续输入关键词缩小范围，或直接搜索该作者论文') : t('可继续输入关键词缩小范围，或直接搜索全部论文')) : SEARCH_PLACEHOLDER[srch.mode],
    'aria-label': t('搜索内容'), role: srch.mode === 'keyword' || srch.entity ? null : 'combobox', 'aria-expanded': 'false', 'aria-controls': 'search-suggest' });
  const suggest = h('div', { class: 'suggest', id: 'search-suggest', role: 'listbox', hidden: true });
  const onInput = () => {
    srch.q = input.value;
    if (srch.mode !== 'keyword' && !srch.entity) suggestEntities(input, suggest);
  };
  input.addEventListener('input', e => { srch.q = input.value; if (!e.isComposing) onInput(); });
  input.addEventListener('compositionend', onInput);
  input.addEventListener('keydown', e => {
    if (e.isComposing || e.keyCode === 229) return;
    const items = suggest.inert ? [] : $$('[role="option"]', suggest);
    const at = items.findIndex(x => x.getAttribute('aria-selected') === 'true');
    if (!suggest.hidden && items.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      const next = (at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      items.forEach((x, i) => x.setAttribute('aria-selected', String(i === next)));
      items[next].scrollIntoView({ block: 'nearest' });
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (!suggest.hidden && at >= 0) { items[at].click(); return; }
      runSearch();
    }
    if (e.key === 'Escape' && !suggest.hidden) { e.stopPropagation(); dismissSuggestions(input, suggest); }
    if (e.key === 'Backspace' && !input.value && srch.entity) { srch.entity = null; paintSearch(); $('#search-q').focus(); }
  });
  input.addEventListener('blur', () => dismissSuggestions(input, suggest));
  const pill = srch.entity ? h('span', { class: 'chip entity' }, srch.entity.name,
    h('button', { type: 'button', class: 'x', 'aria-label': t('移除「{0}」', srch.entity.name), onclick: () => { srch.entity = null; paintSearch(); $('#search-q').focus(); } }, '×')) : null;
  const go = h('button', { type: 'button', class: 'btn primary', disabled: srch.loading, onclick: () => runSearch() }, srch.loading ? t('搜索中…') : t('搜索'));
  const sortSeg = $('.search-sort', root) || h('div', { class: 'seg search-sort', role: 'tablist', 'aria-label': t('排序') }, [['relevance', t('相关度')], ['recent', t('最新')], ['cited', t('引用最多')]].map(([k, label]) =>
    h('button', { type: 'button', role: 'tab', dataset: { sort: k }, 'aria-selected': String(srch.sort === k), onclick: () => { if (srch.sort === k) return; srch.sort = k; if (srch.searched) runSearch(); else paintSearch(); } }, label)));
  const isArxiv = srch.results.length && srch.results.every(w => w.source === 'arxiv');
  const stats = h('span', { class: 'stats' }, srch.searched && !srch.error && !srch.loading
    ? (isArxiv ? t('找到 {0} 篇 arXiv 开放获取论文', srch.total.toLocaleString()) : t('找到 {0} 篇开放获取论文', srch.total.toLocaleString())) : '');
  const liveRow = $('.search-row:not([hidden])', root);
  const reuseRow = liveRow && root.dataset.mode === srch.mode && root.dataset.entity === (srch.entity?.id || '')
    && $('#search-q', liveRow).value === srch.q;
  const oldRow = modeChange ? liveRow : null;
  const row = h('div', { class: 'search-row', dataset: { panelSegment: '' }, hidden: !!oldRow }, h('div', { class: 'search-box' }, pill, input, suggest), go);
  const notice = srch.notice ? h('div', { class: 'notice warn', role: 'status' }, h('span', { 'aria-hidden': 'true' }, '▲'),
    h('p', {}, srch.notice), h('button', { type: 'button', class: 'btn link', onclick: () => openSettings({ scholar: true }) }, t('填写 API Key'))) : null;
  const results = searchResults();
  if (reuseRow) {
    const submit = $('.btn.primary', liveRow);
    submit.disabled = go.disabled;
    submit.textContent = go.textContent;
    $('.search-meta .stats', root).replaceWith(stats);
    $('.search-wrap > .notice', root)?.remove();
    const previousResults = $('.results', root);
    if (notice) previousResults.before(notice);
    previousResults.replaceWith(results);
  } else {
    const panel = h('section', { class: 'search-panel' }, seg, oldRow, row,
      h('div', { class: 'search-meta' }, stats, sortSeg));
    root.replaceChildren(h('div', { class: 'search-wrap' }, head, panel, notice, results));
  }
  root.dataset.mode = srch.mode;
  root.dataset.entity = srch.entity?.id || '';
  for (const [group, attr, selected] of [[seg, 'mode', srch.mode], [sortSeg, 'sort', srch.sort]]) {
    $$('button', group).forEach(b => b.setAttribute('aria-selected', String(b.dataset[attr] === selected)));
    slideIndicator(group, $('[aria-selected="true"]', group));
  }
  if (oldRow) {
    // Only the new search field participates in labels and keyboard focus during the cross-fade.
    $('#search-q', oldRow).removeAttribute('id');
    $('#search-suggest', oldRow).removeAttribute('id');
    swapPanels(oldRow, row, { kind: 'tab' }).then(() => oldRow.remove());
  }
  const previous = paintedResults;
  paintedResults = srch.results;
  if (previous !== paintedResults) {
    const start = previous?.length && previous.every((work, i) => paintedResults[i] === work) ? previous.length : 0;
    if (!root.hidden) staggerIn($$('.work-list > li', root).slice(start));
  }
}

function searchResults() {
  if (srch.loading && !srch.results.length) {
    const line = h('p', { class: 'status-line', id: 'search-status' }, t('正在检索 OpenAlex 与 arXiv 开放获取论文…'),
      h('button', { type: 'button', class: 'btn link', onclick: () => srch.ctl?.abort() }, t('取消检索')));
    return h('section', { class: 'results' }, line, ...[1, 2, 3].map(() => h('div', { class: 'skeleton result-skel' }, h('i'), h('i'), h('i'))));
  }
  if (srch.error) {
    return h('section', { class: 'results' }, h('div', { class: 'pane-empty' }, h('p', {}, srch.error),
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn ghost', onclick: () => runSearch() }, t('重新检索')),
        srch.errorStatus === 503 ? h('button', { type: 'button', class: 'btn link', onclick: () => openSettings({ scholar: true }) }, t('填写 API Key')) : null)));
  }
  if (!srch.searched) {
    return h('section', { class: 'results' }, h('div', { class: 'pane-empty' },
      h('h3', {}, t('输入关键词、机构或作者开始检索')),
      h('p', {}, t('结果来自 OpenAlex 与 arXiv，只保留可免费获取全文的论文。你可以按相关度、最新发表或引用数排序，找到后可打开阅读或加入书架。'))));
  }
  if (!srch.results.length) {
    return h('section', { class: 'results' }, h('div', { class: 'pane-empty' },
      h('h3', {}, t('没有找到匹配的开放获取论文')),
      h('p', {}, t('当前条件下没有可免费获取全文的结果。请缩短英文关键词、放宽机构或作者限制，或切换排序重试。')),
      h('button', { type: 'button', class: 'btn ghost', onclick: () => { Object.assign(srch, { q: '', entity: null, searched: false, results: [] }); paintSearch(); } }, t('清空条件'))));
  }
  const more = srch.loading
    ? h('p', { class: 'status-line', id: 'search-status' }, t('正在加载更多…'), h('button', { type: 'button', class: 'btn link', onclick: () => srch.ctl?.abort() }, t('取消')))
    : srch.moreError ? h('p', { class: 'status-line' }, srch.moreError, h('button', { type: 'button', class: 'btn link', onclick: () => runSearch({ page: srch.page + 1 }) }, t('重试')))
    : srch.results.length < srch.total && srch.results.length < 200
      ? h('button', { type: 'button', class: 'btn ghost', onclick: () => runSearch({ page: srch.page + 1 }) }, t('加载更多论文'))
      : h('p', { class: 'hint' }, t('已显示全部 {0} 篇结果', srch.results.length));
  return h('section', { class: 'results' }, h('ul', { class: 'work-list' }, srch.results.map((w, i) => numberedWork(w, i))), h('div', { class: 'more' }, more));
}

let suggestTimer = 0, suggestCtl = null;
const regionNames = typeof Intl.DisplayNames === 'function' ? new Intl.DisplayNames(['zh-CN'], { type: 'region' }) : null;
function regionName(code) {
  if (!code || !/^[A-Z]{2}$/i.test(code)) return code || '';
  try { return regionNames?.of(code.toUpperCase()) || code; } catch { return code; }
}
function dismissSuggestions(input, box) {
  clearTimeout(suggestTimer);
  suggestCtl?.abort();
  input.setAttribute('aria-expanded', 'false');
  showSurface(box, false);
}

function suggestEntities(input, box) {
  clearTimeout(suggestTimer);
  suggestCtl?.abort();
  const q = input.value.trim();
  if (q.length < 2) { dismissSuggestions(input, box); return; }
  suggestTimer = setTimeout(async () => {
    const ctl = suggestCtl = new AbortController();
    if (!input.isConnected || document.activeElement !== input) return;
    showSurface(box, true); input.setAttribute('aria-expanded', 'true');
    box.replaceChildren(h('p', { class: 'hint' }, t('正在匹配候选…')));
    try {
      const type = srch.mode === 'author' ? 'author' : 'institution';
      const { results } = await scholar.entities(type, q, ctl.signal);
      if (ctl.signal.aborted) return;
      if (!results.length) { box.replaceChildren(h('p', { class: 'hint' }, type === 'author' ? t('没有找到匹配的作者，请核对英文拼写。') : t('没有找到匹配的机构，请尝试英文全称或简称。'))); return; }
      box.replaceChildren(...results.map((r, i) => h('div', { class: 'opt', role: 'option', 'aria-selected': String(i === 0), tabindex: '-1',
        onmousedown: e => e.preventDefault(),
        onclick: () => { srch.entity = r; srch.q = ''; dismissSuggestions(input, box); paintSearch({ modeChange: true }); $('#search-q').focus(); } },
        h('span', { class: 't' }, r.name),
        h('span', { class: 'm' }, type === 'author' ? (r.hint || '') : [regionName(r.country), KIND_LABEL[r.kind]].filter(Boolean).join(' · ') + (r.hint ? ` · ${r.hint.split(' · ').pop()}` : '')))));
    } catch (e) {
      if (ctl.signal.aborted) return;
      box.replaceChildren(h('p', { class: 'hint' }, e.status === 503 ? t('当前已降级为 arXiv 检索，暂不支持机构与作者联想。') : t('候选加载失败，请稍后重试。')));
    }
  }, 250);
}

async function runSearch({ page = 1 } = {}) {
  const q = srch.q.trim();
  if (!q && !srch.entity) { $('#search-q')?.focus(); return; }
  srch.ctl?.abort();
  const ctl = srch.ctl = new AbortController();
  srch.loading = true; srch.error = null; srch.moreError = null;
  if (page === 1) { srch.results = []; srch.notice = null; srch.page = 1; srch.total = 0; }
  srch.pending = page;
  paintSearch();
  const t0 = Date.now();
  const tick = setInterval(() => {
    const sec = Math.round((Date.now() - t0) / 1000);
    const line = $('#search-status');
    if (line && sec > 10) line.firstChild.textContent = t('检索耗时较长（已用时 {0}s），请稍候或取消。', sec);
  }, 1000);
  try {
    const params = { q, sort: srch.sort, page };
    if (srch.entity) params[srch.mode === 'author' ? 'author' : 'institution'] = srch.entity.id;
    const res = await scholar.search(params, ctl.signal);
    if (srch.ctl !== ctl) return;
    srch.results = page === 1 ? res.results : [...srch.results, ...res.results];
    srch.total = res.total || srch.results.length;
    srch.page = page;
    srch.notice = res.notice || null;
    srch.searched = true;
  } catch (e) {
    if (srch.ctl !== ctl) return;
    if (ctl.signal.aborted) { srch.error = null; srch.searched = srch.results.length > 0; }
    else if (page > 1) srch.moreError = t('加载更多失败（{0}）。', e.message);
    else {
      srch.errorStatus = e.status;
      srch.error = e.status === 503 ? e.message : e.status === 0 ? e.message : e.status === 504 ? t('检索等待超时，服务器响应过慢。请稍后点击重试。')
        : t('论文检索服务暂时不可用（{0}）。请稍后重试，或直接用 arXiv 编号导入论文。', e.message);
      srch.searched = true;
    }
  } finally {
    clearInterval(tick);
    if (srch.ctl === ctl) {
      srch.loading = false; srch.ctl = null;
      const refocus = document.activeElement?.id === 'search-q' || document.activeElement === document.body;
      if (!$('#search').hidden) {
        paintSearch();
        if (refocus && page === 1) $('#search-q')?.focus();
        else if (page > 1) $('#search .work-list > li:nth-child(' + ((page - 1) * 20 + 1) + ') .t')?.setAttribute('tabindex', '-1');
      }
    }
  }
}

// Is this work already on the shelf? Match arXiv id, DOI, or the normalised title.
const normTitle = tv => (tv || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
function shelfPaperFor(w) { return paperForWork(w, state.shelf); }
function paperForWork(w, papers) {
  const tv = normTitle(w.title);
  return papers.find(p => (w.id && p.source?.openalex === w.id) || (w.arxivId && p.arxiv?.id && p.arxiv.id.replace(/v\d+$/, '') === w.arxivId.replace(/v\d+$/, ''))
    || (w.doi && p.doi && p.doi.toLowerCase() === w.doi.toLowerCase()) || (tv && normTitle(p.title) === tv));
}

function numberedWork(work, i, options = {}) {
  const roman = ['I.', 'II.', 'III.', 'IV.'];
  const index = options.compact ? roman[i] : String(i + 1).padStart(2, '0');
  return h('li', {}, h('span', { class: 'work-num', 'aria-hidden': 'true' }, index), workCard(work, options));
}

function workCard(w, { reason = null, compact = false } = {}) {
  const authors = w.authors || [];
  const names = authors.slice(0, 4).map(a => a.name).join(', ') + (authors.length > 4 ? t(' 等 {0} 位作者', authors.length) : '');
  const venue = w.source === 'arxiv' || (!w.venue && w.arxivId) ? t('arXiv 预印本') : w.venue;
  const ent = srch.mode === 'institution' && srch.entity && w.institutions?.includes(srch.entity.name) ? srch.entity.name : w.institutions?.[0];
  const where = [compact ? null : ent, venue, w.year].filter(Boolean).join(' · ');
  const card = h('article', { class: 'work' + (compact ? ' compact' : '') });
  if (reason) card.append(h('p', { class: 'reason' }, reason));
  const abs = texElement('p', { class: 'abs clamp' }, w.abstract || t('来源未提供摘要'));
  const toggle = w.abstract ? h('button', { type: 'button', class: 'btn link', onclick: () => {
    const open = abs.classList.toggle('clamp');
    toggle.textContent = open ? t('展开摘要') : t('收起摘要');
  } }, t('展开摘要')) : null;
  const title = texElement('h3', { class: 't', title: plainTex(w.title) }, w.title);
  if (!compact && w.abstract) { title.tabIndex = 0; title.onclick = () => toggle.click(); title.onkeydown = e => { if (e.key === 'Enter') toggle.click(); }; }
  card.append(title,
    h('p', { class: 'm' }, compact ? [authors[0]?.name, venue, w.year, w.citedBy != null && w.source !== 'arxiv' ? t('被引 {0}', w.citedBy.toLocaleString()) : null].filter(Boolean).join(' · ') : names));
  if (!compact) {
    if (where) card.append(h('p', { class: 'm' }, where));
    card.append(h('div', { class: 'topics' }, (w.topics || []).slice(0, 3).map(tv => h('span', { class: 'chip', title: tv.field || '' }, tv.name)),
      h('span', { class: 'spacer' }),
      h('span', { class: 'cite' }, w.citedBy != null && w.source !== 'arxiv' ? t('被引 {0}', w.citedBy.toLocaleString()) : t('引用数暂缺')),
      h('span', { class: 'src' }, w.source === 'arxiv' ? 'arXiv' : 'OpenAlex')));
    card.append(h('div', { class: 'abs-wrap' }, abs, toggle));
  }
  card.append(workActions(w, { fromSearch: !compact }));
  return card;
}

function workActions(w, { fromSearch }) {
  const row = h('div', { class: 'acts' });
  const paint = () => {
    const onShelf = shelfPaperFor(w);
    const pdf = w.oa?.pdfUrl || (w.arxivId ? `https://arxiv.org/pdf/${w.arxivId}` : null);
    const landing = w.oa?.landingUrl || (w.doi ? `https://doi.org/${w.doi}` : w.arxivId ? `https://arxiv.org/abs/${w.arxivId}` : null);
    const src = landing ? h('button', { type: 'button', class: 'btn link', onclick: () => google.openOutside(landing).catch(() => toast(t('无法打开浏览器。'))) }, t('打开来源页 ↗')) : null;
    if (onShelf) {
      row.replaceChildren(...[h('button', { type: 'button', class: 'btn ghost sm done', onclick: e => openBook(onShelf, e.currentTarget, { mode: 'paper' }) }, t('在书架中 · 打开')), src].filter(Boolean));
      return;
    }
    const canResolve = Boolean(pdf || landing || w.title);
    const run = async (trial, folders = []) => {
      const returnToSearch = trial && fromSearch ? {
        top: readingScroll().scroller.scrollTop,
        expanded: $$('#search .abs-wrap .btn').flatMap((b, i) => $('.abs', b.parentElement).classList.contains('clamp') ? [] : [i]),
        card: $$('#search .acts').indexOf(row),
      } : null;
      read.disabled = main.disabled = more.disabled = true;
      const busy = trial ? read : main;
      busy.textContent = trial ? t('正在打开…') : t('正在加入…');
      if (trial) {
        const opened = await openBook(w, read, { mode: 'paper', returnToSearch,
          load: signal => addWorkToShelf(w, pdf, folders, { trial: true, signal, onStep: label => { busy.textContent = label; } }),
        });
        if (opened && (state.paper?.stats?.words || 0) < 40) setView('pdf');
        if (!opened && !row.closest('[hidden]')) requestAnimationFrame(() => $('.accent-outline', row)?.focus({ preventScroll: true }));
      } else {
        await addWorkToShelf(w, pdf, folders);
      }
      paint();
    };
    const read = h('button', { type: 'button', class: 'btn sm accent-outline', disabled: !canResolve, onclick: () => run(true) }, t('打开阅读'));
    const main = h('button', { type: 'button', class: 'btn ghost sm', disabled: !canResolve, onclick: () => run(false) }, t('加入书架'));
    const more = h('button', { type: 'button', class: 'btn ghost sm split', disabled: !canResolve, 'aria-label': t('选择放入的文件夹'), 'aria-haspopup': 'dialog',
      onclick: () => folderPopover(more, [], { confirmLabel: t('加入书架'), onConfirm: list => run(false, list) }) }, '▾');
    row.replaceChildren(...[read, h('span', { class: 'split-btn' }, main, more),
      canResolve ? null : h('span', { class: 'why' }, h('span', { 'aria-hidden': 'true' }, 'ⓘ '), t('无直接 PDF 链接，请打开来源页手动下载')), src].filter(Boolean));
  };
  paint();
  return row;
}

// Download an open-access PDF through the local server unless a local copy can be reused.
async function addWorkToShelf(w, pdfUrl, folders = [], { trial = false, signal = null, onStep } = {}) {
  if (state.importCtl) { toast(t('上一篇论文还在导入，请稍候。')); return false; }
  const ctl = state.importCtl = new AbortController();
  const abort = () => ctl.abort();
  signal?.addEventListener('abort', abort, { once: true });
  if (signal?.aborted) abort();
  try {
    const papers = await rawStore.listPapers({ includeTrials: true });
    ctl.signal.throwIfAborted();
    const saved = paperForWork(w, papers.filter(paper => !paper.trial)) || paperForWork(w, papers);
    let paper = saved && await store.getPaper(saved.id);
    ctl.signal.throwIfAborted();
    if (paper) {
      if (!trial && paper.trial) paper = await store.promoteTrialPaper(paper.id, folders);
      else if (!trial && folders.length) {
        paper.folders = [...new Set([...(paper.folders || []), ...folders])];
        await store.setPaperFolders(paper.id, paper.folders);
      }
    } else {
      if (!trial) progress(t('正在查找开放获取 PDF…'), 0.12);
      const config = await scholar.getConfig(ctl.signal).catch(() => null);
      const { bytes, url } = await resolvePdf({ ...w, oa: { ...w.oa, pdfUrl: pdfUrl || w.oa?.pdfUrl } }, {
        signal: ctl.signal, llmAssist: Boolean(config && config.llmPdfAssist !== false),
        onStep: trial ? onStep : label => progress(label, 0.12),
      });
      let meta = null;
      if (w.arxivId) {
        try {
          const result = await fetch('/api/arxiv?' + new URLSearchParams({ id: w.arxivId }), { signal: ctl.signal });
          if (result.ok) meta = await result.json();
        } catch { ctl.signal.throwIfAborted(); }
      }
      const source = meta ? { type: 'arxiv', id: meta.id, url } : { type: 'url', url, via: 'openalex', openalex: w.id };
      const scholarMeta = { title: w.title, authors: (w.authors || []).map(a => a.name).join(', '), abstract: w.abstract || '', doi: w.doi || null };
      paper = await ingest(bytes, { arxiv: meta, sourceUrl: url, source, ctl, folders, stay: true, scholar: scholarMeta, trial, showProgress: !trial });
    }
    if (!paper || trial) return paper;
    await refreshShelfCount();
    toast(shelfAddedMessage(paper.folders || []), { label: t('打开'), run: () => openBook(paper, null, { mode: 'paper' }) });
    return true;
  } catch (e) {
    if (!ctl.signal.aborted) {
      const landing = w.oa?.landingUrl || (w.doi ? 'https://doi.org/' + w.doi
        : w.arxivId ? 'https://arxiv.org/abs/' + w.arxivId : null);
      toast(t('{0}失败（{1}）。下载好的 PDF 可以拖进窗口。', trial ? t('打开阅读') : t('加入书架'), e.message || t('下载失败')),
        landing ? { label: t('打开原网页'), run: () => google.openOutside(landing).catch(() => toast(t('无法打开浏览器。'))) } : null);
    }
    return false;
  } finally {
    signal?.removeEventListener('abort', abort);
    if (!trial) progressDone();
    if (state.importCtl === ctl) state.importCtl = null;
  }
}

// ---------- 为你推荐 (home recommendations) ----------
const INTEREST_PRESETS = { 机器学习: 'machine learning', 自然语言处理: 'natural language processing', 计算机视觉: 'computer vision', 人机交互: 'human-computer interaction',
  生物信息学: 'bioinformatics', 量子计算: 'quantum computing', 计算经济学: 'computational economics', 材料科学: 'materials science' };
const interestQuery = tv => INTEREST_PRESETS[tv] || tv;
const interestsKey = () => { const db = rawStore.currentDatabase(); return 'marginalia.interests' + (db === 'marginalia' ? '' : '.' + db); };
function loadInterests() {
  try {
    const own = localStorage.getItem(interestsKey());
    return JSON.parse(own ?? localStorage.getItem('marginalia.interests') ?? '[]');
  } catch { return []; }
}
function saveInterests(list, { stamp = true } = {}) { localStorage.setItem(interestsKey(), JSON.stringify(list.slice(0, 8))); if (stamp) touchAccountSettings('interests'); }

// API settings (with the key, if the user allows), research interests and folder names travel with the
// Google account as one record in the Drive app-data folder. This marks when they last changed here.
// Each section keeps its own time, so changing a folder on one computer never overwrites API settings
// saved on another. Settings made before this record existed count as time 1: anything from the account wins.
const settingsAtKey = () => 'marginalia.settingsAt.' + rawStore.currentDatabase();
function sectionTimes() { try { return JSON.parse(localStorage.getItem(settingsAtKey()) || '{}') || {}; } catch { return {}; } }
function setSectionTime(section, at) { localStorage.setItem(settingsAtKey(), JSON.stringify({ ...sectionTimes(), [section]: at })); }
function touchAccountSettings(section) { if (section) setSectionTime(section, Date.now()); scheduleSync(); }
function accountSettings() {
  const s = llm.loadSettings(), times = sectionTimes();
  const interests = loadInterests(), folders = folderList();
  const llmAt = s.updatedAt || (s.key ? 1 : 0);
  const interestsAt = times.interests || (interests.length ? 1 : 0);
  const foldersAt = times.folders || (folders.length ? 1 : 0);
  const updatedAt = Math.max(llmAt, interestsAt, foldersAt);
  if (!updatedAt) return null;
  return { updatedAt, data: {
    llm: { at: llmAt, value: llm.syncedSettings(s) },
    interests: { at: interestsAt, value: interests },
    folders: { at: foldersAt, value: folders },
  } };
}
function applyAccountSettings(remote) {
  const local = accountSettings()?.data || {};
  const d = remote.data || {};
  const atOf = sec => sec?.at || 0;
  let pulled = false, localNewer = false;
  for (const name of ['llm', 'interests', 'folders']) {
    const r = d[name], l = local[name];
    if (r && atOf(r) > atOf(l)) {
      pulled = true;
      if (name === 'llm' && r.value) llm.applySyncedSettings(r.value, r.at);
      if (name === 'interests' && Array.isArray(r.value)) { saveInterests(r.value, { stamp: false }); setSectionTime('interests', r.at); }
      if (name === 'folders' && Array.isArray(r.value)) { saveFolderList([...new Set([...r.value, ...folderList()])], { stamp: false }); setSectionTime('folders', r.at); }
    } else if (l && atOf(l) > atOf(r)) localNewer = true;
  }
  return { pulled, localNewer };
}
const recsKey = () => 'marginalia.recs.' + rawStore.currentDatabase();
const today = () => new Date().toLocaleDateString('sv');

// What the shelf says about the reader: top disciplines (English names for the query, Chinese for the reason line).
function shelfProfile() {
  const tally = new Map();
  for (const p of state.shelf || []) {
    const d = (p.disciplinesLLM?.[0] || p.disciplines?.[0]);
    if (!d?.zh && !d?.ja) continue;
    const k = d.en || d.zh || d.ja;
    const tv = tally.get(k) || { en: d.en || '', zh: discLabel(d), n: 0 };
    tv.n += 1 + (p.openedAt ? 1 : 0);
    tally.set(k, tv);
  }
  const top = [...tally.values()].sort((a, b) => b.n - a.n).slice(0, 3);
  // Discipline names alone are too broad ("Computer Science"); recent titles and keywords say what the reader is into.
  const recent = [...(state.shelf || [])].sort((a, b) => (b.openedAt || b.createdAt || 0) - (a.openedAt || a.createdAt || 0));
  const kw = recent.slice(0, 12).flatMap(p => (p.keywords || []).slice(0, 2));
  const titles = recent.slice(0, 3).map(p => (p.title || '').split(/\s+/).slice(0, 8).join(' ')).filter(tv => tv.length > 8);
  const keywords = [...new Set([...kw.slice(0, 3), ...titles])].slice(0, 5);
  return { fields: keywords.length ? [] : top.filter(tv => tv.en).map(tv => tv.en.split(/[·/]/)[0].trim()), zh: top.map(tv => tv.zh), keywords };
}

function recReason(w, interests, profile) {
  const hay = `${w.title} ${w.abstract || ''} ${(w.topics || []).map(tv => `${tv.name} ${tv.field}`).join(' ')}`.toLowerCase();
  const hit = interests.find(i => hay.includes(interestQuery(i).toLowerCase()));
  if (hit && profile.zh.length) return t('结合你的书架与兴趣：{0}', [profile.zh[0], hit].join(' · '));
  if (hit) return t('符合你的研究兴趣：{0}', hit);
  if (profile.zh.length) return t('因为你在读：{0}', profile.zh.slice(0, 2).join(' · '));
  return interests.length ? t('符合你的研究兴趣：{0}', interests[0]) : t('近三年开放获取论文');
}

async function loadRecs({ refresh = false, seen: seenNow = null, signal } = {}) {
  const interests = loadInterests();
  const profile = shelfProfile();
  const sig = JSON.stringify([interests, profile.fields, profile.keywords]);
  let cache = null;
  try { cache = JSON.parse(localStorage.getItem(recsKey()) || 'null'); } catch {}
  if (!refresh && cache?.date === today() && cache.sig === sig && cache.results?.length) return { ...cache, interests, profile };
  const seen = seenNow || (refresh && cache?.sig === sig ? cache.seen || [] : []);
  const shelfIds = (state.shelf || []).flatMap(p => [p.arxiv?.id, p.doi]).filter(Boolean);
  const res = await scholar.recommend({ fields: profile.fields, keywords: [...interests.map(interestQuery), ...profile.keywords].slice(0, 8), exclude: [...shelfIds, ...seen].slice(-50) }, signal);
  const results = (res.results || []).filter(w => !shelfPaperFor(w));
  if (refresh && !results.length && cache?.results?.length) {
    // Nothing new today: keep today's batch rather than emptying the desk.
    return { ...cache, at: 0, exhausted: true, interests, profile };
  }
  const next = { date: today(), sig, results, at: 0, seen: [...seen], notice: res.notice || null, refreshed: refresh };
  localStorage.setItem(recsKey(), JSON.stringify(next));
  return { ...next, interests, profile };
}

let recsCtl = null;
async function renderRecs({ refresh = false, shuffle = false } = {}) {
  const box = $('#home-recs');
  if (!box) return;
  recsCtl?.abort();
  const ctl = recsCtl = new AbortController();
  const interests = loadInterests();
  const head = (sub, { busy = false, canShuffle = true } = {}) => h('div', { class: 'home-main-head' },
    h('div', {}, h('h2', {}, t('为你推荐')), sub ? h('p', { class: 'sub' }, sub) : null),
    h('span', { class: 'spacer' }),
    h('button', { type: 'button', class: 'btn link', onclick: () => openSettings({ interests: true }) }, t('研究兴趣')),
    canShuffle ? h('button', { type: 'button', class: 'btn ghost sm', disabled: busy, onclick: () => renderRecs({ shuffle: true }) }, busy ? t('正在换一批…') : t('换一批')) : null);
  if (!(state.shelf || []).length && !interests.length) {
    box.replaceChildren(head(null, { canShuffle: false }), h('div', { class: 'pane-empty' },
      h('h3', {}, t('告诉 Marginalia 你关注的方向')),
      h('p', {}, t('书架里还没有论文，你也没有填写研究兴趣。写下 1 至 3 个研究主题或英文关键词，每天为你挑选近三年的开放获取论文。')),
      h('button', { type: 'button', class: 'btn ghost', onclick: () => openSettings({ interests: true }) }, t('填写研究兴趣'))));
    return;
  }
  const status = h('p', { class: 'status-line' }, h('span', {}, t('正在根据你的书架与研究兴趣挑选近三年论文…')),
    h('button', { type: 'button', class: 'btn link', onclick: () => ctl.abort() }, t('取消')));
  box.replaceChildren(head(t('近三年开放获取论文'), { busy: true }), status, ...[1, 2].map(() => h('div', { class: 'skeleton result-skel' }, h('i'), h('i'))));
  const t0 = Date.now();
  const tick = setInterval(() => { const sec = Math.round((Date.now() - t0) / 1000); if (sec > 10) status.firstChild.textContent = t('挑选推荐耗时较长（已用时 {0}s），请稍候或取消。', sec); }, 1000);
  let data;
  try {
    data = await loadRecs({ refresh, signal: ctl.signal });
    if (shuffle) {
      const shown = data.results.slice(data.at, data.at + 4).map(w => w.doi || w.arxivId || w.id);
      data.seen = [...new Set([...(data.seen || []), ...shown])];
      data.at += 4;
      if (data.at >= data.results.length) {
        data = await loadRecs({ refresh: true, seen: data.seen, signal: ctl.signal });
        if (data.exhausted) toast(t('今天符合条件的推荐已看完了，明天会自动刷新，或调整研究兴趣换个方向。'));
        data.refreshed = true;
      }
      const { interests: _i, profile: _p, exhausted: _e, ...keep } = data;
      localStorage.setItem(recsKey(), JSON.stringify({ ...keep, refreshed: true }));
      data.refreshed = true;
    }
  } catch (e) {
    if (recsCtl !== ctl) return;
    if (ctl.signal.aborted) {
      box.replaceChildren(head(null), h('div', { class: 'pane-empty' }, h('p', {}, t('已取消获取推荐。')),
        h('button', { type: 'button', class: 'btn ghost', onclick: () => renderRecs() }, t('重新获取'))));
      return;
    }
    box.replaceChildren(head(null), h('div', { class: 'pane-empty' },
      h('p', {}, t('获取推荐论文失败（{0}）。请检查网络后重试，书架和本地阅读不受影响。', e.message)),
      h('button', { type: 'button', class: 'btn ghost', onclick: () => renderRecs({ refresh: true }) }, t('重新获取'))));
    return;
  } finally { clearInterval(tick); }
  if (recsCtl !== ctl) return;
  const arxivOnly = data.results.length && data.results.every(w => w.source === 'arxiv');
  const sub = arxivOnly ? t('近三年 arXiv 开放获取论文 · OpenAlex 额度已用完')
    : data.refreshed ? t('近三年开放获取论文 · 刚刚换了一批') : t('近三年开放获取论文 · 今日已更新');
  const batch = data.results.slice(data.at, data.at + 4);
  if (!batch.length) {
    box.replaceChildren(head(sub, { canShuffle: false }), h('div', { class: 'pane-empty' },
      h('h3', {}, t('暂时没有匹配的新论文')),
      h('p', {}, t('当前的兴趣关键词范围较窄，近三年内未筛到更多可免费获取全文的论文。试着换用更通用的英文术语。')),
      h('button', { type: 'button', class: 'btn ghost', onclick: () => openSettings({ interests: true }) }, t('修改研究兴趣'))));
    return;
  }
  const list = h('ul', { class: 'work-list' }, batch.map((w, i) => numberedWork(w, i, { compact: true, reason: recReason(w, data.interests, data.profile) })));
  box.replaceChildren(head(sub), list);
  if (!$('#empty').hidden) staggerIn(list.children);
}

// Interests editor inside the settings dialog.
function renderInterestsField() {
  const box = $('#interests-field');
  if (!box) return;
  const list = state.interestsDraft;
  const input = h('input', { class: 'input', placeholder: t('输入后按回车添加，例如 large language models、causal inference'), 'aria-label': t('兴趣主题或关键词') });
  const msg = h('p', { class: 'form-msg bad', role: 'status' });
  const add = tv => {
    tv = tv.trim();
    if (!tv || list.includes(tv)) return;
    if (list.length >= 8) { msg.textContent = t('已达到 8 个兴趣上限，请先移除不需要的主题再添加。'); return; }
    list.push(tv);
    renderInterestsField();
    $('#interests-field input')?.focus();
  };
  input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); add(input.value); } });
  box.replaceChildren(
    h('div', { class: 'chips' }, list.map(tv => h('span', { class: 'chip entity' }, t(tv),
      h('button', { type: 'button', class: 'x', 'aria-label': t('移除「{0}」', t(tv)), onclick: () => { list.splice(list.indexOf(tv), 1); renderInterestsField(); } }, '×')))),
    h('div', { class: 'input-row' }, input, h('button', { type: 'button', class: 'btn ghost', onclick: () => add(input.value) }, t('添加'))),
    msg,
    h('div', { class: 'presets' }, h('span', { class: 'label' }, t('常用方向')),
      Object.keys(INTEREST_PRESETS).filter(tv => !list.includes(tv)).map(tv => h('button', { type: 'button', class: 'chip toggle', onclick: () => add(tv) }, t(tv)))),
    list.length ? h('button', { type: 'button', class: 'btn link', onclick: () => { list.length = 0; renderInterestsField(); } }, t('清空兴趣')) : null);
}

let confirmation, confirmRevision = 0;
async function confirmDlg(title, body, yes, no = t('取消'), { tone = 'danger' } = {}) {
  const d = $('#dlg-confirm');
  const revision = ++confirmRevision;
  if (confirmation) {
    if (d.open) d.close();
    // The native close event is queued. Let it read the old returnValue first.
    await confirmation;
    if (revision !== confirmRevision) return false;
  }
  $('#confirm-yes').className = `btn ${tone}`;
  $('#confirm-title').textContent = title; $('#confirm-body').textContent = body;
  $('#confirm-yes').textContent = yes; $('#confirm-no').textContent = no;
  d.returnValue = '';
  confirmation = new Promise(resolve => d.addEventListener('close', () => {
    const accepted = d.returnValue === 'yes';
    confirmation = null;
    resolve(accepted);
  }, { once: true }));
  showDialog(d);
  return confirmation;
}

// ---------- settings ----------
function openSettings({ google: focusGoogle = false, scholar: focusScholar = false, interests: focusInterests = false, currentTarget } = {}) {
  const s = llm.loadSettings();
  const f = $('#form-settings');
  f.base.value = s.base; f.key.value = s.key; f.model.value = s.model; f.autoAnalyze.checked = !!s.autoAnalyze; f.syncKey.checked = s.syncKey !== false;
  f.clickLookup.checked = clickLookupEnabled();
  f.reflowAssist.checked = reflowEnabled();
  f.reduceMotion.checked = localStorage.getItem(reduceMotionKey) === '1';
  f.elements.theme.value = currentTheme();
  f.key.type = 'password'; $('#btn-reveal').textContent = t('显示');
  $('#settings-msg').textContent = ''; $('#settings-msg').className = 'form-msg';
  const groups = [['cn', t('国内服务')], ['intl', t('海外服务')], ['local', t('本机运行')], ['custom', t('其他')]];
  $('#provider-select').replaceChildren(...groups.map(([g, label]) => h('optgroup', { label },
    ...llm.PROVIDERS.filter(p => p.group === g).map(p => h('option', { value: p.id }, providerName(p))))));
  const current = llm.providerFor(s.base);
  $('#provider-select').value = current.id;
  providerKeys.clear();
  f.dataset.provider = current.id;
  renderProviderInfo(current);
  $('#google-group').disabled = true;
  $('#btn-clear-google').hidden = true;
  f.gClientSecret.value = ''; f.gClientSecret.type = 'password'; $('#btn-reveal-g').textContent = t('显示');
  google.getConfig().then(c => {
    f.gClientId.value = c.clientId || '';
    f.gClientId.dataset.saved = c.clientId || '';
    f.gClientSecret.placeholder = c.hasSecret ? t('已保存（留空则不修改）') : 'GOCSPX-...';
    $('#google-group').disabled = false;
    $('#btn-clear-google').hidden = !c.clientId;
    if (focusGoogle && $('#dlg-settings').open) f.gClientId.focus();
  }).catch(() => { $('#google-group').disabled = true; });
  $('#usage-line').textContent = llm.usageSummary(llm.getUsage());
  state.interestsDraft = loadInterests();
  renderInterestsField();
  f.oaKey.value = '';
  f.oaKey.type = 'password'; $('#btn-reveal-oa').textContent = t('显示');
  $('#btn-clear-oa').hidden = true;
  f.unpaywallEmail.value = '';
  f.llmPdfAssist.checked = true;
  f.unpaywallEmail.disabled = f.llmPdfAssist.disabled = true;
  scholar.getConfig().then(c => {
    f.unpaywallEmail.value = c.unpaywallEmail || '';
    f.llmPdfAssist.checked = c.llmPdfAssist !== false;
    f.unpaywallEmail.disabled = f.llmPdfAssist.disabled = false;
    f.oaKey.placeholder = c.hasKey ? t('已保存（留空则不修改）') : t('选填，免费额度用完时用于恢复完整检索');
    $('#btn-clear-oa').hidden = !c.hasKey;
  }).catch(() => {});
  showDialog($('#dlg-settings'), currentTarget || document.activeElement);
  if (focusScholar) { $('#scholar-group').scrollIntoView({ block: 'start' }); f.oaKey.focus(); }
  if (focusInterests) { $('#interests-group').scrollIntoView({ block: 'start' }); $('#interests-field input')?.focus(); }
  if (focusGoogle) { $('#google-group').scrollIntoView({ block: 'start' }); f.gClientId.focus(); }
}
function formSettings() {
  const f = $('#form-settings');
  const out = { ...llm.loadSettings(), base: f.base.value.trim(), key: f.key.value.trim(), model: f.model.value.trim(), autoAnalyze: f.autoAnalyze.checked, syncKey: f.syncKey.checked };
  // Remember the last custom endpoint so picking「自定义」again brings it back instead of a provider's address.
  if (llm.providerFor(out.base).id === 'custom' && out.base) { out.customBase = out.base; out.customModel = out.model; }
  return out;
}
const providerName = p => (p.id === 'custom' ? t('OpenAI 兼容（自定义）') : t(p.name));
/** Show the hints, key link and model suggestions for a provider without touching the fields. */
function renderProviderInfo(p) {
  const f = $('#form-settings');
  const help = p.local ? t('需要先在本机启动 {0} 并下载模型，无需 API Key。', p.name)
    : p.modelHint === 'ark' ? t('模型名称填写方舟控制台里开通的模型 ID 或接入点 ID（ep-…）。')
    : p.id === 'anthropic' ? t('通过 Anthropic 的 OpenAI 兼容接口调用 Claude。')
    : p.id === 'custom' ? t('任何兼容 OpenAI Chat Completions 的服务都可以，例如自建网关或其他云服务。')
    : t('接口地址已自动填好，只需填写 API Key 并选择模型。');
  $('#provider-help').textContent = help;
  const link = $('#key-link');
  link.hidden = !p.keyUrl;
  if (p.keyUrl) link.href = p.keyUrl;
  f.key.placeholder = p.local ? t('本机服务无需填写') : 'sk-...';
  f.key.required = false;
  $('#model-options').replaceChildren(...(p.models || []).map(m => h('option', { value: m })));
  $('#model-help').textContent = '';
}
// Keys typed in this dialog, per provider, so switching never sends one provider's key to another.
const providerKeys = new Map();
function applyProvider(id) {
  const f = $('#form-settings');
  const p = llm.PROVIDERS.find(x => x.id === id) || llm.PROVIDERS.at(-1);
  const prev = f.dataset.provider;
  if (prev) providerKeys.set(prev, f.key.value);
  f.key.value = p.local ? '' : providerKeys.get(p.id) || '';
  f.dataset.provider = p.id;
  modelFetch?.abort();
  if (p.id === 'custom') {
    const s = llm.loadSettings();
    f.base.value = s.customBase || '';
    f.model.value = s.customModel || '';
    f.base.focus();
  } else {
    f.base.value = p.base;
    f.model.value = p.model;
    (p.local ? f.model : f.key).focus();
  }
  renderProviderInfo(p);
}
let modelFetch = null;
async function fetchModelList() {
  const s = formSettings();
  modelFetch?.abort();
  const ctl = modelFetch = new AbortController();
  const note = $('#model-help');
  const btn = $('#btn-models');
  if (!s.base) { note.textContent = t('先填写接口地址。'); return; }
  if (!s.key && !llm.isLocalBase(s.base)) { note.textContent = t('先填写 API Key。'); return; }
  btn.disabled = true;
  note.textContent = t('正在获取模型列表…');
  try {
    const models = await llm.listModels(s, { signal: ctl.signal });
    if (ctl !== modelFetch) return;
    const known = llm.providerFor(s.base).models || [];
    $('#model-options').replaceChildren(...[...new Set([...known, ...models])].map(m => h('option', { value: m })));
    note.textContent = models.length ? t('找到 {0} 个模型，点模型名称输入框即可选择。', models.length) : t('这家服务没有返回模型列表，请直接填写模型名称。');
    if (models.length && !s.model) $('#form-settings').model.value = models[0];
  } catch (e) {
    if (ctl.signal.aborted) return;
    note.textContent = e instanceof llm.LlmError ? e.message : t('没能获取模型列表。请检查接口地址和 API Key。');
  } finally {
    btn.disabled = false;
  }
}
async function saveSettingsFromForm() {
  selectTheme($('#form-settings').elements.theme.value);
  localStorage.setItem(reduceMotionKey, $('#form-settings').reduceMotion.checked ? '1' : '0');
  applyMotionSetting();
  localStorage.setItem(clickLookupKey, $('#form-settings').clickLookup.checked ? '1' : '0');
  localStorage.setItem(reflowSetting, $('#form-settings').reflowAssist.checked ? '1' : '0');
  if (!state.current) renderCardEmpty();
  llm.saveSettings(formSettings());
  touchAccountSettings();
  refreshApiState();
  const before = JSON.stringify(loadInterests());
  saveInterests(state.interestsDraft || []);
  if (JSON.stringify(loadInterests()) !== before && !state.paper) { toast(t('研究兴趣已更新，正在为你刷新推荐论文。')); renderRecs({ refresh: true }); }
  const scholarForm = $('#form-settings');
  const oaKey = scholarForm.oaKey.value.trim();
  const scholarConfig = {
    ...(oaKey ? { openalexKey: oaKey } : {}),
    ...(!scholarForm.unpaywallEmail.disabled ? {
      unpaywallEmail: scholarForm.unpaywallEmail.value.trim(), llmPdfAssist: scholarForm.llmPdfAssist.checked,
    } : {}),
  };
  const scholarSave = Object.keys(scholarConfig).length ? scholar.saveConfig(scholarConfig) : Promise.resolve();
  const scholarSaved = scholarSave.then(() => true, () => {
    toast(t('论文检索设置保存失败，请重试。'));
    return false;
  });
  refreshApiState();
  if (state.paper) renderNotes();
  const f = $('#form-settings');
  const id = f.gClientId.value.trim(), secret = f.gClientSecret.value.trim();
  if (!$('#google-group').disabled && (id !== (f.gClientId.dataset.saved || '') || secret)) {
    const previousId = f.gClientId.dataset.saved || '';
    await saveGoogleConfig(id, secret, previousId, await scholarSaved ? t('API 设置已保存。') : '');
    return;
  }
  if (await scholarSaved) toast(t('API 设置已保存'));
}
async function clearGoogleConfig() {
  const f = $('#form-settings');
  const acc = state.account;
  const message = acc.status?.signedIn || acc.expired
    ? t('清除后会切回访客书架。重新配置客户端后可再次登录，已有书架和收藏词会保留。')
    : t('客户端 ID 与密钥将从本机移除。重新配置客户端后可再次登录。');
  if (!await confirmDlg(t('清除 Google 配置？'), message, t('清除配置'))) return;
  if (await saveGoogleConfig('', '', f.gClientId.dataset.saved || '')) closeDialog($('#dlg-settings'));
}

async function saveGoogleConfig(id, secret, previousId, savedMessage = '') {
  const acc = state.account;
  const changed = id !== previousId;
  const signedIn = acc.status?.signedIn;
  if (changed && (signedIn || acc.expired) && !await doLogout()) return false;
  if (acc.waiting || acc.loginAttempt) { stopLogin(); renderAccount(); }
  try {
    await google.saveConfig(id, id ? (secret || undefined) : '');
    await refreshAccount();
    const hint = acc.status?.signedIn ? ''
      : state.paper ? t('回到书库点「使用 Google 账号登录」即可开始同步。') : t('在账号卡点「使用 Google 账号登录」即可开始同步。');
    toast(!id ? savedMessage + t('Google 配置已清除。') : changed && signedIn
      ? t('Google 客户端已更换，请重新登录。') : (savedMessage + hint).trim());
    return true;
  } catch {
    const msg = t('Google 配置没有保存。请重试。');
    if ($('#dlg-settings').open) {
      const feedback = $('#settings-msg');
      feedback.textContent = msg;
      feedback.className = 'form-msg bad';
    } else toast(msg, settingsAction());
    return false;
  }
}

async function testSettings() {
  const msg = $('#settings-msg');
  const s = formSettings();
  if (!s.base) { msg.textContent = t('先填写接口地址。'); msg.className = 'form-msg bad'; return; }
  if (!s.model) { msg.textContent = t('先填写模型名称。'); msg.className = 'form-msg bad'; return; }
  if (!s.key && !llm.isLocalBase(s.base)) { msg.textContent = t('先填写 API Key。'); msg.className = 'form-msg bad'; return; }
  msg.textContent = t('正在发送测试请求…'); msg.className = 'form-msg';
  const t0 = performance.now();
  try {
    await llm.testConnection(s);
    msg.textContent = t('✓ 连接正常（响应 {0}ms，模型：{1}）', Math.round(performance.now() - t0), s.model); msg.className = 'form-msg ok';
  } catch (e) {
    const reason = e instanceof llm.LlmError ? e.message : t('未收到有效回复。请检查接口地址、模型名称和 API Key 后再测试。');
    msg.textContent = t('✗ 连接失败。{0}', reason); msg.className = 'form-msg bad';
  }
}

// ---------- review ----------
const rv = { open: false, queue: [], i: 0, flipped: false, masked: true, done: 0 };
function openReview(event) {
  if (rv.open) return;
  finishBookReturn?.();
  const opening = bookScene?.paper;
  const onReader = currentPage()?.matches('#flow, #pdfview');
  cancelBookScene({ restore: !onReader });
  if (opening && onReader) finishOpeningPaper(opening).catch(console.error);
  closeBookplate({ immediate: true });
  closeFolderPopover({ immediate: true });
  toggleAccount(false);
  toggleTheme(false);
  toggleHighlightFilter(false);
  hideFormula();
  closeBookTranslation();
  setAltOriginal(false);
  clearTimeout(clickLookupTimer);
  const all = [...state.vocab.values()];
  rv.queue = all.filter(w => srs.isDue(w.srs || srs.newCard(0))).sort((a, b) => (a.srs?.due || 0) - (b.srs?.due || 0));
  rv.i = 0; rv.done = 0; rv.flipped = false; rv.masked = true;
  rv.trigger = event?.currentTarget || document.activeElement;
  setReviewOpen(true);
  clearInk(true);
  cancelFlight();
  renderReview();
}
function extraPractice() {
  rv.queue = [...state.vocab.values()].sort((a, b) => (a.srs?.due || 0) - (b.srs?.due || 0)).slice(0, 10);
  rv.i = 0; rv.flipped = false; renderReview();
}
function setReviewOpen(open) {
  rv.open = open;
  const review = $('#review');
  showSurface(review, open, { enter: 380, exit: 260, transform: 'none', enterEase: sceneEase });
  if (open) {
    rv.cosmos = mountCosmos($('#review-cosmos'), { reduced: reduced() });
  } else {
    rv.cosmos?.destroy();
    rv.cosmos = null;
    rv.grading = false;
    $('#review-stage').replaceChildren();
  }
  for (const el of $$('.topbar, #layout, #toasts')) el.inert = open;
  updateNav();
  syncHomeArt();
}

function closeReview() {
  if (!rv.open) return;
  setReviewOpen(false);
  const trigger = rv.trigger?.isConnected ? rv.trigger : $('#btn-review');
  trigger.focus({ preventScroll: true });
  refreshVocab();
}

function showReviewCard(card, outgoing) {
  const stage = $('#review-stage');
  if (outgoing && stage.contains(outgoing)) {
    stage.append(card);
    const effects = outgoing.getAnimations({ subtree: true }).filter(a => a.animationName?.startsWith('rv-grade-press'));
    Promise.allSettled(effects.map(a => a.finished)).then(() => outgoing.remove());
  } else stage.replaceChildren(card);
  focusReviewAction(card);
}

function focusReviewAction(card) {
  ($('.rv-reveal-button:not([inert]), .rv-grade-button', card) || $('button', card) || $('#btn-review-close'))
    .focus({ preventScroll: true });
}

function reviewFades() {
  return reduced() || !!$('#review-cosmos [data-static]');
}

function reviewDelay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function fmtInterval(card) {
  const ms = card.due - Date.now();
  if (ms < 3600000) return t('{0} 分钟后', Math.max(1, Math.round(ms / 60000)));
  const d = Math.round(ms / 86400000);
  return t('{0} 天后', Math.max(1, d));
}

function renderReview(outgoing) {
  const total = state.vocab.size;
  const returnLabel = t('返回');
  $('#btn-review-close').textContent = returnLabel;
  const left = Math.max(0, rv.queue.length - rv.i);
  $('#review-stat').replaceChildren(t('待复习 '), number(left), t(' · 已复习 '), number(rv.done), t(' · 共收藏 '), number(total));
  if (!total) {
    showReviewCard(h('div', { class: 'pane-empty review-empty' }, h('h3', {}, t('没有可复习的词')),
      h('p', {}, t('你还没有收藏任何词。去论文里框选并收藏几个，这里会按遗忘曲线安排复习。')),
      h('div', {}, h('button', { class: 'btn primary', onclick: closeReview }, returnLabel))), outgoing);
    return;
  }
  if (rv.i >= rv.queue.length) {
    const now = Date.now();
    const next = [...state.vocab.values()].map(w => w.srs?.due || 0).filter(d => d > now).sort((a, b) => a - b)[0];
    const nextDate = next && new Date(next).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    showReviewCard(h('div', { class: 'pane-empty review-empty' }, h('h3', {}, rv.done ? t('今日复习已完成') : t('当前没有到期的词')),
      rv.done ? h('p', {}, t('这一轮复习了 {0} 个词。', rv.done)) : null,
      nextDate ? h('p', {}, t('下一个词将在 {0} 到期。', nextDate)) : null,
      h('div', { class: 'chips' }, h('button', { class: 'btn primary', onclick: closeReview }, returnLabel), h('button', { class: 'btn ghost', onclick: extraPractice }, t('提前多练 10 个')))), outgoing);
    return;
  }
  const word = rv.queue[rv.i];
  ensureReviewTranslation(word)?.catch(() => {});
  const card = h('div', { class: 'rv-card' + (outgoing ? ' rv-arriving' : '') }, reviewFace(word),
    h('div', { class: 'rv-front-action' }, h('button', { type: 'button', class: 'btn primary rv-reveal-button',
      onclick: flipReview, 'aria-keyshortcuts': 'Space Enter' }, t('显示解析 '), h('span', { class: 'kbd' }, 'Space'))));
  showReviewCard(card, outgoing);
}

function reviewFace(w) {
  const word = w.display || w.word;
  const cjk = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(word);
  return h('div', { class: 'rv-word-stage' },
    h('div', { class: 'rv-word-source rv-place' },
      w.discipline ? h('span', {}, w.discipline) : null,
      w.paperTitle ? h('span', { title: plainTex(w.paperTitle) }, shortTitle(w.paperTitle)) : null,
      h('span', { class: 'number' }, (rv.i + 1) + ' / ' + rv.queue.length)),
    h('div', { class: 'rv-word-title rv-place' },
      h('span', { class: 'rv-word-bloom', 'aria-hidden': 'true' }),
      h('div', { class: 'rv-word-glow' + (cjk ? ' rv-cjk' : ''), dataset: { len: [...word].length > 16 ? 'long' : 'short' } }, word)),
    h('p', { class: 'rv-word-phonetics rv-place' },
      w.phonetic ? h('span', {}, '/' + w.phonetic.replace(/^\/|\/$/g, '') + '/') : null,
      w.phonetic && w.pos ? ' · ' : null, w.pos || null),
    w.context ? reviewContext(w.context, word) : null);
}

function reviewContext(sentence, word) {
  const quote = quoteWithMark(sentence, word);
  const marks = $$('mark', quote).map(mark => {
    const button = h('button', { type: 'button', class: 'rv-cloze', onclick: toggleMask },
      h('span', {}, mark.textContent));
    mark.replaceWith(button);
    return button;
  });
  const toggle = h('button', { type: 'button', class: 'rv-cloze-toggle', onclick: toggleMask });
  function toggleMask() {
    // The reveal restores context locally. Manual edits on the front still use rv.masked.
    const masked = !quote.classList.contains('rv-masked');
    if (!rv.flipped) rv.masked = masked;
    updateReviewMask(context, masked, sentence);
  }
  const context = h('div', { class: 'rv-context rv-place' }, quote, marks.length ? toggle : null);
  updateReviewMask(context, rv.masked, sentence);
  return context;
}

function updateReviewMask(context, masked, sentence) {
  if (!context) return;
  const quote = $('.card-quote', context);
  quote.title = masked ? '' : sentence;
  quote.classList.toggle('rv-masked', masked);
  const toggle = $('.rv-cloze-toggle', context);
  if (toggle) toggle.textContent = masked ? t('显示句中原词') : t('遮住句中原词');
  for (const word of $$('.rv-cloze', context)) {
    word.classList.toggle('masked', masked);
    word.setAttribute('aria-label', masked ? t('点击显示句中原词') : t('点击遮住句中原词'));
    word.firstElementChild.setAttribute('aria-hidden', String(masked));
  }
}

function reviewGrades(w) {
  const labels = [t('忘了'), t('模糊'), t('记得'), t('很熟')];
  const shapes = [
    '<circle cx="6" cy="6" r="4.3" fill="none" stroke="currentColor" stroke-width="1.5" stroke-dasharray="6.7 2.3"/>',
    '<path d="M6 1 11 6 6 11 1 6Z" fill="none" stroke="currentColor"/><circle cx="6" cy="6" r="1.25" fill="currentColor"/>',
    '<circle cx="6" cy="6" r="3.5" fill="currentColor"/>',
    '<path d="M6 0.5 7.5 4.5 11.5 6 7.5 7.5 6 11.5 4.5 7.5 .5 6 4.5 4.5Z" fill="currentColor"/>',
  ];
  const card = w.srs || srs.newCard(0);
  return h('div', { class: 'rv-grade-bar' }, labels.map((label, g) => {
    const core = h('span', { class: 'rv-grade-core', 'aria-hidden': 'true' });
    core.innerHTML = '<svg viewBox="0 0 12 12" focusable="false">' + shapes[g] + '</svg>';
    const button = h('button', {
      type: 'button', class: 'rv-grade-button', 'aria-keyshortcuts': String(g + 1), onclick: () => grade(g),
      onpointerenter: () => rv.cosmos?.hoverGrade(g),
      onpointerleave: () => rv.cosmos?.hoverGrade(button.matches(':focus-visible') ? g : -1),
      onfocus: () => { if (button.matches(':focus-visible')) rv.cosmos?.hoverGrade(g); },
      onblur: () => rv.cosmos?.hoverGrade(button.matches(':hover') ? g : -1),
    }, core, h('span', { class: 'rv-grade-label' }, h('kbd', { class: 'number' }, g + 1), label),
    h('small', {}, fmtInterval(srs.review(card, g))));
    return h('div', { class: 'rv-grade-node', dataset: { grade: g } }, button);
  }));
}

// A word saved while the interface was in the other language: review shows a definition in the current language.
// It is generated once (prefetched while the front is shown), stored on the entry as tr[lang] and synced with it.
const reviewTranslating = new Map();
const reviewWordWrites = new Map();
function saveReviewWord(word, patch) {
  const previous = reviewWordWrites.get(word.word) || Promise.resolve();
  const job = previous.catch(() => {}).then(async () => {
    const latest = state.vocab.get(word.word) || word;
    const updated = { ...latest, ...patch(latest) };
    await store.updateWord(updated);
    state.vocab.set(updated.word, updated);
    return updated;
  }).finally(() => {
    if (reviewWordWrites.get(word.word) === job) reviewWordWrites.delete(word.word);
  });
  reviewWordWrites.set(word.word, job);
  return job;
}
function wordText(w) {
  const lang = getLang();
  if (!w.meaning || (w.lang || 'zh-CN') === lang) return { text: w, foreign: false };
  return { text: w.tr?.[lang] || null, foreign: true };
}
function ensureReviewTranslation(w) {
  const lang = getLang();
  if (wordText(w).text || !llm.hasKey()) return null;
  if (reviewTranslating.has(w.word)) return reviewTranslating.get(w.word);
  const job = (async () => {
    const paper = w.paperId ? await store.getPaper(w.paperId).catch(() => null) : null;
    const data = await llm.explainWord({ word: w.display || w.word, sentence: w.context || '', section: w.sectionTitle || '',
      paper: paper || { id: w.paperId || undefined, title: w.paperTitle || '' } }, { lang });
    const tr = { meaning: data.meaning || '', domain: data.domain?.field || '', domainExplain: data.domain?.explain || '', role: data.role || '' };
    const updated = await saveReviewWord(w, latest => ({ tr: { ...latest.tr, [lang]: tr } }));
    rv.queue = rv.queue.map(x => (x.word === w.word ? { ...x, tr: updated.tr } : x));
    return updated;
  })().finally(() => reviewTranslating.delete(w.word));
  reviewTranslating.set(w.word, job);
  return job;
}
function reviewBack(w) {
  const { text, foreign } = wordText(w);
  if (!text) {
    const here = langMeta(), from = langMeta(w.lang || 'zh-CN');
    const back = h('div', { class: 'rv-meaning-grid' });
    const refresh = () => {
      const current = rv.queue[rv.i];
      if (back.isConnected && current?.word === w.word) back.replaceWith(reviewBack(current));
    };
    const generate = () => {
      back.replaceChildren(h('div', { class: 'rv-meaning-section' }, h('h3', {}, t('释义')),
        h('p', { role: 'status', class: 'reflow-working' }, t('正在用{0}生成释义…', t(here.label)))));
      Promise.resolve(ensureReviewTranslation(w)).then(refresh, () => {
        back.replaceChildren(h('div', { class: 'rv-meaning-section' }, h('h3', {}, t('释义')), h('p', {}, t('{0}释义生成失败。', t(here.label))),
          h('button', { type: 'button', class: 'btn ghost sm', onclick: generate }, t('重试'))));
      });
    };
    if (llm.hasKey()) generate();
    else back.append(h('div', { class: 'rv-meaning-section' }, h('h3', {}, t('释义')),
      h('p', {}, t('这个词只有{0}释义。配置 API 后可以用{1}生成。', t(from.label), t(here.label))),
      h('button', { type: 'button', class: 'btn ghost sm', onclick: openSettings }, t('打开 API 设置'))));
    return back;
  }
  return h('div', { class: 'rv-meaning-grid' + (foreign ? ' is-translated' : '') },
    h('div', { class: 'rv-meaning-section' }, h('h3', {}, t('释义')), h('p', {}, text.meaning || t('这个词还没有释义，可在收藏词中打开所属论文后解析。'))),
    text.domain || text.domainExplain ? h('div', { class: 'rv-meaning-section' }, h('h3', {}, t('所属领域')), text.domain ? h('span', { class: 'field-tag' }, text.domain) : null, h('p', {}, text.domainExplain || '')) : null,
    text.role ? h('div', { class: 'rv-meaning-section' }, h('h3', {}, t('本文作用')), h('p', {}, text.role)) : null);
}

function flipReview() {
  const card = $('#review-stage .rv-card:not(.rv-leaving)');
  if (!card || rv.flipped) return;
  rv.flipped = true;
  const word = rv.queue[rv.i];
  $('.rv-reveal-button', card).inert = true;
  updateReviewMask($('.rv-context', card), false, word.context);
  card.append(h('div', { class: 'rv-divider', 'aria-hidden': 'true' }),
    h('div', { class: 'rv-meaning-veil', tabindex: 0, role: 'region', 'aria-label': t('释义') }, reviewBack(word)),
    reviewGrades(word));
  // Resolve the front geometry even if the incoming word was revealed immediately.
  card.getBoundingClientRect();
  card.classList.add('is-revealed');
  rv.cosmos?.setRevealed(true);
  rv.cosmos?.pulse('reveal');
  focusReviewAction(card);
}

async function grade(g) {
  if (rv.grading || !rv.flipped) return;
  const card = $('#review-stage .rv-card:not(.rv-leaving)');
  const w = rv.queue[rv.i];
  if (!card || !w) return;
  const current = () => rv.open && card.isConnected && rv.queue[rv.i]?.word === w.word;
  const finishReveal = ['rv-divider-in', 'rv-veil-in', 'rv-grade-in', 'rv-fade-in', 'rv-action-out', 'rv-cloze-in'];
  for (const animation of card.getAnimations({ subtree: true })) {
    if (animation.transitionProperty === 'transform' || finishReveal.includes(animation.animationName)) animation.finish();
  }
  const selected = $('.rv-grade-node[data-grade="' + g + '"]', card);
  const rect = $('.rv-grade-core', selected).getBoundingClientRect();
  const fade = reviewFades();
  const started = performance.now();
  const score = srs.review(w.srs || srs.newCard(0), g);
  rv.grading = true;
  selected.classList.add('is-selected');
  card.classList.add('rv-leaving');
  card.dataset.grade = String(g);
  card.inert = true;
  $('#btn-review-close').focus({ preventScroll: true });
  rv.cosmos?.hoverGrade(-1);
  rv.cosmos?.pulse('grade-' + g, { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
  try {
    await saveReviewWord(w, () => ({ srs: score }));
    if (!current()) return;
    await reviewDelay(Math.max(0, (fade ? 150 : 180) - (performance.now() - started)));
    if (!current()) return;
    rv.cosmos?.setRevealed(false);
    await reviewDelay(Math.max(0, (fade ? 150 : 240) - (performance.now() - started)));
    if (!current()) return;
    const nextWord = { ...rv.queue[rv.i], srs: score };
    rv.queue[rv.i] = nextWord;
    rv.done++; rv.i++; rv.flipped = false; rv.masked = true;
    if (g === 0) rv.queue.push(nextWord);
    rv.grading = false;
    renderReview(card);
  } catch {
    if (!current()) return;
    rv.grading = false;
    selected.classList.remove('is-selected');
    card.classList.remove('rv-leaving');
    delete card.dataset.grade;
    card.inert = false;
    rv.cosmos?.setRevealed(true);
    $('.rv-grade-button', selected).focus({ preventScroll: true });
    toast(t('复习评分未保存，请重试。'));
  }
}

function reviewKey(e) {
  if (e.key === 'Escape') { closeReview(); return; }
  if (e.key === 'Tab') {
    const buttons = $$('#review button:not(:disabled), #review a[href]').filter(button => !button.closest('[hidden], [inert]'));
    const edge = e.shiftKey ? buttons[0] : buttons.at(-1);
    const wrap = e.shiftKey ? buttons.at(-1) : buttons[0];
    if (document.activeElement === edge || !$('#review').contains(document.activeElement)) {
      e.preventDefault();
      wrap?.focus();
    }
    return;
  }
  if (rv.i >= rv.queue.length) return;
  if (!rv.flipped && !rv.grading && e.key === ' ' && !e.altKey && !e.ctrlKey && !e.metaKey) {
    if (e.target?.closest?.('.rv-cloze, .rv-cloze-toggle')) return;
    e.preventDefault();
    flipReview();
  } else if (rv.flipped && /^[1-4]$/.test(e.key) && !e.altKey && !e.ctrlKey && !e.metaKey) {
    e.preventDefault();
    grade(Number(e.key) - 1);
  }
}

// ---------- desk (home) ----------
function goHome({ scrollToShelf = false } = {}) {
  ++pageIntent;
  finishBookReturn?.();
  cancelBookScene({ restore: false });
  if (!$('#review').hidden) closeReview();
  stopSearch();
  if (state.paper && scrollToShelf) returnBook({ scrollToShelf });
  else if (state.paper) { resetReader(); positionHome({ scrollToShelf }); }
  else {
    showPage($('#empty'));
    document.title = t('Marginalia · 页边');
    if (!shelf.rendered) renderHome();
    else if ($('#shelf-rows').clientWidth !== shelf.width) paintShelfRows();
    positionHome({ scrollToShelf });
  }
}

function positionHome({ scrollToShelf, book = null } = {}) {
  if (scrollToShelf) {
    $('#bookshelf').scrollIntoView({ block: 'start', behavior: reduced() ? 'instant' : 'smooth' });
    $('#bookshelf-title').focus({ preventScroll: true });
  } else {
    readingScroll().scroller.scrollTo({ top: book ? shelf.returnScroll || 0 : 0, behavior: 'instant' });
  }
}

function pinOutgoing(outgoing) {
  const rect = outgoing.getBoundingClientRect();
  const viewport = $('#reader').getBoundingClientRect();
  const topClip = Math.max(0, viewport.top - rect.top, -rect.top);
  const bottomClip = Math.max(0, rect.bottom - innerHeight, rect.bottom - viewport.bottom);
  for (const name of ['left', 'top', 'width', 'height']) outgoing.style.setProperty(`--return-${name}`, `${rect[name]}px`);
  outgoing.style.setProperty('--return-clip', `inset(${topClip}px 0 ${bottomClip}px)`);
  outgoing.dataset.bookReturn = '';
}

function unpinOutgoing(outgoing) {
  delete outgoing.dataset.bookReturn;
  for (const name of ['left', 'top', 'width', 'height', 'clip']) outgoing.style.removeProperty(`--return-${name}`);
}

function returnBook({ scrollToShelf }) {
  const outgoing = currentPage();
  if (!outgoing?.matches('#flow, #pdfview')) { resetReader(); positionHome({ scrollToShelf }); return; }
  rememberUpdatePosition();
  const paper = state.paper;
  flushProgress();
  if (!paper.trial) {
    const summary = state.shelf.find(item => item.id === paper.id);
    if (summary) Object.assign(summary, { progress: paper.progress, openedAt: paper.openedAt });
  }
  const home = $('#empty');
  const content = $('.home-content', home);
  const oldInert = outgoing.inert;
  const quiet = reduced();
  const events = new AbortController();
  let settle;
  const done = new Promise(resolve => { settle = resolve; });
  let landed;
  const finish = () => {
    events.abort();
    for (const el of [outgoing, content, landed].filter(Boolean)) {
      for (const animation of el.getAnimations()) animation.cancel();
    }
    outgoing.inert = oldInert;
    unpinOutgoing(outgoing);
    finishBookReturn = null;
    settle();
    syncHomeArt();
  };
  finishBookReturn = finish;
  swapPanels(outgoing, outgoing, { kind: 'page' });
  pinOutgoing(outgoing);
  outgoing.inert = true;
  resetReader(home, { animated: false, outgoing: done, refreshHome: false });
  paintDesk();
  paintShelf();
  positionHome({ scrollToShelf, book: paper.trial ? null : paper });
  motion(outgoing, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.97)' }],
    { duration: quiet ? 180 : 200, easing: outEase }).then(() => { if (finishBookReturn === finish) delete outgoing.dataset.bookReturn; });
  const homeFrames = quiet ? [{ opacity: 0 }, { opacity: 1 }]
    : [{ opacity: 0, filter: 'blur(3px)' }, { opacity: 1, filter: 'none' }];
  motion(content, homeFrames, { duration: quiet ? 180 : 240, easing: revealEase });

  const landing = paper.trial ? null : shelf.buttons.get(paper.id);
  if (landing) {
    landed = landing;
    if (!scrollToShelf) landing.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    motion(landing, [{ opacity: .8, transform: 'translateY(-14px)' }, { opacity: 1, transform: 'none' }],
      { duration: 160, delay: quiet ? 0 : 180, easing: revealEase });
  }
  const timer = setTimeout(() => {
    if (landing?.isConnected && !scrollToShelf) {
      setShelfFocus(landing);
      restoreShelfFocus(landing);
    }
    finish();
    refreshShelfCount({ repaint: false }).catch(console.error);
  }, quiet ? 180 : 340);
  events.signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
  for (const event of ['pointerdown', 'keydown']) document.addEventListener(event, () => {
    finish();
    refreshShelfCount({ repaint: false }).catch(console.error);
  }, { capture: true, once: true, signal: events.signal });
}

function paintDesk() {
  const desk = $('#desk');
  const paper = groupShelves(state.shelf, { sort: 'recent' })[0].papers.find(p => p.openedAt);
  desk.hidden = !paper;
  if (!paper) { desk.replaceChildren(); return; }
  if (desk.dataset.signature === JSON.stringify([paper.id, paper.title, paper.authors, paper.progress, paperDiscipline(paper)])
      && desk.childElementCount) return;
  desk.dataset.signature = JSON.stringify([paper.id, paper.title, paper.authors, paper.progress, paperDiscipline(paper)]);
  const cover = h('span', { class: 'desk-cover' },
    texElement('strong', {}, paper.title || t('未命名论文')),
    authorLine(paper) ? h('span', {}, authorLine(paper).split(/[,;；、，]/u, 1)[0]) : null,
    h('span', { class: 'desk-discipline' }, paperDiscipline(paper)));
  cover.style.setProperty('--spine-cloth', spineMetrics(paper).color);
  const button = h('button', { type: 'button', class: 'desk-book', onclick: () => openBook(paper, cover, { mode: 'desk' }) },
    cover, h('span', { class: 'desk-caption' }, number(readPercent(paper)), h('span', {}, paperProgress(paper) > 0 ? t('继续阅读') : t('开始阅读'))));
  const focused = desk.contains(document.activeElement);
  desk.replaceChildren(h('h2', {}, t('案头')), button);
  if (focused) button.focus({ preventScroll: true });
  if (!$('#empty').hidden && !finishBookReturn) staggerIn([button]);
}

async function renderHome() {
  if (state.paper) return;
  await refreshShelfCount({ repaint: false });
  if (state.paper || bookScene) return;
  const initial = !shelf.rendered;
  shelf.rendered = true;
  paintDesk();
  paintShelf({ transition: initial, initial });
  renderRecs();
}

const SOURCE_LABEL = { drive: 'Google Drive', arxiv: 'arXiv', url: t('网页链接'), local: t('本地文件') };
function sourceOf(p) {
  if (p.source?.type) return p.source;
  if (p.arxiv) return { type: 'arxiv', id: p.arxiv.id, url: p.sourceUrl || `https://arxiv.org/pdf/${p.arxiv.id}` };
  if (p.sourceUrl) return { type: 'url', url: p.sourceUrl };
  return { type: 'local', name: p.fileName };
}
const sourceLabel = p => sourceOf(p).via === 'openalex' ? 'OpenAlex' : SOURCE_LABEL[sourceOf(p).type] || t('本地文件');

// ---------- Google account ----------
const dbFor = user => 'marginalia-u-' + user.sub;
const lastSyncKey = () => 'marginalia.lastSync.' + (state.account.status?.user?.sub || state.account.lastUser?.sub || '');

async function initAccount() {
  const acc = state.account;
  try { acc.status = await google.status(); } catch { acc.status = { configured: false, signedIn: false, user: null, unavailable: true }; }
  try { acc.lastUser = JSON.parse(localStorage.getItem('marginalia.lastUser') || 'null'); } catch { acc.lastUser = null; }
  if (acc.status.signedIn) {
    acc.lastUser = acc.status.user;
    localStorage.setItem('marginalia.lastUser', JSON.stringify(acc.lastUser));
    useAccountDb(dbFor(acc.status.user));
  } else if (acc.lastUser && (acc.status.configured || acc.status.unavailable)) {
    // Signed in before and never signed out: the login expired. Keep showing that account's shelf.
    acc.expired = true;
    useAccountDb(dbFor(acc.lastUser));
  } else {
    acc.lastUser = null;
    localStorage.removeItem('marginalia.lastUser');
    useAccountDb('marginalia');
  }
  acc.lastSync = Number(localStorage.getItem(lastSyncKey())) || null;
  renderAccount();
}

async function refreshAccount() {
  const acc = state.account;
  const previous = acc.status;
  try {
    const status = await google.status();
    if (acc.status === previous) {
      acc.status = acc.expired ? { ...status, signedIn: false, user: null } : status;
    }
  } catch {}
  renderAccount();
}

// Google shows "access denied: the app has not completed verification" (403) when the user is not a test user.
// The browser never comes back from that page, so this help sits next to the sign-in button and the waiting card.
function loginHelp(st) {
  if (st.builtin) return null;
  return h('details', { class: 'login-help' },
    h('summary', {}, t('登录时看到「禁止访问…尚未完成 Google 验证流程」？')),
    h('p', {}, t('你的 Google Cloud 应用处于「测试」状态，只有测试用户能登录。打开「受众」页，在「测试用户」里点「+ Add users」，加上你的 Gmail 并保存，然后回来重新点登录。不需要提交验证。')),
    h('button', { type: 'button', class: 'btn ghost sm', onclick: () => google.openOutside('https://console.cloud.google.com/auth/audience').catch(() => toast(t('无法打开浏览器，请手动访问 console.cloud.google.com/auth/audience。'))) }, t('打开「受众」页 ↗')));
}

// ---------- folder sync ----------
const folderKeyPref = 'marginalia.folderSyncKey';
const folderKeyAllowed = () => localStorage.getItem(folderKeyPref) === '1';

async function initFolderSync() {
  try { Object.assign(state.folder, await folderSync.status()); }
  catch { state.folder.folder = null; }
  renderAccount();
}

async function loadFolderSuggestions() {
  if (state.folder.suggest) return;
  state.folder.suggest = [];
  try { state.folder.suggest = await folderSync.suggest(); } catch { /* older server */ }
  renderAccount();
}

async function useSyncFolder(folder, { create = false } = {}) {
  if (!folder || state.folder.busy) return;
  state.folder.busy = true;
  renderAccount();
  try {
    const next = await folderSync.setFolder(folder, { create });
    Object.assign(state.folder, next, { typing: false });
    state.account.syncError = null;
    state.account.lastSync = null;
    toast(t('已开始用「{0}」同步。在其他电脑上选同一个文件夹即可。', next.folder));
    runSync();
  } catch (e) {
    toast(t('无法使用这个文件夹：{0}', e.message));
  } finally {
    state.folder.busy = false;
    renderAccount();
  }
}

async function pickSyncFolder() {
  if (window.marginaliaApp?.chooseFolder) {
    const folder = await window.marginaliaApp.chooseFolder(state.folder.folder || state.folder.suggest?.[0]?.root || '');
    if (folder) useSyncFolder(folder, { create: true });
    return;
  }
  // The web version cannot open a native picker: type the path instead.
  state.folder.typing = true;
  renderAccount();
  $('#folder-path')?.focus();
}

async function stopFolderSync() {
  if (state.folder.busy) return;
  state.account.syncCtl?.abort();
  await state.account.syncWork?.catch(() => {});
  try {
    Object.assign(state.folder, await folderSync.setFolder(''));
    state.account.syncError = null;
    toast(t('已停止文件夹同步。文件夹里的数据保持不变，本机数据也不受影响。'));
  } catch (e) { toast(t('无法停止同步：{0}', e.message)); }
  renderAccount();
  if (syncBackend() === 'google') scheduleSync(1000);
}

/** "刚刚" / "5 分钟前" / "3 小时前" / "12月4日 14:05" for a past timestamp. */
function ago(at) {
  const s = Math.max(0, (Date.now() - at) / 1000);
  if (s < 60) return t('刚刚');
  if (s < 3600) return t('{0} 分钟前', Math.floor(s / 60));
  if (s < 86400) return t('{0} 小时前', Math.floor(s / 3600));
  const d = new Date(at);
  return t('{0}月{1}日 {2}:{3}', d.getMonth() + 1, d.getDate(), String(d.getHours()).padStart(2, '0'), String(d.getMinutes()).padStart(2, '0'));
}

function folderBlock() {
  const fd = state.folder, acc = state.account;
  const kicker = h('p', { class: 'label-caps' }, t('同步文件夹'));
  if (fd.folder) {
    const line = !fd.available ? t('找不到这个文件夹，请确认网盘客户端已启动')
      : acc.syncing ? t('正在同步…')
      : acc.syncError ? t('同步失败 · 点「立即同步」重试')
      : acc.lastSync ? t('上次同步：{0}', ago(acc.lastSync)) : t('尚未同步');
    const keyBox = h('input', { type: 'checkbox', checked: folderKeyAllowed() || undefined, onchange: e => {
      localStorage.setItem(folderKeyPref, e.target.checked ? '1' : '0');
      touchAccountSettings('llm');
    } });
    return h('section', { class: 'folder-sync' }, kicker,
      h('h3', {}, t('正在用文件夹同步')),
      h('p', { class: 'folder-path', title: fd.folder }, fd.folder),
      h('p', { class: 'sync-line' + (acc.syncError || !fd.available ? ' bad' : '') }, line),
      acc.syncError ? h('p', { class: 'form-msg bad' }, acc.syncError) : null,
      h('label', { class: 'check' }, keyBox, h('span', {}, t('同时同步 API Key'), h('small', {}, t('会以明文写进这个文件夹，只在文件夹仅你自己可见时勾选。')))),
      h('div', { class: 'row' },
        h('button', { class: 'btn ghost', disabled: acc.syncing || undefined, onclick: () => runSync() }, acc.syncing ? t('同步中…') : t('立即同步')),
        h('button', { class: 'btn link', onclick: pickSyncFolder }, t('更换文件夹')),
        h('button', { class: 'btn link', onclick: stopFolderSync }, t('停止同步'))));
  }
  loadFolderSuggestions();
  const picks = (fd.suggest || []).slice(0, 3).map(item =>
    h('button', { type: 'button', class: 'folder-pick', disabled: fd.busy || undefined, onclick: () => useSyncFolder(item.folder, { create: true }) },
      h('b', {}, t('用 {0} 同步', t(item.label))), h('small', {}, item.folder)));
  const typing = fd.typing && h('form', { class: 'folder-type', onsubmit: e => {
    e.preventDefault();
    useSyncFolder($('#folder-path').value.trim(), { create: true });
  } },
    h('input', {
      id: 'folder-path', class: 'input',
      placeholder: isMacUA() ? t('例如 ~/Library/CloudStorage/Dropbox/Marginalia') : t('例如 G:\\我的云端硬盘\\Marginalia'),
      'aria-label': t('同步文件夹路径'),
    }),
    h('button', { class: 'btn primary', type: 'submit' }, t('使用')));
  return h('section', { class: 'folder-sync' }, kicker,
    h('h3', {}, t('用网盘文件夹同步')),
    h('p', {}, t('选一个由 Google 云端硬盘、OneDrive、Dropbox 或 iCloud 同步的文件夹。书架、笔记、收藏词和 PDF 原文件会通过它同步到你的其他电脑，不需要登录。')),
    picks.length ? h('div', { class: 'folder-picks' }, ...picks) : null,
    typing || null,
    h('div', { class: 'row' }, h('button', { class: 'btn ghost', disabled: fd.busy || undefined, onclick: pickSyncFolder }, picks.length ? t('选择其他文件夹…') : t('选择文件夹…'))));
}

function renderAccount() {
  const acc = state.account, st = acc.status || {};
  const card = $('#account-card');
  const kicker = h('p', { class: 'label-caps' }, t('Google 账号'));
  let body;
  if (acc.waiting) {
    body = [h('h3', {}, t('等待浏览器授权…')),
      h('p', {}, window.marginaliaApp
        ? t('授权完成后会自动回到 Marginalia。如果浏览器没有弹出，可以重新打开。')
        : t('授权完成后切回这个页面即可，会自动更新。如果浏览器没有弹出，可以重新打开。')),
      h('div', { class: 'row' },
        h('button', { class: 'btn ghost', onclick: reopenLogin }, t('重新打开授权页')),
        h('button', { class: 'btn link', onclick: () => cancelLogin() }, t('取消登录')))];
  } else if (st.unavailable) {
    body = [h('h3', {}, t('本地服务不支持 Google 登录')), h('p', {}, t('请用最新版 Marginalia 启动后再试。书架与收藏词仍保存在这台电脑。'))];
  } else if (!st.configured) {
    body = [h('h3', {}, t('当前为访客模式')),
      h('p', {}, t('书架与收藏词目前只保存在这台电脑。登录 Google 后，可同步到你自己的 Drive 应用数据区，也能直接导入 Drive 里的 PDF。')),
      googleButton(openGoogleSetup),
      h('p', { class: 'hint' }, t('第一次使用需要约 5 分钟的一次性设置，之后一键登录。'))];
  } else if (st.signedIn) {
    const u = st.user || {};
    const avatar = u.picture
      ? h('img', { class: 'avatar', src: u.picture, alt: '', referrerpolicy: 'no-referrer', onerror: e => e.target.replaceWith(h('span', { class: 'avatar' }, (u.email || '?')[0].toUpperCase())) })
      : h('span', { class: 'avatar' }, (u.email || '?')[0].toUpperCase());
    const line = acc.syncing ? t('正在同步到 Google Drive…')
      : acc.syncError ? t('同步失败 · 点下方「立即同步」重试')
      : acc.lastSync ? t('上次同步：{0}', ago(acc.lastSync)) : t('尚未同步');
    body = [h('div', { class: 'who' }, avatar, h('span', { class: 'id' },
        u.name ? h('b', {}, u.name) : null, h('span', { class: 'email', title: u.email }, u.email))),
      h('p', { class: 'sync-line' + (acc.syncError ? ' bad' : '') }, line),
      acc.syncError ? h('p', { class: 'form-msg bad' }, acc.syncError) : null,
      h('div', { class: 'row' },
        h('button', { class: 'btn ghost', disabled: acc.syncing, onclick: () => runSync() }, acc.syncing ? t('同步中…') : t('立即同步')),
        h('button', { class: 'btn link', onclick: doLogout }, t('退出登录')))];
  } else if (acc.expired && acc.lastUser) {
    body = [h('h3', {}, t('Google 登录已过期')),
      h('p', {}, t('云同步已暂停。这里显示的是 {0} 的书架；重新登录即可恢复同步和 Drive 导入，本地修改不会丢失。', acc.lastUser.email)),
      h('div', { class: 'row' },
        h('button', { class: 'btn ghost', onclick: startLogin }, t('重新登录')),
        h('button', { class: 'btn link', onclick: doLogout }, t('切换为访客')))];
  } else {
    body = [h('h3', {}, t('当前为访客模式')),
      h('p', {}, t('书架与收藏词目前只保存在这台电脑。登录 Google 后，数据会自动同步到你的 Drive 应用数据区，不经过第三方服务器。')),
      googleButton(startLogin),
      loginHelp(st)];
  }
  const google = h('details', { class: 'google-alt', open: st.signedIn || acc.waiting || acc.expired || undefined },
    h('summary', {}, state.folder.folder ? t('Google 账号（已改用文件夹同步）') : t('或者用 Google 账号同步')),
    state.folder.folder && st.signedIn ? h('p', { class: 'hint' }, t('设置了同步文件夹后，Google Drive 云同步暂停；仍可从 Drive 导入 PDF。')) : null,
    kicker, ...[body].flat().filter(Boolean));
  card.replaceChildren(folderBlock(), google);
  $('#btn-account').textContent = state.folder.folder ? t('同步')
    : st.signedIn ? st.user?.name || st.user?.email || t('Google 账号') : acc.expired ? t('登录过期') : t('同步');
  renderSyncBadge();
  if ($('#dlg-import').open && !$('#ipane-drive').hidden) renderDrivePane({ reload: false });
}

function renderSyncBadge() {
  const acc = state.account, st = acc.status || {};
  const b = $('#btn-sync');
  let s, ico, lbl, tip;
  const fd = state.folder.folder;
  if (fd && acc.syncing) { s = 'syncing'; ico = '↻'; lbl = t('同步中'); tip = t('正在与同步文件夹 {0} 同步…', fd); }
  else if (fd && (acc.syncError || !state.folder.available)) { s = 'error'; ico = '✕'; lbl = t('同步失败'); tip = t('{0}。点击立即重试。', acc.syncError || t('找不到同步文件夹')); }
  else if (fd && acc.lastSync) { s = 'ok'; ico = '✓'; lbl = t('已同步'); tip = t('已同步到文件夹 {0} · 上次同步：{1}（点击立即同步）', fd, ago(acc.lastSync)); }
  else if (fd) { s = 'off'; ico = '○'; lbl = t('尚未同步'); tip = t('同步文件夹：{0}（点击立即同步）', fd); }
  else if (st.signedIn && acc.syncing) { s = 'syncing'; ico = '↻'; lbl = t('同步中'); tip = t('正在与 Google Drive 同步书架、评注与收藏词…'); }
  else if (st.signedIn && acc.syncError) { s = 'error'; ico = '✕'; lbl = t('同步失败'); tip = t('上次同步失败：{0}。点击立即重试。', acc.syncError); }
  else if (st.signedIn && acc.lastSync) { s = 'ok'; ico = '✓'; lbl = t('已同步'); tip = t('已同步到 Google Drive · 上次同步：{0}（点击立即同步）', ago(acc.lastSync)); }
  else if (st.signedIn) { s = 'off'; ico = '○'; lbl = t('尚未同步'); tip = t('已登录 Google · 尚未同步（点击立即同步）'); }
  else if (acc.expired) { s = 'error'; ico = '✕'; lbl = t('登录过期'); tip = t('Google 登录已过期，云同步已暂停。点击打开 Google 账号重新登录。'); }
  else { s = 'off'; ico = '○'; lbl = t('未同步'); tip = t('数据目前只保存在这台电脑。点击选择一个网盘文件夹来同步。'); }
  b.dataset.state = s;
  b.title = tip;
  b.setAttribute('aria-label', t('{0}。{1}', lbl, tip));
  $('.ico', b).textContent = ico;
  $('.lbl', b).textContent = lbl;
}

function onSyncBadge() {
  const acc = state.account, st = acc.status || {};
  if (syncBackend()) { if (!acc.syncing) runSync(); return; }
  toggleAccount(true);
  $('#account-card button')?.focus();
}

// Standard "Sign in with Google" button (Google brand guidelines: white, multicolour G).
const G_LOGO = '<svg viewBox="0 0 48 48" width="18" height="18" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.650z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.190C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>';
function googleButton(onclick, label = t('使用 Google 账号登录')) {
  const b = h('button', { type: 'button', class: 'gsi-btn', onclick });
  b.innerHTML = G_LOGO;
  b.append(h('span', {}, label));
  return b;
}

// ---------- Google first-time setup wizard ----------
const gsetup = { step: 1 };
function openGoogleSetup() {
  if ($('#dlg-import').open) closeDialog($('#dlg-import'));
  $('#form-gsetup').reset();
  $('#form-gsetup').csecret.type = 'password';
  $('#gsetup-reveal').textContent = t('显示');
  $('#gsetup-msg').textContent = '';
  showGStep(1);
  showDialog($('#dlg-gsetup'));
}
function showGStep(n) {
  gsetup.step = n;
  $$('#form-gsetup .gstep').forEach(s => { s.hidden = Number(s.dataset.step) !== n; });
  $$('#gsetup-steps li').forEach(li => {
    const k = Number(li.dataset.step);
    li.classList.toggle('done', k < n);
    li.classList.toggle('on', k === n);
    const b = $('button', li);
    if (k === n) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
  });
  $('#gsetup-prev').disabled = n === 1;
  $('#gsetup-next').hidden = n === 4;
  $('#gsetup-save').hidden = n !== 4;
  $('#gsetup-msg').textContent = '';
}
function readClientJson(text) {
  let raw;
  try { raw = JSON.parse(text); } catch { return null; }
  const c = raw.installed || raw.web || raw;
  if (!c?.client_id) return null;
  return { id: c.client_id, secret: c.client_secret || '', web: Boolean(raw.web) };
}
function gsetupMsg(text, tone = '') {
  const msg = $('#gsetup-msg');
  msg.className = 'form-msg' + (tone ? ' ' + tone : '');
  msg.textContent = text;
}
async function loadClientFile(file) {
  if (!file) return;
  if (file.size > 64 * 1024) { gsetupMsg(t('这个文件太大，不像 Google 下载的凭据 JSON。'), 'bad'); return; }
  const c = readClientJson(await file.text());
  if (!c) { gsetupMsg(t('没有在文件里找到客户端 ID。请确认下载的是 OAuth 客户端的 JSON（client_secret_….json）。'), 'bad'); return; }
  const f = $('#form-gsetup');
  f.cid.value = c.id;
  f.csecret.value = c.secret;
  if (c.web) gsetupMsg(t('这是「Web 应用」类型的凭据，登录可能失败。请改建「桌面应用」类型。'), 'bad');
  else gsetupMsg(t('已读取客户端 ID 和密钥，点「保存并登录」即可。'), 'ok');
}
function bindGoogleSetup() {
  const f = $('#form-gsetup');
  f.addEventListener('submit', e => {
    e.preventDefault();
    if (gsetup.step === 4) saveGoogleSetup();
  });
  $$('#form-gsetup [data-open]').forEach(b => {
    b.onclick = () => google.openOutside(b.dataset.open).catch(() => toast(t('无法打开浏览器，请手动访问 console.cloud.google.com。')));
  });
  $('#gsetup-prev').onclick = () => showGStep(Math.max(1, gsetup.step - 1));
  $('#gsetup-next').onclick = () => showGStep(Math.min(4, gsetup.step + 1));
  $$('#gsetup-steps button').forEach(b => { b.onclick = () => showGStep(Number(b.closest('li').dataset.step)); });
  $('#gsetup-file').onchange = e => { const f = e.target.files[0]; e.target.value = ''; loadClientFile(f); };
  const drop = $('#gsetup-drop');
  drop.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('#gsetup-file').click(); } };
  drop.ondragover = e => { e.preventDefault(); e.stopPropagation(); drop.classList.add('over'); };
  drop.ondragleave = () => drop.classList.toggle('over', false);
  drop.ondrop = e => { e.preventDefault(); e.stopPropagation(); drop.classList.toggle('over', false); loadClientFile(e.dataTransfer.files[0]); };
  for (const field of [f.cid, f.csecret]) field.addEventListener('paste', e => {
    const c = readClientJson(e.clipboardData.getData('text'));
    if (!c) return;
    e.preventDefault();
    f.cid.value = c.id; f.csecret.value = c.secret;
    if (c.web) gsetupMsg(t('这是「Web 应用」类型的凭据，登录可能失败。请改建「桌面应用」类型。'), 'bad');
    else gsetupMsg(t('已从粘贴的 JSON 自动填入客户端 ID 和密钥。'), 'ok');
  });
  $('#gsetup-reveal').onclick = () => {
    const show = f.csecret.type === 'password';
    f.csecret.type = show ? 'text' : 'password';
    $('#gsetup-reveal').textContent = show ? t('隐藏') : t('显示');
  };
  $('#btn-open-gsetup').onclick = () => { closeDialog($('#dlg-settings')); openGoogleSetup(); };
  async function saveGoogleSetup() {
    const btn = $('#gsetup-save');
    if (btn.disabled || f.closest('dialog').inert) return;
    const id = f.cid.value.trim(), secret = f.csecret.value.trim();
    if (!id.endsWith('.apps.googleusercontent.com')) {
      gsetupMsg(t('客户端 ID 应以 .apps.googleusercontent.com 结尾，请检查是否复制完整。'), 'bad'); f.cid.focus(); return;
    }
    if (!secret) { gsetupMsg(t('还差客户端密钥（GOCSPX- 开头）。'), 'bad'); f.csecret.focus(); return; }
    btn.disabled = true;
    gsetupMsg(t('正在保存…'));
    try {
      await google.saveConfig(id, secret);
      state.account.status = await google.status();
      closeDialog($('#dlg-gsetup'));
      renderAccount();
      startLogin();
    } catch {
      gsetupMsg(t('保存失败：本地服务没有响应。请重启 Marginalia 后再试。'), 'bad');
    } finally { btn.disabled = false; }
  }
}

function openGoogleSettings() {
  closeDialog($('#dlg-import'));
  openSettings({ google: true });
}

const settingsAction = () => ({ label: t('打开 API 设置'), run: openGoogleSettings });
const cancelledLogin = t('已取消 Google 登录，当前仍为访客模式。');
const expiredLogin = t('Google 登录已过期，云同步已暂停。请重新登录以恢复同步和 Drive 导入。');

function showLoginFailure(reason) {
  toast(t('Google 登录失败（{0}）。请检查网络连接，或打开「API 设置」核对客户端 ID 与密钥后重试。', reason), settingsAction());
}

async function startLogin() {
  const acc = state.account;
  if (acc.loginAttempt || acc.signingOut) return;
  if (!acc.status?.configured) { openGoogleSetup(); return; }
  const attempt = acc.loginAttempt = { started: Date.now() };
  try {
    // A Drive 401 can leave a stored login even after its requests stop working.
    if (acc.expired && (await google.status()).signedIn) await google.logout();
    if (acc.loginAttempt !== attempt) return;
    const { url } = await google.login();
    if (acc.loginAttempt !== attempt) return;
    acc.loginUrl = url;
    acc.waiting = true;
    renderAccount();
    pollLogin(attempt);
    reopenLogin();
  } catch {
    if (acc.loginAttempt !== attempt) return;
    stopLogin();
    renderAccount();
    showLoginFailure(t('无法发起授权'));
  }
}

async function reopenLogin() {
  const { loginUrl } = state.account;
  if (!loginUrl) return;
  try { await google.openOutside(loginUrl); }
  catch { toast(t('无法打开浏览器。请点击「重新打开授权页」重试。')); }
}

function pollLogin(attempt) {
  const acc = state.account;
  let checking = false;
  acc.poll = setInterval(async () => {
    if (acc.loginAttempt !== attempt) return;
    if (Date.now() - attempt.started >= 10 * 60 * 1000) {
      stopLogin();
      renderAccount();
      toast(t('Google 登录已超时，请重新点击「使用 Google 账号登录」。'));
      return;
    }
    if (checking) return;
    checking = true;
    let st;
    try { st = await google.status(); } catch { return; } finally { checking = false; }
    if (acc.loginAttempt !== attempt) return;
    if (st.lastLogin?.at > attempt.started) {
      stopLogin();
      renderAccount();
      if (st.lastLogin.result === 'cancelled') toast(cancelledLogin);
      else showLoginFailure(st.lastLogin.message);
      return;
    }
    if (!st.signedIn) return;
    stopLogin();
    window.marginaliaApp?.focusWindow?.()?.catch(() => {});
    await onSignedIn(st);
  }, 1500);
}

function stopLogin() {
  const acc = state.account;
  clearInterval(acc.poll);
  acc.loginAttempt = null;
  acc.loginUrl = null;
  acc.waiting = false;
}

function cancelLogin() {
  stopLogin();
  renderAccount();
  toast(state.account.expired ? t('已取消 Google 登录，云同步仍处于暂停状态。') : cancelledLogin);
}

async function countDatabase(name) {
  const prev = rawStore.currentDatabase();
  rawStore.useDatabase(name);
  try {
    const [papers, words] = await Promise.all([rawStore.listPapers(), rawStore.listWords()]);
    return { papers: papers.length, words: words.length };
  } finally { rawStore.useDatabase(prev); }
}

async function onSignedIn(st) {
  const acc = state.account;
  const user = st.user;
  const resumePdf = acc.expired && acc.lastUser?.sub === user.sub && state.view === 'pdf' ? state.paper?.id : null;
  resetDrive();
  if (state.paper) resetReader();
  const guest = await countDatabase('marginalia').catch(() => ({ papers: 0, words: 0 }));
  acc.status = st;
  acc.expired = false;
  acc.syncError = null;
  acc.lastUser = user;
  localStorage.setItem('marginalia.lastUser', JSON.stringify(user));
  useAccountDb(dbFor(user));
  acc.lastSync = Number(localStorage.getItem(lastSyncKey())) || null;
  await offerGuestMerge(user, guest);
  await reloadLibrary();
  if (resumePdf) {
    const savedPaper = await store.getPaper(resumePdf);
    if (savedPaper && !state.paper) {
      await openPaper(savedPaper);
      if (state.paper?.id === resumePdf) setView('pdf');
    }
  }
  toast(t('已登录 {0}，正在同步书架与收藏词。', user.email));
  runSync({ quiet: true });
}

/** First sign-in of this account on this computer: offer to fold the guest shelf into it (once). */
async function offerGuestMerge(user, guest) {
  const mergedKey = 'marginalia.merged.' + user.sub;
  if (localStorage.getItem(mergedKey)) return;
  guest ??= await countDatabase('marginalia').catch(() => ({ papers: 0, words: 0 }));
  if (guest.papers || guest.words) {
    const ok = await confirmDlg(t('合并访客书架到这个账号？'),
      t('访客模式下已有 {0} 篇论文和 {1} 个收藏词。并入 {2} 后，这些内容会一起同步到你的 Google Drive；暂不合并则会留在访客模式，退出登录后仍可查看。', guest.papers, guest.words, user.email),
      t('并入账号'), t('暂不合并'), { tone: 'primary' });
    if (ok) {
      const n = await rawStore.mergeFromDatabase('marginalia');
      toast(t('已将 {0} 篇论文和 {1} 个收藏词并入 {2}。', n.papers, n.words, user.email));
    }
  }
  localStorage.setItem(mergedKey, '1');
}

async function doLogout() {
  const acc = state.account;
  if (acc.signingOut) return false;
  acc.signingOut = true;
  const email = acc.status?.user?.email || acc.lastUser?.email || '';
  const work = acc.syncWork;
  acc.syncCtl?.abort();
  try {
    try { await google.logout(); }
    catch {
      if (acc.status?.signedIn) {
        if ($('#dlg-settings').open) {
          $('#settings-msg').textContent = t('退出 Google 登录失败。请重试。');
          $('#settings-msg').className = 'form-msg bad';
        } else toast(t('退出 Google 登录失败。请重试。'));
        return false;
      }
    }
    await work?.catch(() => {});
    clearTimeout(syncTimer);
    stopLogin();
    resetDrive();
    if (state.paper) resetReader();
    acc.status = { ...(acc.status || {}), signedIn: false, user: null };
    acc.expired = false; acc.lastUser = null; acc.syncError = null; acc.lastSync = null;
    localStorage.removeItem('marginalia.lastUser');
    useAccountDb('marginalia');
    await reloadLibrary();
    toast(email ? t('已退出 {0}，当前已切换为访客书架。', email) : t('已切换为访客书架。'));
    return true;
  } finally {
    acc.signingOut = false;
  }
}

async function reloadLibrary() {
  await restorePendingProgress();
  await refreshVocab();
  await refreshShelfCount();
  if (!state.paper) await renderHome();
  renderAccount();
}

// ---------- cloud sync ----------
let syncTimer;
/** Where this library syncs: a chosen folder wins over the Google account, so the two never fight. */
function syncBackend() {
  if (state.folder.folder) return 'folder';
  const acc = state.account;
  return acc.status?.signedIn && !acc.signingOut && !acc.expired ? 'google' : null;
}
function scheduleSync(delay = 5000) {
  if (!syncBackend()) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => runSync({ quiet: true }), delay);
}

function syncMessage(e, backend = 'google') {
  if (backend === 'folder') return e.message?.replace(/[。！!？?]+$/, '') || t('无法读写同步文件夹');
  if (e.status === 0) return t('无法连接 Google Drive');
  if (e.status === 403 || e.status === 429 || e.status === 507) return t('Google Drive 暂时限流或空间不足');
  return e.message?.replace(/[。！!？?]+$/, '') || t('暂时无法完成同步');
}

async function handleAuthExpired() {
  const acc = state.account;
  if (acc.expired || acc.signingOut) return;
  acc.expired = true;
  acc.syncError = null;
  acc.status = { ...acc.status, signedIn: false, user: null };
  acc.syncCtl?.abort();
  resetDrive();
  renderAccount();
  await refreshAccount();
  if (acc.expired && !acc.signingOut) toast(expiredLogin, { label: t('重新登录'), run: startLogin });
}

async function runSync({ quiet = false } = {}) {
  const acc = state.account;
  const backend = syncBackend();
  if (!backend) return;
  if (acc.syncing) { acc.again = true; return; }
  clearTimeout(syncTimer);
  const ctl = acc.syncCtl = new AbortController();
  const { signal } = ctl;
  acc.syncing = true;
  renderAccount();
  const db = rawStore.currentDatabase();
  try {
    const source = backend === 'folder' ? folderSync.syncApi : google.syncApi;
    const api = {
      list: () => source.list(signal),
      get: name => source.get(name, signal),
      put: (name, value) => source.put(name, value, signal),
    };
    // The API key goes into a shared folder only when the user ticks the box for it.
    const settings = backend === 'folder'
      ? { get: () => folderSync.folderSettings(accountSettings(), folderKeyAllowed()), apply: applyAccountSettings }
      : { get: accountSettings, apply: applyAccountSettings };
    const work = acc.syncWork = (async () => {
      const result = await syncNow({ api, store: rawStore, settings });
      if (backend === 'folder') {
        const pdfs = await folderSync.syncPdfs({ api: folderSync.syncApi, store: rawStore, signal });
        result.files.downloaded += pdfs.downloaded;
        result.pdfs = pdfs;
      }
      return result;
    })();
    const res = await work;
    if (signal.aborted || rawStore.currentDatabase() !== db) return;
    acc.syncError = null;
    acc.lastSync = Date.now();
    localStorage.setItem(lastSyncKey(), String(acc.lastSync));
    if (res.settings === 'pulled' || res.settings === 'merged') {
      const hadKey = !$('#api-state').hidden ? false : true;
      refreshApiState();
      if (!state.paper) renderRecs();
      if (state.paper && !state.paper.analysis) renderNotes();
      if (!quiet || (!hadKey && llm.hasKey())) toast(backend === 'folder' ? t('已从同步文件夹取回 API 设置、研究兴趣和书架分类。') : t('已从 Google 账号同步 API 设置、研究兴趣和文件夹。'));
    }
    const current = state.paper;
    if (current && (current.trial || res.files.downloaded)) {
      const saved = await rawStore.getPaper(current.id);
      if (signal.aborted || rawStore.currentDatabase() !== db) return;
      if (state.paper === current && saved && !saved.trial) {
        const promoted = current.trial;
        const reflowChanged = current.parseVersion !== saved.parseVersion ||
          JSON.stringify(current.assist) !== JSON.stringify(saved.assist) ||
          JSON.stringify(current.reflowOriginal) !== JSON.stringify(saved.reflowOriginal) ||
          current.title !== saved.title || current.authors !== saved.authors || current.abstract !== saved.abstract;
        const highlightsChanged = JSON.stringify(current.highlights) !== JSON.stringify(saved.highlights);
        const analysisFields = ['analysis', 'analysisMeta', 'disciplinesLLM'];
        const analysisChanged = analysisFields.some(field => JSON.stringify(current[field]) !== JSON.stringify(saved[field]));
        if (highlightsChanged) {
          current.highlights = saved.highlights;
          highlightState.error = false;
        }
        if (analysisChanged) {
          for (const field of analysisFields) current[field] = saved[field];
          highlightState.overview = {};
          $('#flow-disc')?.replaceChildren(...discChips(current));
        }
        if (reflowChanged) {
          const anchor = state.view === 'flow' && flowReadingAnchor();
          for (const field of ['title', 'authors', 'abstract', 'assist', 'reflowOriginal', 'parseVersion',
            'sections', 'outline', 'references', 'pdfFront', 'trustedMetadata', 'stats']) current[field] = saved[field];
          renderReflowStatus();
          repaintReflow(anchor);
        } else if (highlightsChanged || analysisChanged) {
          if (highlightsChanged) {
            indexReaderHighlights();
            refreshHighlightRanges();
            updateSpotlightToc();
          }
          renderNotes();
          if (highlightState.focus) drawSpotlightLine();
        }
        if (promoted) {
          current.trial = false;
          current.folders = saved.folders;
          renderTrialBanner(current);
        }
      }
    }
    if (res.papers.pulled || res.words.pulled || res.files.downloaded) {
      await refreshVocab();
      await refreshShelfCount();
      if (!state.paper) await renderHome();
    }
    if (!quiet && !signal.aborted) toast(backend === 'folder' ? t('已同步到文件夹') : t('已同步到 Google Drive'));
  } catch (e) {
    if (signal.aborted || rawStore.currentDatabase() !== db) return;
    if (e.status === 401 && backend === 'google') {
      await handleAuthExpired();
    } else {
      acc.syncError = syncMessage(e, backend);
      if (!quiet) {
        const next = backend === 'folder' ? t('请确认网盘客户端已启动、文件夹还在，然后点「立即同步」重试。')
          : e.status === 0 ? t('恢复网络后点「立即同步」重试。')
          : e.status === 403 || e.status === 429 || e.status === 507 ? t('请检查 Drive 空间后重试。')
          : t('请稍后点「立即同步」重试。');
        toast(t('同步失败：{0}。本地修改已保留，{1}', acc.syncError, next), { label: t('立即同步'), run: () => runSync() });
      }
    }
  } finally {
    acc.syncCtl = null;
    acc.syncWork = null;
    acc.syncing = false;
    renderAccount();
    if (acc.again) { acc.again = false; scheduleSync(1000); }
  }
}

function requestStatus(message, ctl) {
  const elapsed = h('span', { class: 'hint' });
  const cancel = h('button', { type: 'button', class: 'btn link', hidden: true, onclick: () => ctl.abort() }, t('取消'));
  const el = h('div', { class: 'request-status' }, h('span', { role: 'status' }, message), elapsed, cancel);
  const start = Date.now();
  const timer = setInterval(() => {
    const seconds = Math.floor((Date.now() - start) / 1000);
    if (seconds < 10) return;
    elapsed.textContent = t('已用时 {0}s', seconds);
    cancel.hidden = false;
  }, 500);
  const stop = () => clearInterval(timer);
  ctl.signal.addEventListener('abort', stop, { once: true });
  return { el, stop };
}

function stopPdfFetch() {
  const ctl = state.pdfFetch;
  if (!ctl) return;
  state.pdfFetch = null;
  ctl.abort();
  $('#pdfview').replaceChildren();
}

function showMissingPdf(src, box) {
  const local = src.type === 'local';
  const expired = state.account.expired;
  box.replaceChildren(h('div', { class: 'pane-empty pdf-missing' },
    h('h3', {}, t('这台电脑上没有原版 PDF')),
    h('p', {}, local
      ? t('这篇论文是在另一台电脑通过本地文件导入的。云同步包含目录、重排正文、评注和收藏词，不上传本地原版 PDF。你可以继续阅读重排正文，或改从 Google Drive / arXiv 导入以在多台电脑自动获取原版 PDF。')
      : expired ? t('这篇论文来自 Google Drive。重新登录后会自动重新获取原版 PDF。')
        : t('这篇论文来自 Google Drive。使用 Google 账号登录后会自动重新获取原版 PDF。')),
    h('div', { class: 'request-status' },
      local ? null : expired ? h('button', { class: 'btn ghost', onclick: startLogin }, t('重新登录')) : googleButton(startLogin),
      h('button', { class: local ? 'btn ghost' : 'btn link', onclick: () => setView('flow') }, t('切回重排正文')))));
}

async function fetchMissingPdf(paper, box) {
  const src = sourceOf(paper);
  const acc = state.account;
  if (src.type === 'local' || (src.type === 'drive' && (!acc.status?.signedIn || acc.expired))) {
    showMissingPdf(src, box);
    return false;
  }
  stopPdfFetch();
  const ctl = state.pdfFetch = new AbortController();
  const { signal } = ctl;
  const activity = requestStatus(t('正在从 {0} 重新获取原版 PDF…', sourceLabel(paper)), ctl);
  activity.el.classList.add('pdf-loading');
  box.replaceChildren(activity.el);
  try {
    let bytes;
    if (src.type === 'drive') bytes = await google.driveFile(src.fileId, signal);
    else {
      const r = await fetch(`/api/fetch?url=${encodeURIComponent(src.url)}`, { signal });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      bytes = new Uint8Array(await r.arrayBuffer());
    }
    signal.throwIfAborted();
    const pdf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    // Keep openedAt and progress written since the paper was opened.
    const fresh = await rawStore.getPaper(paper.id);
    signal.throwIfAborted();
    if (fresh) await rawStore.savePaperFromSync({ ...fresh, pdf });
    signal.throwIfAborted();
    paper.pdf = pdf;
    return true;
  } catch (e) {
    if (state.pdfFetch !== ctl) return false;
    if (e.status === 401 && !signal.aborted) {
      await handleAuthExpired();
      if (state.pdfFetch === ctl) showMissingPdf(src, box);
    } else {
      const msg = signal.aborted ? t('已取消获取原版 PDF。')
        : t('未能自动获取原版 PDF（{0}）。重排正文与评注仍可正常阅读，你也可以稍后重试。', e.message);
      box.replaceChildren(h('div', { class: 'pdf-loading' },
        renderIssue({ msg, action: [t('重试获取'), renderPdfView] }),
        h('button', { class: 'btn ghost sm', onclick: () => setView('flow') }, t('切回重排正文'))));
    }
    return false;
  } finally {
    activity.stop();
    if (state.pdfFetch === ctl) state.pdfFetch = null;
  }
}

// ---------- Google Drive import ----------
const drive = { q: '', files: [], next: null, error: null, ctl: null, timer: 0, activity: null, cancelled: false };

function resetDrive() {
  clearTimeout(drive.timer);
  drive.ctl?.abort();
  Object.assign(drive, { q: '', files: [], next: null, error: null, ctl: null, timer: 0, activity: null, cancelled: false });
  $('#ipane-drive').replaceChildren();
}

function renderDrivePane({ reload = false } = {}) {
  const pane = $('#ipane-drive');
  const acc = state.account, st = acc.status || {};
  const gate = (title, text, ...actions) => pane.replaceChildren(h('div', { class: 'pane-empty' },
    h('h3', {}, title), h('p', {}, text), actions.length ? h('div', { class: 'request-status' },
      actions.map((a, i) => a instanceof Node ? a : h('button', { type: 'button', class: i ? 'btn link' : 'btn ghost', onclick: a[1] }, a[0]))) : null));
  if (acc.waiting) return gate(t('等待浏览器授权…'), t('已在浏览器打开 Google 登录页。授权完成后，这里会自动列出你的 PDF。'),
    [t('重新打开授权页'), reopenLogin], [t('取消登录'), cancelLogin]);
  if (st.unavailable) return gate(t('本地服务不支持 Google 登录'), t('请用最新版 Marginalia 启动后再试。'));
  if (!st.configured) return gate(t('使用 Google 账号导入 Drive 论文'), t('登录后可直接选取你 Google Drive 里的 PDF，并在多台电脑同步。首次使用需按向导完成一次配置。'), googleButton(openGoogleSetup));
  if (acc.expired) return gate(t('Google 登录已过期'), t('重新登录后即可继续导入 Drive 里的论文。'), [t('重新登录'), startLogin]);
  if (!st.signedIn) return gate(t('登录后即可导入 Drive 里的论文'), t('登录 Google 账号后，可直接选取你的 Drive PDF，换电脑时也能自动重新获取原版 PDF。'), googleButton(startLogin));

  if (!$('#drive-q', pane)) {
    reload = true;
    const q = h('input', { class: 'input', id: 'drive-q', type: 'search', placeholder: t('搜索 Drive 中的 PDF 文件名…'), 'aria-label': t('搜索 Drive 中的 PDF'), autocomplete: 'off', value: drive.q });
    q.addEventListener('input', () => {
      clearTimeout(drive.timer);
      drive.timer = setTimeout(() => { drive.q = q.value.trim(); loadDrive(true); }, 300);
    });
    q.addEventListener('keydown', e => { if (e.key === 'Enter') e.preventDefault(); });
    pane.replaceChildren(h('div', { class: 'drive-tools' }, q,
      h('button', { id: 'btn-refresh-drive', type: 'button', class: 'btn ghost', onclick: () => loadDrive(true) }, t('刷新列表'))),
      h('div', { class: 'drive-list', id: 'drive-list', role: 'list' }));
  }
  if (reload && (!drive.ctl || drive.ctl.signal.aborted)) loadDrive(true); else paintDriveList();
}

async function loadDrive(reset) {
  const acc = state.account;
  if (!acc.status?.signedIn || acc.expired || acc.signingOut) return;
  if (reset) { drive.files = []; drive.next = null; }
  drive.ctl?.abort();
  const ctl = drive.ctl = new AbortController();
  const activity = drive.activity = requestStatus(t('正在读取 Google Drive 中的 PDF…'), ctl);
  drive.error = null;
  drive.cancelled = false;
  paintDriveList();
  try {
    const r = await google.driveList(drive.q, reset ? '' : drive.next, ctl.signal);
    ctl.signal.throwIfAborted();
    if (ctl !== drive.ctl) return;
    drive.files.push(...(r.files || []));
    drive.next = r.nextPageToken || null;
  } catch (e) {
    if (ctl !== drive.ctl) return;
    if (ctl.signal.aborted) drive.cancelled = true;
    else if (e.status === 401) await handleAuthExpired();
    else drive.error = e;
  } finally {
    activity.stop();
    if (ctl === drive.ctl) {
      drive.ctl = null;
      drive.activity = null;
      paintDriveList();
    }
  }
}

function fmtSize(n) {
  n = Number(n) || 0;
  if (n >= 1048576) return `${(n / 1048576).toFixed(1)} MB`;
  if (n >= 1024) return `${Math.round(n / 1024)} KB`;
  return n ? `${n} B` : '';
}
function fmtModified(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (d.toDateString() === new Date().toDateString())
    return t('修改于 今天 {0}', d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false }));
  return t('修改于 {0}', d.toLocaleDateString('sv-SE'));
}

function paintDriveList() {
  const box = $('#drive-list');
  if (!box) return;
  $('#btn-refresh-drive').disabled = Boolean(drive.ctl);
  const onShelf = new Map(state.shelf.filter(p => p.source?.type === 'drive').map(p => [p.source.fileId, p]));
  const rows = drive.files.map(f => {
    const paper = onShelf.get(f.id);
    return h('div', { class: 'drive-item', role: 'listitem' },
      h('span', { class: 'n' }, h('span', { class: 'name', title: f.name }, f.name), paper ? h('span', { class: 'tag' }, t('已在书架')) : null),
      h('span', { class: 'd' }, [fmtSize(f.size), fmtModified(f.modifiedTime)].filter(Boolean).join(' · ')),
      paper
        ? h('button', { type: 'button', class: 'btn link', onclick: () => { closeDialog($('#dlg-import')); openPaper(paper); } }, t('打开'))
        : h('button', { type: 'button', class: 'btn ghost sm', onclick: e => { e.currentTarget.disabled = true; e.currentTarget.textContent = t('导入中…'); importDrive(f); } }, t('导入')));
  });
  const tail = [];
  if (drive.ctl) {
    if (drive.next) tail.push(h('button', { type: 'button', class: 'btn ghost more', disabled: true }, t('正在加载…')));
    tail.push(drive.activity.el);
  } else if (drive.cancelled) {
    tail.push(renderIssue({ msg: t('已取消读取 Google Drive。'), action: [t('重试'), () => loadDrive(!drive.files.length)] }));
  } else if (drive.error) tail.push(renderIssue({ msg: t('无法读取 Google Drive（{0}）。请检查网络后重试。', drive.error.message), action: [t('重试'), () => loadDrive(!drive.files.length)] }));
  else if (!drive.files.length && drive.q) tail.push(h('div', { class: 'pane-empty' }, h('h3', {}, t('没有找到匹配的 PDF')),
    h('p', {}, t('Drive 中没有文件名包含「{0}」的 PDF。换个关键词，或清空搜索查看全部文件。', drive.q)),
    h('button', { type: 'button', class: 'btn ghost', onclick: () => { drive.q = ''; $('#drive-q').value = ''; loadDrive(true); } }, t('清空搜索'))));
  else if (!drive.files.length) tail.push(h('div', { class: 'pane-empty' }, h('h3', {}, t('Drive 里还没有 PDF 文件')),
    h('p', {}, t('这里只显示你 Google Drive 中的 PDF 文档。上传论文到 Drive 后，点刷新即可看到。')),
    h('button', { type: 'button', class: 'btn ghost', onclick: () => loadDrive(true) }, t('刷新列表'))));
  else if (drive.next) tail.push(h('button', { type: 'button', class: 'btn ghost more', onclick: () => loadDrive(false) }, t('加载更多')));
  else tail.push(h('p', { class: 'hint drive-status' }, t('已显示全部 {0} 个 PDF', drive.files.length)));
  box.replaceChildren(...rows, ...tail);
}

async function importDrive(f) {
  if (state.importCtl) return;
  const folders = takeImportFolders();
  closeDialog($('#dlg-import'));
  const ctl = state.importCtl = new AbortController();
  progress(t('正在从 Google Drive 下载《{0}》…', shortTitle(f.name)), 0.08);
  try {
    const bytes = await google.driveFile(f.id, ctl.signal);
    ctl.signal.throwIfAborted();
    await ingest(bytes, { fileName: f.name, source: { type: 'drive', fileId: f.id, name: f.name }, ctl, folders });
  } catch (e) {
    progressDone();
    if (ctl.signal.aborted) toast(t('已取消导入。'));
    else if (e.status === 401) await handleAuthExpired();
    else if (e.status === 413) toast(t('PDF 超过 60 MB，请换成较小的文件。'));
    else toast(t('无法从 Google Drive 下载这个文件（{0}）。请重试，或下载后本地拖入。', e.message), { label: t('导入论文'), run: () => openImport('drive') });
  } finally {
    progressDone();
    state.importCtl = null;
  }
}

boot().catch(e => {
  console.error(e);
  toast(t('无法打开书库。请确认浏览器允许本地存储，再重新加载。'), { label: t('重新加载'), run: () => location.reload() });
});
