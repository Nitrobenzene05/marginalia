import { t } from './i18n.js';
const frontTypes = new Set(['title', 'authors', 'metadata', 'abstract', 'keywords']);
const referencesTypes = new Set(['references', 'refs']);
const controllers = new WeakMap();
const modes = new Set(['continuous', 'masonry', 'book']);

/** Group the original blocks in reading order. An optional sectionId marks flat section boundaries. */
export function masonryGroups(blocks) {
  const groups = [];
  let prose = [];
  let heading = [];
  let section;
  let hasSection = false;

  function flushProse() {
    let offset = 0;
    while (offset < prose.length) {
      const count = prose.length - offset === 4 ? 2 : 3;
      groups.push([...heading, ...prose.slice(offset, offset + count)]);
      heading = [];
      offset += count;
    }
    prose = [];
  }
  function flushSection() {
    flushProse();
    if (heading.length) groups.push(heading);
    heading = [];
  }

  for (const block of blocks) {
    const type = block.type;
    const sectionChanged = block.sectionId != null && hasSection && block.sectionId !== section;
    if (sectionChanged) flushSection();
    if (block.sectionId != null) {
      section = block.sectionId;
      hasSection = true;
    }
    if (type === 'heading') {
      flushSection();
      heading.push(block);
    } else if (frontTypes.has(type)) {
      flushSection();
      const last = groups.at(-1);
      if (last && frontTypes.has(last[0].type)) last.push(block);
      else groups.push([block]);
    } else if (type === 'figure' || type === 'equation' || type === 'eq' || referencesTypes.has(type)) {
      flushSection();
      groups.push([block]);
    } else if (type === 'caption' && !sectionChanged && prose.length === 0 && !heading.length && groups.at(-1)?.[0].type === 'figure') {
      groups.at(-1).push(block);
    } else {
      prose.push(block);
    }
  }
  flushSection();
  return groups;
}

const cardGutter = 20;
const spreadThreshold = 820;
const readingSelector = 'h1, h2, h3, h4, p, .m-figure, .equation, .refs li';
const interactiveSelector = 'button, a, input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="button"]';

function create(doc, tag, className, text) {
  const element = doc.createElement(tag);
  element.className = className;
  if (text) element.textContent = text;
  return element;
}

function domBlock(element) {
  let type = element.dataset.blockType || 'paragraph';
  if (element.matches('.m-title')) type = 'title';
  else if (element.matches('.m-authors')) type = 'authors';
  else if (element.matches('.m-disc')) type = 'metadata';
  else if (element.matches('.m-abstract')) type = 'abstract';
  else if (element.matches('.m-kw')) type = 'keywords';
  else if (element.matches('.sec, h2, h3, h4')) type = 'heading';
  else if (element.matches('.refs')) type = 'references';
  else if (element.matches('figure')) type = 'figure';
  else if (element.matches('.equation')) type = 'equation';
  else if (element.matches('.caption')) type = 'caption';
  return { type, element };
}

function mountMasonry(flow, win) {
  const doc = flow.ownerDocument;
  const cards = [];
  let observedWidth;
  let frame = null;

  function wrap(parent, elements, sectionHeading) {
    const groups = masonryGroups(elements.map(domBlock));
    for (const group of groups) {
      const first = group[0];
      const card = create(doc, 'div', 'flow-masonry-card');
      if (frontTypes.has(first.type)) card.classList.add('flow-masonry-front');
      if (sectionHeading && first.type === 'paragraph') {
        const label = create(doc, 'div', 'flow-masonry-section', sectionHeading.textContent.trim());
        label.setAttribute('aria-hidden', 'true');
        card.append(label);
      }
      parent.insertBefore(card, first.element);
      for (const block of group) card.append(block.element);
      cards.push({ card, blocks: group });
    }
  }

  const top = [...flow.children];
  let group = [];
  for (const element of top) {
    if (element.matches('section')) {
      wrap(flow, group);
      group = [];
      wrap(element, [...element.children], element.querySelector('.sec'));
    } else group.push(element);
  }
  wrap(flow, group);

  function relayout() {
    const width = flow.clientWidth;
    if (!width) return;
    observedWidth = width;
    const columns = width >= 1440 ? 3 : width >= 980 ? 2 : 1;
    const columnWidth = (width - (columns - 1) * cardGutter) / columns;
    const heights = Array(columns).fill(0);

    // Assign widths before reading heights so each pass incurs one layout.
    for (const { card } of cards) {
      card.style.width = (card.classList.contains('flow-masonry-front') ? width : columnWidth) + 'px';
    }
    for (const { card } of cards) {
      const full = card.classList.contains('flow-masonry-front');
      const column = full ? 0 : heights.indexOf(Math.min(...heights));
      const top = full ? Math.max(...heights) : heights[column];
      card.style.left = column * (columnWidth + cardGutter) + 'px';
      card.style.top = top + 'px';
      const bottom = top + card.offsetHeight + cardGutter;
      if (full) heights.fill(bottom);
      else heights[column] = bottom;
    }
    flow.style.setProperty('--masonry-height', Math.max(0, Math.max(...heights) - cardGutter) + 'px');
  }

  function schedule(entries) {
    if (entries?.every(entry => entry.target === flow && entry.contentRect.width === observedWidth)) return;
    if (frame !== null) return;
    frame = win.requestAnimationFrame(() => {
      frame = null;
      relayout();
    });
  }
  const observer = win.ResizeObserver ? new win.ResizeObserver(schedule) : null;
  observer?.observe(flow);
  for (const { card } of cards) observer?.observe(card);
  win.addEventListener('resize', scheduleResize);

  function scheduleResize() { schedule(); }
  return {
    relayout,
    destroy() {
      if (frame !== null) win.cancelAnimationFrame(frame);
      observer?.disconnect();
      win.removeEventListener('resize', scheduleResize);
      for (const { card, blocks } of cards) {
        if (!flow.contains(card)) continue;
        card.replaceWith(...blocks.map(block => block.element).filter(element => element.parentNode === card));
      }
      flow.style.removeProperty('--masonry-height');
    },
  };
}

function sliceNodes(track) {
  return [...track.querySelectorAll(readingSelector)].filter(element =>
    !element.closest('.book-page-slice, .para-tools') && (!element.closest('figure') || element.matches('figure')));
}

function mountBook(flow, win, onPageChange) {
  const doc = flow.ownerDocument;
  const book = create(doc, 'div', 'flow-book');
  const spine = create(doc, 'div', 'book-spine');
  const header = create(doc, 'div', 'book-header');
  const title = create(doc, 'span', 'book-title');
  const chapter = create(doc, 'span', 'book-chapter');
  header.append(title, chapter);
  const viewport = create(doc, 'div', 'book-viewport');
  const track = create(doc, 'div', 'book-track');
  const footer = create(doc, 'div', 'book-footer');
  const count = create(doc, 'span', 'book-count');
  const progress = create(doc, 'div', 'book-progress');
  const hint = create(doc, 'span', 'book-hint', t('点击页边或按 ← / → 翻页'));
  count.setAttribute('role', 'status');
  progress.setAttribute('aria-hidden', 'true');
  footer.append(hint, count, progress);
  const previous = pageButton('prev', t('上一页'), '‹');
  const following = pageButton('next', t('下一页'), '›');
  const reader = flow.closest('.reader') || flow.parentElement;
  const tools = reader?.querySelector('#reader-tools');
  const motion = win.matchMedia?.('(prefers-reduced-motion: reduce)');
  const originals = [...flow.childNodes];
  track.append(...originals);
  viewport.append(track);
  book.append(spine, header, viewport, footer, previous, following);
  flow.append(book);

  let width = 0;
  let pageWidth = 0;
  let pitch = 0;
  let gap = 0;
  let spread = false;
  let page = 1;
  let pages = 1;
  let lastInfo;
  let visibleAnchor;
  let blocks = [];
  let headings = [];
  let frame = null;
  let activeTurn;
  let lastTurnAt = -Infinity;
  let contentChanged = true;

  function pageButton(dir, label, glyph) {
    const button = create(doc, 'button', 'book-edge book-edge-' + dir);
    button.type = 'button';
    button.setAttribute('aria-label', label);
    const icon = create(doc, 'span', '', glyph);
    icon.setAttribute('aria-hidden', 'true');
    button.append(icon);
    return button;
  }

  function pageInfo() { return { page, pages, spread }; }

  function publish() {
    const info = pageInfo();
    if (lastInfo && info.page === lastInfo.page && info.pages === lastInfo.pages && info.spread === lastInfo.spread) return;
    lastInfo = info;
    onPageChange?.(info);
  }

  function spreadStart(value) {
    const clamped = Math.min(pages, Math.max(1, Math.trunc(value)));
    return spread ? clamped - (clamped + 1) % 2 : clamped;
  }

  function rectPage(rect, baseLeft) {
    // Client rects include the current track translation and the paragraph's inset.
    return Math.max(1, 1 + Math.floor((rect.left - baseLeft + (page - 1) * pitch + 1) / pitch));
  }

  function pageOf(element, baseLeft) {
    if (!element || !track.contains(element) || !pitch) return null;
    const rect = [...element.getClientRects()].find(fragment => fragment.width && fragment.height);
    return rect ? rectPage(rect, baseLeft) : null;
  }

  function findVisible(target, baseLeft) {
    // Reading blocks are in column order. Walk back from the first candidate with a fragment on this page.
    let lo = 0;
    let hi = blocks.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      const rects = blocks[mid].getClientRects();
      const last = rects[rects.length - 1];
      if (!last || rectPage(last, baseLeft) < target) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  function update() {
    const baseLeft = viewport.getBoundingClientRect().left;
    const end = Math.min(page + (spread ? 1 : 0), pages);
    const first = blocks[findVisible(page, baseLeft)];
    visibleAnchor = first ? { element: first, page: pageOf(first, baseLeft), offset: page } : null;
    let heading;
    for (const candidate of headings) {
      const headingPage = pageOf(candidate, baseLeft);
      if (headingPage > end) break;
      if (headingPage) heading = candidate;
    }
    chapter.textContent = heading?.textContent.trim() || '';
    const fullTitle = flow.dataset.bookTitle || track.querySelector('.m-title')?.textContent.trim() || '';
    title.textContent = fullTitle;
    title.title = fullTitle;
    const pad = value => String(value).padStart(2, '0');
    count.textContent = spread && end > page
      ? t('第 {0}–{1} 页 / 共 {2} 页', pad(page), pad(end), pages)
      : t('第 {0} / {1} 页', page, pages);
    hint.textContent = pages <= 1 ? t('这篇论文内容较短，单页即可读完。') : t('点击页边或按 ← / → 翻页');
    previous.disabled = page === 1;
    following.disabled = end === pages;
    book.toggleAttribute('data-empty-right', spread && page === pages);
    const ratio = (page - 1) / Math.max(1, pages - 1);
    book.style.setProperty('--book-left-stack', 2 + ratio * 6 + 'px');
    book.style.setProperty('--book-right-stack', 8 - ratio * 6 + 'px');
    book.style.setProperty('--book-progress', end / pages);
    publish();
  }

  function applyPage(target) {
    page = spreadStart(target);
    track.style.transform = 'translateX(' + (-(page - 1) * pitch) + 'px)';
    update();
  }

  function cancelTurn() {
    activeTurn?.cancel();
    activeTurn = null;
  }

  function relayout(anchor) {
    const nextWidth = flow.clientWidth;
    if (!nextWidth) return;
    cancelTurn();
    const before = visibleAnchor;
    const oldOrigin = page;
    page = 1;
    track.style.transform = '';
    if (tools) book.style.setProperty('--book-tools-height', tools.offsetHeight + 'px');
    width = nextWidth;
    spread = width >= spreadThreshold;
    book.toggleAttribute('data-spread', spread);
    pageWidth = viewport.clientWidth;
    const middleGap = Number.parseFloat(win.getComputedStyle(book).getPropertyValue('--book-gutter')) || 0;
    gap = middleGap * 2;
    if (spread) pageWidth = (pageWidth - gap) / 2;
    pitch = pageWidth + gap;
    book.style.setProperty('--book-column', pageWidth + 'px');
    book.style.setProperty('--book-gap', gap + 'px');
    pages = Math.max(1, Math.ceil((track.scrollWidth + gap - 1) / pitch));
    if (contentChanged) {
      blocks = sliceNodes(track).filter(element => element.getClientRects().length);
      headings = [...track.querySelectorAll('.sec, section > :is(h2, h3, h4)')];
      contentChanged = false;
    }
    // The first rect of a split paragraph can precede the visible fragment.
    const baseLeft = viewport.getBoundingClientRect().left;
    const target = anchor ? pageOf(anchor, baseLeft) : before && pageOf(before.element, baseLeft);
    let offset = 0;
    if (!anchor && target && before.page) {
      const last = [...before.element.getClientRects()].at(-1);
      offset = Math.min(rectPage(last, baseLeft) - target, Math.max(0, before.offset - before.page));
    }
    applyPage(target ? target + offset : oldOrigin);
  }

  function reveal(anchor) {
    if (!anchor || !track.contains(anchor)) return;
    const target = pageOf(anchor, viewport.getBoundingClientRect().left);
    if (target) {
      cancelTurn();
      applyPage(target);
    }
  }

  function snapshot(container, target) {
    const base = viewport.getBoundingClientRect();
    const columnLeft = base.left + (target - page) * pitch;
    const start = findVisible(target, base.left);
    for (let i = start, copied = 0; i < blocks.length && copied < 8; i++) {
      const block = blocks[i];
      const rects = [...block.getClientRects()];
      const first = rects[0];
      if (!first || rectPage(first, base.left) > target) break;
      if (!rects.some(rect => rectPage(rect, base.left) === target)) continue;
      const clone = block.cloneNode(true);
      for (const node of [clone, ...clone.querySelectorAll('[id]')]) node.removeAttribute('id');
      clone.querySelectorAll('.para-tools, .hl-badge, button').forEach(node => node.remove());

      const split = rects.length > 1;
      const wrapper = create(doc, 'div', split ? 'book-fragment book-fragment-split' : 'book-fragment');
      clone.style.textIndent = win.getComputedStyle(block).textIndent;
      if (split) {
        // Recreate the first column's vertical offset, then let the rest fragment at full height.
        const spacer = create(doc, 'div', 'book-fragment-spacer');
        spacer.style.height = Math.max(0, first.top - base.top) + 'px';
        wrapper.style.left = (rectPage(first, base.left) - target) * pitch + 'px';
        wrapper.style.width = pageWidth + 'px';
        wrapper.style.height = base.height + 'px';
        wrapper.append(spacer);
      } else {
        wrapper.style.top = first.top - base.top + 'px';
        wrapper.style.left = first.left - columnLeft + 'px';
        wrapper.style.width = first.width + 'px';
      }
      wrapper.append(clone);
      container.append(wrapper);
      copied++;
    }
  }

  function animateTurn(from, to, forward, duration) {
    const front = create(doc, 'div', 'book-leaf-face book-leaf-front');
    const back = create(doc, 'div', 'book-leaf-face book-leaf-back');
    const frontBody = create(doc, 'div', 'book-page-slice');
    const backBody = create(doc, 'div', 'book-page-slice');
    front.append(frontBody);
    back.append(backBody);
    snapshot(frontBody, from);
    snapshot(backBody, to);
    const leaf = create(doc, 'div', 'book-leaf-turn');
    const shade = create(doc, 'div', 'book-turn-shade');
    leaf.dataset.direction = shade.dataset.direction = forward ? 'next' : 'prev';
    leaf.style.setProperty('--book-turn-angle', forward ? '-180deg' : '180deg');
    leaf.style.setProperty('--book-lift-angle', forward ? '-18deg' : '18deg');
    leaf.style.setProperty('--book-fall-angle', forward ? '-158deg' : '158deg');
    leaf.style.setProperty('--book-turn-time', duration + 'ms');
    shade.style.setProperty('--book-turn-time', duration + 'ms');
    leaf.setAttribute('aria-hidden', 'true');
    shade.setAttribute('aria-hidden', 'true');
    leaf.inert = true;
    leaf.append(front, back);
    book.append(shade, leaf);
    const turn = {
      cancel() {
        win.clearTimeout(timeout);
        shade.remove();
        leaf.remove();
        if (activeTurn === turn) activeTurn = null;
      },
    };
    const timeout = win.setTimeout(turn.cancel, duration + 48);
    leaf.addEventListener('animationend', turn.cancel, { once: true });
    activeTurn = turn;
  }

  function goTo(value, animate = true) {
    if (!pitch || !Number.isFinite(value)) return;
    const destination = spreadStart(value);
    if (destination === page) return;
    const now = win.performance.now();
    const rapid = now - lastTurnAt < 520 || Boolean(activeTurn);
    const forward = destination > page;
    const from = forward && spread ? Math.min(pages, page + 1) : page;
    const to = !forward && spread ? Math.min(pages, destination + 1) : destination;
    cancelTurn();
    if (animate) {
      if (motion?.matches || doc.documentElement.hasAttribute('data-reduce-motion')) {
        viewport.animate?.([{ opacity: .25 }, { opacity: 1 }], { duration: 150, easing: 'linear' });
      } else {
        animateTurn(from, to, forward, rapid ? 180 : 520);
      }
      lastTurnAt = now;
    }
    applyPage(destination);
  }

  function next() { goTo(page + (spread ? 2 : 1)); }
  function prev() { goTo(page - (spread ? 2 : 1)); }

  function onKey(event) {
    if (event.defaultPrevented || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey ||
        flow.hidden || !flow.isConnected || doc.querySelector('dialog[open], #review:not([hidden])')) return;
    const target = event.target;
    if (target?.closest?.(interactiveSelector + ', .margin, .toc, .topbar') &&
        !target.closest('.book-edge, #btn-find-book')) return;
    if (event.key === 'ArrowLeft' || event.key === 'PageUp') {
      event.preventDefault();
      prev();
    } else if (event.key === 'ArrowRight' || event.key === 'PageDown') {
      event.preventDefault();
      next();
    }
  }

  function overText(x, y) {
    const bounds = viewport.getBoundingClientRect();
    if (x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom) return false;
    const caret = doc.caretPositionFromPoint?.(x, y);
    const fallback = caret ? null : doc.caretRangeFromPoint?.(x, y);
    if (!caret && !fallback) return !doc.caretPositionFromPoint && !doc.caretRangeFromPoint;
    const node = caret?.offsetNode ?? fallback.startContainer;
    const offset = caret?.offset ?? fallback.startOffset;
    if (node.nodeType !== win.Node.TEXT_NODE || !viewport.contains(node)) return false;
    const range = doc.createRange();
    for (const index of [offset - 1, offset]) {
      if (index < 0 || index >= node.length) continue;
      const unit = node.data.charCodeAt(index);
      const start = index > 0 && unit >= 0xdc00 && unit <= 0xdfff ? index - 1 : index;
      const end = start + (node.data.codePointAt(start) > 0xffff ? 2 : 1);
      range.setStart(node, start);
      range.setEnd(node, end);
      if ([...range.getClientRects()].some(rect => rect.width && rect.height &&
          x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom)) return true;
    }
    return false;
  }

  function onEdge(event) {
    if (event.defaultPrevented || event.target.closest(interactiveSelector + ', .m-math, img') || win.getSelection()?.toString()) return;
    const { clientX: x, clientY: y } = event;
    const rect = book.getBoundingClientRect();
    const fraction = (x - rect.left) / rect.width;
    if ((fraction > .12 && fraction < .88) || overText(x, y)) return;
    if (fraction <= .12) prev();
    else next();
    // Page-edge clicks do not become point-lookup clicks in the reader.
    event.stopPropagation();
  }

  function onFocus(event) {
    const target = pageOf(event.target, viewport.getBoundingClientRect().left);
    if (target && spreadStart(target) !== page) goTo(target, false);
  }

  function schedule(entries) {
    if (entries?.every(entry => entry.target === flow && entry.contentRect.width === width)) return;
    if (frame !== null) return;
    frame = win.requestAnimationFrame(() => {
      frame = null;
      relayout();
    });
  }
  function onResize() { schedule(); }
  function onChange() { contentChanged = true; schedule(); }
  const resize = win.ResizeObserver ? new win.ResizeObserver(schedule) : null;
  resize?.observe(flow);
  resize?.observe(viewport);
  if (tools) resize?.observe(tools);
  const mutation = win.MutationObserver ? new win.MutationObserver(onChange) : null;
  mutation?.observe(track, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'hidden', 'open'] });
  track.addEventListener('load', onChange, true);
  track.addEventListener('focusin', onFocus);
  book.addEventListener('click', onEdge);
  previous.addEventListener('click', prev);
  following.addEventListener('click', next);
  doc.addEventListener('keydown', onKey);
  win.addEventListener('resize', onResize);
  motion?.addEventListener('change', cancelTurn);
  const motionSettings = win.MutationObserver ? new win.MutationObserver(cancelTurn) : null;
  motionSettings?.observe(doc.documentElement, { attributes: true, attributeFilter: ['data-reduce-motion'] });

  return {
    relayout, next, prev, goTo, pageInfo, reveal,
    anchor: () => visibleAnchor?.element,
    destroy() {
      cancelTurn();
      if (frame !== null) win.cancelAnimationFrame(frame);
      resize?.disconnect();
      mutation?.disconnect();
      motionSettings?.disconnect();
      motion?.removeEventListener('change', cancelTurn);
      doc.removeEventListener('keydown', onKey);
      win.removeEventListener('resize', onResize);
      if (book.parentNode === flow) book.replaceWith(...track.childNodes);
    },
  };
}

/** Set the layout for an article. Page numbers are 1-based; spreads turn two physical pages at a time. */
export function setFlowMode(flowEl, mode, { anchor, onPageChange } = {}) {
  if (!modes.has(mode)) throw new RangeError('Unknown flow mode: ' + mode);
  const existing = controllers.get(flowEl);
  const readingAnchor = anchor || existing?.layout?.anchor?.();
  if (existing?.controller.mode === mode && anchor && !onPageChange && mode === 'book') {
    existing.layout.reveal(anchor);
    return existing.controller;
  }
  existing?.controller.destroy();

  const win = flowEl.ownerDocument.defaultView;
  flowEl.dataset.flowMode = mode;
  const layout = mode === 'book' ? mountBook(flowEl, win, onPageChange)
    : mode === 'masonry' ? mountMasonry(flowEl, win) : null;
  let destroyed = false;

  const controller = {
    mode,
    next() { if (!destroyed) layout?.next?.(); },
    prev() { if (!destroyed) layout?.prev?.(); },
    goTo(page) { if (!destroyed) layout?.goTo?.(page); },
    pageInfo() { return layout?.pageInfo?.() ?? { page: 1, pages: 1, spread: false }; },
    relayout() { if (!destroyed) layout?.relayout(); },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      layout?.destroy();
      controllers.delete(flowEl);
      delete flowEl.dataset.flowMode;
    },
  };
  controllers.set(flowEl, { controller, layout });
  layout?.relayout(readingAnchor);
  if (readingAnchor && flowEl.contains(readingAnchor)) {
    if (mode === 'book') {
      flowEl.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    } else {
      readingAnchor.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }
  if (mode !== 'book') onPageChange?.(controller.pageInfo());
  return controller;
}
