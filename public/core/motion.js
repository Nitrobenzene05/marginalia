const running = new WeakMap();
const dialogs = new WeakMap();
const panelExits = new WeakMap();
const indicators = new WeakMap();

const easeOut = 'cubic-bezier(.05,.7,.1,1)';
const easeIn = 'cubic-bezier(.3,0,.8,.15)';
const move = 'cubic-bezier(.2,0,0,1)';
const reveal = 'cubic-bezier(.22,1,.36,1)';
const snap = 'cubic-bezier(.08,.99,.33,1)';

export function reduced() {
  if (typeof window === 'undefined') return true;
  return !!(document.documentElement.hasAttribute('data-reduce-motion')
    || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
}

export function animate(el, keyframes, opts = {}) {
  if (typeof el?.animate !== 'function') return Promise.resolve();
  const previous = running.get(el);
  let frames = keyframes;
  const { hold = false, fromCurrent = true, ...timing } = typeof opts === 'number' ? { duration: opts } : opts;
  let options = { fill: 'both', ...timing };
  const list = Array.isArray(frames);
  if (reduced()) {
    frames = list
      ? frames.map(({ opacity, offset }) => ({ opacity: opacity ?? 1, offset }))
      : { opacity: frames.opacity ?? [1, 1], offset: frames.offset };
    const delay = Math.min(30, Math.max(0, options.delay || 0));
    options = { ...options, delay, endDelay: 0, duration: Math.min(180 - delay, Number(options.duration) || 0), iterations: 1, easing: 'linear' };
  }
  // Reversing an in-flight transition starts from what is currently on screen.
  if (fromCurrent && previous && previous.playState !== 'idle' && list && frames.length) {
    const computed = el.ownerDocument.defaultView.getComputedStyle(el);
    const first = { ...frames[0] };
    for (const prop of ['opacity', 'transform', 'filter', 'gridTemplateRows']) {
      if (prop in first) first[prop] = computed[prop];
    }
    frames = [first, ...frames.slice(1)];
  }
  previous?.cancel();
  const current = el.animate(frames, options);
  running.set(el, current);
  return current.finished.catch(() => {}).finally(() => {
    if (running.get(el) !== current) return;
    // Keep the final frame until the caller releases the shared elements together.
    if (hold && current.playState === 'finished') {
      current.addEventListener('cancel', () => {
        if (running.get(el) === current) running.delete(el);
      }, { once: true });
      return;
    }
    running.delete(el);
    current.cancel();
  });
}

export function dialogOrigin(triggerRect, dialogRect) {
  const percent = (center, edge, size) => size > 0
    ? Number(Math.max(0, Math.min(100, (center - edge) / size * 100)).toFixed(2)) : 50;
  if (!triggerRect || !dialogRect) return '50% 50%';
  const x = percent(triggerRect.left + triggerRect.width / 2, dialogRect.left, dialogRect.width);
  const y = percent(triggerRect.top + triggerRect.height / 2, dialogRect.top, dialogRect.height);
  return `${x}% ${y}%`;
}

function dialogState(dlg) {
  if (dialogs.has(dlg)) return dialogs.get(dlg);
  const state = { revision: 0, closing: null };
  dialogs.set(dlg, state);
  dlg.addEventListener('cancel', event => {
    if (event.defaultPrevented) return;
    event.preventDefault();
    closeDialog(dlg);
  });
  return state;
}

export function openDialog(dlg, { from = dlg.ownerDocument.activeElement } = {}) {
  const state = dialogState(dlg);
  if (dlg.open && !state.closing) return Promise.resolve();
  dlg.inert = false;
  const trigger = from?.getBoundingClientRect?.();
  const opening = !dlg.open;
  ++state.revision;
  state.closing = null;
  dlg.removeAttribute('data-motion-closing');
  if (opening) {
    dlg.showModal();
    dlg.style.transformOrigin = dialogOrigin(trigger, dlg.getBoundingClientRect());
  }
  const drawer = dlg.classList.contains('drawer');
  const motion = animate(dlg, [
    { opacity: 0, transform: drawer ? 'translateX(-24px)' : 'scale(.95) translateY(10px)', filter: drawer ? 'none' : 'blur(6px)' },
    { opacity: 1, transform: 'none', filter: 'none' },
  ], { duration: drawer ? 280 : 240, easing: drawer ? easeOut : snap });
  if (drawer) staggerIn(dlg.querySelectorAll('#toc-drawer-content a'));
  return motion;
}

export function closeDialog(dlg) {
  if (!dlg?.open) return Promise.resolve();
  const state = dialogState(dlg);
  if (state.closing) return state.closing;
  dlg.inert = true;
  const revision = ++state.revision;
  const drawer = dlg.classList.contains('drawer');
  dlg.setAttribute('data-motion-closing', '');
  state.closing = animate(dlg, [
    { opacity: 1, transform: 'none', filter: 'none' },
    { opacity: 0, transform: drawer ? 'translateX(-24px)' : 'scale(.95) translateY(10px)', filter: drawer ? 'none' : 'blur(6px)' },
  ], { duration: drawer ? 200 : 170, easing: easeIn }).then(() => {
    if (state.revision !== revision) return;
    state.closing = null;
    dlg.inert = false;
    if (dlg.open) dlg.close();
    dlg.removeAttribute('data-motion-closing');
  });
  return state.closing;
}

const panels = {
  tab: { enter: 160, exit: 100, from: 'translateY(6px)', to: 'translateY(-3px)' },
  segment: { enter: 150, exit: 110, from: 'none', to: 'none' },
  view: { enter: 220, exit: 150, from: 'scale(.99)', to: 'scale(.99)' },
  page: { enter: 360, exit: 180, from: 'translateY(14px)', to: 'translateY(-6px)', blur: 'blur(4px)' },
};

export function swapPanels(fromEl, toEl, { kind = 'tab' } = {}) {
  const segment = kind === 'tab' && (toEl || fromEl)?.matches('[role="tabpanel"], [data-panel-segment]');
  const spec = panels[segment ? 'segment' : kind] || panels.tab;
  const group = (toEl || fromEl)?.parentElement;
  const previous = panelExits.get(group);
  if (previous) {
    running.get(previous.el)?.cancel();
    previous.restore();
  }
  if (fromEl === toEl) return Promise.resolve();
  let exit;
  if (fromEl && !fromEl.hidden) {
    const rect = fromEl.getBoundingClientRect();
    const display = fromEl.ownerDocument.defaultView.getComputedStyle(fromEl).display;
    const relative = group.classList.contains('import-panels');
    const bounds = group.getBoundingClientRect();
    const viewport = fromEl.ownerDocument.documentElement;
    const lowerEdge = kind === 'tab' ? group.querySelector('.tabs')?.getBoundingClientRect().bottom : 0;
    const clipEdges = [
      Math.max(0, Math.max(bounds.top, lowerEdge || 0) - rect.top),
      Math.max(0, rect.right - Math.min(bounds.right, viewport.clientWidth)),
      Math.max(0, rect.bottom - Math.min(bounds.bottom, viewport.clientHeight)),
      Math.max(0, Math.max(bounds.left, 0) - rect.left),
    ];
    const clip = relative ? 'inset(0)' : `inset(${clipEdges.map(edge => `${edge}px`).join(' ')})`;
    const left = relative ? fromEl.offsetLeft : rect.left;
    const top = relative ? fromEl.offsetTop : rect.top;
    const width = relative ? fromEl.offsetWidth : rect.width;
    const height = relative ? fromEl.offsetHeight : rect.height;
    const wasInert = fromEl.inert;
    const oldAria = fromEl.getAttribute('aria-hidden');
    fromEl.hidden = true;
    fromEl.inert = true;
    fromEl.setAttribute('aria-hidden', 'true');
    fromEl.dataset.panelExit = '';
    const exitStyles = {
      '--exit-display': display, '--exit-left': `${left}px`, '--exit-top': `${top}px`,
      '--exit-clip': clip, '--exit-width': `${width}px`, '--exit-height': `${height}px`,
    };
    for (const [name, value] of Object.entries(exitStyles)) fromEl.style.setProperty(name, value);
    const restore = () => {
      if (panelExits.get(group)?.restore !== restore) return;
      panelExits.delete(group);
      delete fromEl.dataset.panelExit;
      for (const name of Object.keys(exitStyles)) fromEl.style.removeProperty(name);
      if (oldAria == null) fromEl.removeAttribute('aria-hidden'); else fromEl.setAttribute('aria-hidden', oldAria);
      fromEl.inert = wasInert;
    };
    panelExits.set(group, { el: fromEl, restore });
    exit = animate(fromEl, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: spec.to }],
      { duration: spec.exit, easing: kind === 'page' ? reveal : easeIn }).then(restore);
  }
  if (!toEl) return exit || Promise.resolve();
  toEl.hidden = false;
  const enter = animate(toEl, [
    { opacity: 0, transform: spec.from, filter: spec.blur || 'none' },
    { opacity: 1, transform: 'none', filter: 'none' },
  ], { duration: spec.enter, easing: kind === 'page' ? reveal : move });
  return Promise.all([exit, enter]);
}

export function staggerDelays(n, step = 28, max = 8) {
  return Array.from({ length: Math.max(0, n) }, (_, i) => Math.min(i, Math.max(0, max)) * step);
}

export function staggerIn(elements, { step = 28, max = 8 } = {}) {
  const items = Array.from(elements || []).slice(0, 24);
  const delays = staggerDelays(items.length, step, max);
  return Promise.all(items.map((el, i) => {
    const delay = reduced() ? 0 : Math.min(419, delays[i]);
    return animate(el, [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }],
      { duration: Math.min(240, 420 - delay), delay, easing: reveal });
  }));
}

export function slideIndicator(container, activeEl) {
  if (!container) return Promise.resolve();
  let bar = indicators.get(container);
  if (!bar || bar.parentElement !== container) {
    if (!activeEl) return Promise.resolve();
    bar = container.ownerDocument.createElement('span');
    bar.className = 'motion-indicator';
    bar.setAttribute('aria-hidden', 'true');
    container.prepend(bar);
    indicators.set(container, bar);
  }
  if (!activeEl || !activeEl.getClientRects().length) {
    bar.hidden = true;
    return Promise.resolve();
  }
  const first = bar.hidden ? null : bar.getBoundingClientRect();
  running.get(bar)?.cancel();
  // Measure the target from layout offsets, independent of its hover/press transform.
  const vertical = container.classList.contains('toc-list');
  const segment = container.classList.contains('seg');
  Object.assign(bar.style, {
    left: `${vertical ? 0 : activeEl.offsetLeft}px`,
    top: vertical || segment ? `${activeEl.offsetTop}px` : `${activeEl.offsetTop + activeEl.offsetHeight - 2}px`,
    width: `${vertical ? 2 : activeEl.offsetWidth}px`,
    height: `${vertical || segment ? activeEl.offsetHeight : 2}px`,
  });
  bar.hidden = false;
  container.dataset.indicated = '';
  const last = bar.getBoundingClientRect();
  if (!first?.width || !first.height || !last.width || !last.height) return Promise.resolve();
  const x = first.left - last.left, y = first.top - last.top;
  const sx = first.width / last.width, sy = first.height / last.height;
  if (x === 0 && y === 0 && sx === 1 && sy === 1) return Promise.resolve();
  const frames = [{ opacity: .55, transform: `translate(${x}px,${y}px) scale(${sx},${sy})` }, { opacity: 1, transform: 'none' }];
  // FLIP already captured the composed rectangle, including any animation still in flight.
  running.delete(bar);
  return animate(bar, frames, { duration: segment ? 220 : 180, easing: move });
}

export function splitChars(el) {
  if (!el) return [];
  if (el.classList.contains('split')) return [...el.querySelectorAll('.split-char')];
  const name = el.textContent;
  const parts = typeof Intl.Segmenter === 'function'
    ? [...new Intl.Segmenter().segment(name)].map(({ segment }) => segment) : Array.from(name);
  const wrapper = el.ownerDocument.createElement('span');
  wrapper.className = 'split-word';
  wrapper.setAttribute('aria-hidden', 'true');
  const chars = parts.map(part => {
    const span = el.ownerDocument.createElement('span');
    span.className = 'split-char';
    span.textContent = part;
    wrapper.append(span);
    return span;
  });
  el.setAttribute('aria-label', name);
  el.classList.add('split');
  el.replaceChildren(wrapper);
  return chars;
}

export function ripple(button, event) {
  if (reduced()) return;
  if (!button?.isConnected || button.disabled) return;
  const rect = button.getBoundingClientRect();
  const x = event?.detail ? event.clientX - rect.left : rect.width / 2;
  const y = event?.detail ? event.clientY - rect.top : rect.height / 2;
  const size = 2 * Math.hypot(Math.max(x, rect.width - x), Math.max(y, rect.height - y));
  const ring = button.ownerDocument.createElement('span');
  ring.className = 'ripple';
  ring.setAttribute('aria-hidden', 'true');
  Object.assign(ring.style, { width: `${size}px`, height: `${size}px`, left: `${x - size / 2}px`, top: `${y - size / 2}px` });
  button.append(ring);
  animate(ring, [{ opacity: .35, transform: 'scale(.08)' }, { opacity: 0, transform: 'scale(1)' }],
    { duration: 600, easing: easeOut }).then(() => ring.remove());
}
