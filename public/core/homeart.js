import { t } from './i18n.js';
import { hash32, spineTitle, toRoman } from './bookshelf.js';

const FALLBACK_TITLES = [
  'Abstract', 'Introduction', 'Methods', 'Results', 'Discussion', 'Conclusion',
  'References', 'Supplementary', 'Figure 1', 'Table 2', 'Acknowledgements', 'Appendix',
];
const ITEMS_PER_COLUMN = 3;
const WORDMARK = 'MARGINALIA';
const INSCRIPTION = 'LIBRARY · IN THE MARGINS · READ · ANNOTATE · REMEMBER · MMXXVI ·';
const STYLESHEET = '/styles/homeart.css';
const SVG_NS = 'http://www.w3.org/2000/svg';

export function cleanTitle(title) {
  if (typeof title !== 'string') return '';
  return Array.from(spineTitle(title)).slice(0, 80).join('').trimEnd();
}

function titlePool(titles) {
  const cleaned = Array.isArray(titles) ? [...new Set(titles.map(cleanTitle).filter(Boolean))] : [];
  return cleaned.length ? cleaned : FALLBACK_TITLES;
}

function seededRandom(seed) {
  let state = hash32(seed);
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function titleStyle(text) {
  const random = seededRandom(text);
  const size = 15 + Math.floor(random() * 12);
  const ink = Math.round(random() * 100);
  const color = `color-mix(in srgb, var(--title, #2E654B) ${ink}%, var(--home-art-lavender, #5B4F8F))`;
  const opacity = (16 + Math.floor(random() * 15)) / 100;
  return { text, size, color, opacity };
}

function itemsAt(pool, start) {
  return Array.from({ length: Math.min(ITEMS_PER_COLUMN, pool.length) },
    (_, i) => titleStyle(pool[(start + i) % pool.length]));
}

function bandWidth(width) {
  // Keep these breakpoints and dimensions in sync with homeart.css.
  if (width < 640) return 0;
  return width < 900 ? 56 : 150;
}

function columnCount(width) {
  if (width < 640) return 4;
  return Math.min(14, Math.max(8, Math.round((width - bandWidth(width)) / 135)));
}

function planColumns(pool, width, seed) {
  const left = bandWidth(width);
  const available = width - left;
  const count = columnCount(width);
  const pitch = available / count;
  const random = seededRandom(seed);

  return Array.from({ length: count }, (_, i) => {
    const x = left + (i + .5 + (random() - .5) * .2) * pitch;
    const duration = 45 + random() * 65;
    const delay = -random() * duration;
    return {
      x, dir: i % 2 ? 'up' : 'down', duration, delay,
      items: itemsAt(pool, i * ITEMS_PER_COLUMN),
    };
  });
}

export function driftColumns(titles, width, { seed = 'library' } = {}) {
  if (!Number.isFinite(width) || width <= 0) return [];
  return planColumns(titlePool(titles), width, seed);
}

// The central shapes and small marginal strokes can be combined without touching.
const GLYPH_CORES = [
  'M7 4a3 3 0 1 1 0 6a3 3 0 1 1 0-6Z',
  'M4 8a3 3 0 0 1 6 0M7 8v3',
  'M7 3.5 10.5 7 7 10.5 3.5 7Z',
  'M7 4 10.5 10h-7Z',
  'M4 4l6 6m0-6-6 6',
  'M4 4h6M7 4v6',
  'M4 6q3-4 6 0M4 9q3 4 6 0',
];
const GLYPH_MARKS = [
  'M2 6v2', 'M12 6v2', 'M6 1.5h2', 'M6 12.5h2',
  'M2 4v1m10 4v1', 'M2 10v-1m10-4V4',
];

export function glyphPaths(seed = 'marginalia') {
  const paths = GLYPH_CORES.flatMap(core => GLYPH_MARKS.map(mark => `${core} ${mark}`));
  const random = seededRandom(seed);
  for (let i = paths.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [paths[i], paths[j]] = [paths[j], paths[i]];
  }
  return paths.slice(0, 14);
}

function ensureStylesheet(doc) {
  const href = new URL(STYLESHEET, doc.baseURI).href;
  if ([...doc.querySelectorAll('link[rel="stylesheet"]')].some(link => link.href === href)) return;
  const link = doc.createElement('link');
  link.rel = 'stylesheet';
  link.href = STYLESHEET;
  doc.head.append(link);
}

function makeLayer(doc, className) {
  const layer = doc.createElement('div');
  layer.className = className;
  layer.setAttribute('aria-hidden', 'true');
  // Keep dynamically inserted layers out of the layout while the link loads.
  layer.style.display = 'var(--home-art-display, none)';
  return layer;
}

function makeBand(doc) {
  const band = makeLayer(doc, 'home-margin-band');
  const brand = doc.createElement('div');
  brand.className = 'home-art-brand';
  [...WORDMARK].forEach((letter, i) => {
    const char = doc.createElement('span');
    char.textContent = letter;
    char.style.setProperty('--home-art-letter-delay', `${i * 40}ms`);
    brand.append(char);
  });

  const subtitle = doc.createElement('div');
  subtitle.className = 'home-art-subtitle';
  subtitle.textContent = t('页 边');

  const glyphs = doc.createElement('div');
  glyphs.className = 'home-art-glyphs';
  for (const [i, data] of glyphPaths().entries()) {
    const svg = doc.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 14 14');
    svg.setAttribute('focusable', 'false');
    const path = doc.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', data);
    path.setAttribute('pathLength', '1');
    path.style.setProperty('--home-art-glyph-delay', `${i * 20}ms`);
    svg.append(path);
    glyphs.append(svg);
  }

  const inscription = doc.createElement('div');
  inscription.className = 'home-art-inscription';
  const track = doc.createElement('div');
  track.className = 'home-art-inscription-track';
  for (let i = 0; i < 2; i++) {
    const copy = doc.createElement('span');
    copy.textContent = INSCRIPTION;
    track.append(copy);
  }
  inscription.append(track);

  const ruler = doc.createElement('div');
  ruler.className = 'home-art-ruler';
  for (let i = 1; i <= 12; i++) {
    const tick = doc.createElement('span');
    tick.textContent = toRoman(i);
    ruler.append(tick);
  }

  band.append(brand, subtitle, glyphs, inscription, ruler);
  return band;
}

function paintItems(nodes, items) {
  items.forEach(({ text, size, color, opacity }, i) => {
    const node = nodes[i];
    node.textContent = text;
    node.style.fontSize = `${size}px`;
    node.style.color = color;
    node.style.setProperty('--home-art-item-opacity', opacity);
  });
}

export function mountHomeArt(homeRoot, { titles } = {}) {
  const doc = homeRoot.ownerDocument;
  const win = doc.defaultView;
  ensureStylesheet(doc);
  const band = makeBand(doc);
  const drift = makeLayer(doc, 'home-drift');

  let pool = titlePool(titles);
  let active = !homeRoot.hidden;
  let destroyed = false;
  let renderedCount = 0;
  let maskFrame;
  const contentAreas = ['.home-intro', '#desk', '#bookshelf', '#home-recs']
    .map(selector => homeRoot.querySelector(selector));
  const contentSizes = new win.ResizeObserver(queueMask);

  // Use viewport coordinates for both the ink and the content, including when
  // the reader scrolls inside its own scroll container.
  function paintMask() {
    maskFrame = undefined;
    if (!active || doc.hidden) return;
    const viewport = drift.getBoundingClientRect();
    contentAreas.forEach((area, index) => {
      const rect = area?.getBoundingClientRect();
      drift.style.setProperty('--home-art-mask-size-' + index,
        rect ? `${rect.width}px ${rect.height}px` : '0px 0px');
      drift.style.setProperty('--home-art-mask-pos-' + index,
        rect ? `${rect.left - viewport.left}px ${rect.top - viewport.top}px` : '0px 0px');
    });
  }

  function queueMask() {
    if (active && !doc.hidden && maskFrame === undefined) maskFrame = win.requestAnimationFrame(paintMask);
  }

  const trackSizes = new win.ResizeObserver(entries => {
    for (const { target, contentRect } of entries) {
      target.style.setProperty('--home-art-track-height', `${contentRect.height}px`);
    }
  });

  function renderColumns() {
    if (!active || doc.hidden) return;
    // Use the same width as the CSS viewport breakpoints.
    const width = win.innerWidth;
    const left = bandWidth(width);
    const available = width - left;
    const count = columnCount(width);
    if (count === renderedCount) return;
    renderedCount = count;

    const renderedPool = pool;
    const columns = planColumns(renderedPool, width, 'library');
    const stride = count * ITEMS_PER_COLUMN;
    trackSizes.disconnect();
    const fragment = doc.createDocumentFragment();
    columns.forEach(({ x, dir, duration, delay, items }, index) => {
      const column = doc.createElement('div');
      column.className = 'home-drift-column';
      column.style.left = `${(x - left) / available * 100}%`;
      column.style.setProperty('--home-art-direction', dir === 'up' ? 'reverse' : 'normal');
      column.style.setProperty('--home-art-duration', `${duration}s`);
      column.style.setProperty('--home-art-delay', `${delay}s`);
      column.style.setProperty('--home-art-rest', `${10 - delay / duration * 50}%`);

      const nodes = items.map(() => {
        const item = doc.createElement('span');
        item.className = 'home-drift-item';
        column.append(item);
        return item;
      });
      paintItems(nodes, items);

      // A full track travels one viewport plus its own length. Measure its length
      // after layout so long titles keep the same speed as short ones.
      trackSizes.observe(column);
      if (renderedPool.length > stride) {
        let start = index * ITEMS_PER_COLUMN;
        column.style.setProperty('--home-art-iterations', '1');
        column.addEventListener('animationend', ({ animationName }) => {
          start = (start + stride) % renderedPool.length;
          paintItems(nodes, itemsAt(renderedPool, start));
          column.style.setProperty('--home-art-delay', '0s');
          // Changing the name restarts the same movement at the fully masked edge.
          column.style.setProperty('--home-art-drift-name',
            animationName === 'home-art-drift' ? 'home-art-drift-next' : 'home-art-drift');
        });
      }
      fragment.append(column);
    });
    drift.replaceChildren(fragment);
  }

  function syncVisibility() {
    homeRoot.toggleAttribute('data-home-art-active', active);
    homeRoot.toggleAttribute('data-home-art-paused', !active || doc.hidden);
    renderColumns();
    queueMask();
  }

  homeRoot.setAttribute('data-home-art', '');
  homeRoot.prepend(band, drift);
  doc.addEventListener('visibilitychange', syncVisibility);
  win.addEventListener('resize', renderColumns);
  win.addEventListener('resize', queueMask);
  win.addEventListener('scroll', queueMask, { capture: true, passive: true });
  contentSizes.observe(homeRoot);
  for (const area of contentAreas) if (area) contentSizes.observe(area);
  syncVisibility();

  return {
    update(nextTitles) {
      if (destroyed) return;
      const nextPool = titlePool(nextTitles);
      if (nextPool.length === pool.length && nextPool.every((title, i) => title === pool[i])) return;
      pool = nextPool;
      renderedCount = 0;
      renderColumns();
    },
    setActive(nextActive) {
      if (destroyed) return;
      active = Boolean(nextActive);
      syncVisibility();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      doc.removeEventListener('visibilitychange', syncVisibility);
      win.removeEventListener('resize', renderColumns);
      win.removeEventListener('resize', queueMask);
      win.removeEventListener('scroll', queueMask, true);
      if (maskFrame !== undefined) win.cancelAnimationFrame(maskFrame);
      contentSizes.disconnect();
      trackSizes.disconnect();
      homeRoot.removeAttribute('data-home-art');
      homeRoot.removeAttribute('data-home-art-active');
      homeRoot.removeAttribute('data-home-art-paused');
      band.remove();
      drift.remove();
    },
  };
}
