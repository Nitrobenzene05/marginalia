// pdf.js adapter: load a PDF and turn its text into the normalized items parse.js expects.
import { findFigures, horizontalRules, pageCaptions } from './figures.js';
import { excludeAffiliations, paperLines, readingGroups } from './parse.js';

let browserPdfjs;
function loadBrowserPdfjs() {
  browserPdfjs ??= import('/vendor/pdfjs/pdf.min.mjs').then(pdfjs => {
    pdfjs.GlobalWorkerOptions.workerSrc = '/vendor/pdfjs/pdf.worker.min.mjs';
    return pdfjs;
  });
  return browserPdfjs;
}

export async function openPdf(bytes) {
  const pdfjsLib = await loadBrowserPdfjs();
  // pdf.js transfers the buffer to its worker; hand it a copy so the caller keeps the original.
  return pdfjsLib.getDocument({ data: bytes.slice(0) }).promise;
}

/** Extract normalized text items and figures for every page. onProgress(done, total). */
export async function extractPages(doc, onProgress = () => {}) {
  const pages = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const vp = page.getViewport({ scale: 1 });
    const [content, operators] = await Promise.all([
      page.getTextContent(),
      Promise.resolve().then(() => page.getOperatorList({ annotationMode: 0 })).catch(() => null),
    ]);
    const styles = content.styles || {};
    let items = [];
    const [va, vb, vc, vd] = vp.transform;
    for (const it of content.items) {
      if (!it.str) continue;
      const [a, b, c, d, e, f] = it.transform;
      // A stamp that is vertical in the displayed viewport is outside the reading flow.
      const ax = va * a + vc * b;
      const ay = vb * a + vd * b;
      const cx = va * c + vc * d;
      const cy = vb * c + vd * d;
      if (Math.abs(ay) > Math.abs(ax) * 0.2) continue;
      // Oblique fonts shear the vertical axis while keeping the text baseline horizontal.
      const size = Math.abs(cy) || Math.hypot(cx, cy) || Math.hypot(ax, ay) || it.height || 10;
      const [x, baseline] = vp.convertToViewportPoint(e, f);
      if (!it.str.trim()) {
        const previous = items.at(-1);
        // PDF.js can emit a measured word space as its own item.
        if (previous && Math.abs(previous.y + previous.h * 0.8 - baseline) <= size * 0.25 &&
            Math.abs(x - previous.x - previous.w) <= size * 0.25 && !/\s$/.test(previous.str)) {
          previous.str += ' ';
        }
        continue;
      }
      const family = (styles[it.fontName] && styles[it.fontName].fontFamily) || '';
      const loadedFont = page.commonObjs?.has(it.fontName) ? page.commonObjs.get(it.fontName) : null;
      const font = loadedFont?.name || (it.fontName + ' ' + family);
      items.push({
        str: it.str,
        x,
        y: baseline - size * 0.8,
        w: it.width * Math.hypot(va, vb),
        h: size,
        font,
        fontName: loadedFont?.name || it.fontName,
        bold: Boolean(loadedFont?.bold || loadedFont?.black ||
          /bold|black|heavy|semibold|smbd|[._-]b[fi]?\b|CMBX|CMB\d/i.test(font)),
      });
    }
    items = excludeAffiliations(items, vp.height, n - 1, operators ? horizontalRules(operators, vp) : [], vp.width);
    let figures = [];
    if (operators) {
      try {
        figures = await findFigures(page, items, n - 1);
      } catch {
        // Text extraction still succeeds for pages whose drawing operators are unavailable.
      }
    }
    const layout = { width: vp.width, height: vp.height, items, figures };
    const bodyItems = dropFootnotes(items, vp.height);
    if (bodyItems.length !== items.length) {
      const kept = new Set(bodyItems);
      const captionLines = pageCaptions(readingGroups(paperLines(layout, n - 1))).flatMap(caption => caption.lines);
      layout.items = items.filter(item => kept.has(item) || captionLines.some(line =>
        Math.abs(item.y - line.y) < line.h * 0.5 && item.x >= line.x - 1 && item.x < line.end));
    }
    pages.push(layout);
    page.cleanup();
    onProgress(n, doc.numPages);
  }
  return pages;
}

/** Drop the footnote block: small text in the bottom quarter of the page, below the last body-size line. */
export function dropFootnotes(items, pageHeight) {
  if (items.length < 20) return items;
  const weights = new Map();
  for (const it of items) { const k = Math.round(it.h * 2) / 2; weights.set(k, (weights.get(k) || 0) + it.str.length); }
  const body = [...weights.entries()].sort((a, b) => b[1] - a[1])[0][0];
  const small = it => it.h < body * 0.88;
  const lowestBody = Math.max(...items.filter(it => !small(it) && it.y > pageHeight * 0.5 && it.y < pageHeight * 0.94).map(it => it.y), 0);
  const top = Math.max(pageHeight * 0.72, lowestBody + body);
  return items.filter(it => !(small(it) && it.y > top && it.y < pageHeight * 0.95));
}

/** PDF document metadata title, if any. */
export async function pdfTitle(doc) {
  try {
    const meta = await doc.getMetadata();
    return (meta && meta.info && meta.info.Title) || '';
  } catch { return ''; }
}

/** Render one page into a container: canvas + selectable text layer. */
export async function renderPage(doc, n, container, scale = 1.4) {
  const pdfjsLib = await loadBrowserPdfjs();
  const page = await doc.getPage(n);
  const vp = page.getViewport({ scale });
  const wrap = document.createElement('div');
  wrap.className = 'pdf-page';
  wrap.style.width = `${vp.width}px`;
  wrap.style.height = `${vp.height}px`;
  wrap.style.setProperty('--scale-factor', String(scale));
  const canvas = document.createElement('canvas');
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.floor(vp.width * dpr);
  canvas.height = Math.floor(vp.height * dpr);
  canvas.style.width = `${vp.width}px`;
  canvas.style.height = `${vp.height}px`;
  const textDiv = document.createElement('div');
  textDiv.className = 'textLayer';
  wrap.append(canvas, textDiv);
  container.append(wrap);
  const ctx = canvas.getContext('2d');
  await page.render({ canvasContext: ctx, viewport: vp, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : null }).promise;
  const tl = new pdfjsLib.TextLayer({ textContentSource: page.streamTextContent(), container: textDiv, viewport: vp });
  await tl.render();
  page.cleanup(); // drop the page's operator list and decoded images; the bitmap is already on the canvas
  return wrap;
}
