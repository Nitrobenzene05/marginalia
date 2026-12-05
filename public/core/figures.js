import { captionContinues, captionLabel, dehyphenate, isCaptionStart, paperLines, readingGroups } from './parse.js';

// Operator codes from the bundled PDF.js 4.10 OPS enum, shared by its browser and legacy builds.
const OPS = {
  save: 10, restore: 11, transform: 12, constructPath: 91,
  paintFormXObjectBegin: 74, paintFormXObjectEnd: 75, beginGroup: 76, endGroup: 77,
  paintImageMaskXObject: 83, paintImageMaskXObjectGroup: 84, paintImageXObject: 85,
  paintInlineImageXObject: 86, paintInlineImageXObjectGroup: 87,
  paintImageXObjectRepeat: 88, paintImageMaskXObjectRepeat: 89,
};
const MIN_AREA = 0.015;
const PANEL_GAP = 10;
const CROP_MARGIN = 4;
const UNIT_SQUARE = [0, 0, 1, 1];

function multiply([a, b, c, d, e, f], [g, h, i, j, k, l]) {
  return [a * g + c * h, b * g + d * h, a * i + c * j, b * i + d * j,
    a * k + c * l + e, b * k + d * l + f];
}

function bounds([a, b, c, d, e, f], [left, top, right, bottom]) {
  const xs = [a * left + c * top + e, a * right + c * top + e,
    a * left + c * bottom + e, a * right + c * bottom + e];
  const ys = [b * left + d * top + f, b * right + d * top + f,
    b * left + d * bottom + f, b * right + d * bottom + f];
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

function intersection(a, b) {
  return [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];
}

function union(a, b) {
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
}

function area(box) {
  return Math.max(0, box[2] - box[0]) * Math.max(0, box[3] - box[1]);
}

function drawingBounds({ fnArray, argsArray }, viewport) {
  let matrix = viewport.transform;
  let clip = [0, 0, viewport.width, viewport.height];
  const stack = [];
  const boxes = [];
  const rules = [];
  const addImage = (local = matrix) => {
    const box = intersection(bounds(local, UNIT_SQUARE), clip);
    if (area(box) > 0) boxes.push(box);
  };

  for (let i = 0; i < fnArray.length; i++) {
    const args = argsArray[i];
    switch (fnArray[i]) {
      case OPS.save:
        stack.push({ matrix, clip });
        break;
      case OPS.restore:
      case OPS.paintFormXObjectEnd:
      case OPS.endGroup: {
        const saved = stack.pop();
        if (saved) ({ matrix, clip } = saved);
        break;
      }
      case OPS.transform:
        matrix = multiply(matrix, args);
        break;
      case OPS.beginGroup:
        // PDF.js applies the group matrix to establish its clip, and the Form applies it to its contents.
        stack.push({ matrix, clip });
        if (args[0].bbox) {
          const groupMatrix = args[0].matrix ? multiply(matrix, args[0].matrix) : matrix;
          clip = intersection(clip, bounds(groupMatrix, args[0].bbox));
        }
        break;
      case OPS.paintFormXObjectBegin:
        stack.push({ matrix, clip });
        if (args[0]) matrix = multiply(matrix, args[0]);
        if (args[1]) clip = intersection(clip, bounds(matrix, args[1]));
        break;
      case OPS.constructPath: {
        if (!args?.[2]) break;
        const [left, top, right, bottom] = bounds(matrix, args[2]);
        if (right - left >= viewport.width * 0.12 && bottom - top <= 2) {
          rules.push([left, (top + bottom) / 2, right]);
        }
        break;
      }
      case OPS.paintImageXObject:
      case OPS.paintInlineImageXObject:
      case OPS.paintImageMaskXObject:
        addImage();
        break;
      case OPS.paintImageMaskXObjectGroup:
      case OPS.paintInlineImageXObjectGroup: {
        const maps = args[fnArray[i] === OPS.paintImageMaskXObjectGroup ? 0 : 1];
        for (const { transform } of maps) addImage(multiply(matrix, transform));
        break;
      }
      case OPS.paintImageXObjectRepeat:
      case OPS.paintImageMaskXObjectRepeat: {
        const [sx, sy, positions, skewX, skewY] = fnArray[i] === OPS.paintImageXObjectRepeat
          ? args.slice(1) : [args[1], args[4], args[5], args[2], args[3]];
        for (let j = 0; j < positions.length; j += 2) {
          addImage(multiply(matrix, [sx, skewX ?? 0, skewY ?? 0, sy, positions[j], positions[j + 1]]));
        }
        break;
      }
    }
  }
  return { boxes, rules };
}

export function horizontalRules(operators, viewport) {
  return drawingBounds(operators, viewport).rules;
}

function spanOverlap(a, b, axis) {
  return Math.min(a[axis + 2], b[axis + 2]) - Math.max(a[axis], b[axis]);
}

function mergePanels(boxes) {
  const merged = [];
  for (const original of boxes) {
    let box = original;
    for (let i = 0; i < merged.length; i++) {
      const other = merged[i];
      const x = spanOverlap(box, other, 0);
      const y = spanOverlap(box, other, 1);
      if ((x > 0 && y >= -PANEL_GAP) || (y > 0 && x >= -PANEL_GAP)) {
        box = union(box, other);
        merged.splice(i, 1);
        i = -1;
      }
    }
    merged.push(box);
  }
  return merged;
}

const textBounds = line => [line.x, line.y, line.end, line.y + line.h];

export function pageCaptions(groups) {
  const captions = [];
  for (const group of groups) {
    for (let i = 0; i < group.length; i++) {
      const first = group[i];
      const label = captionLabel(first.text);
      if (!label || !isCaptionStart(first, group[i - 1])) continue;
      let bbox = textBounds(first);
      let caption = first.text;
      const lines = [first];
      while (i + 1 < group.length && captionContinues(group[i + 1], group[i], first)) {
        i++;
        bbox = union(bbox, textBounds(group[i]));
        caption = dehyphenate(caption, group[i].text);
        lines.push(group[i]);
      }
      captions.push({ label, bbox, caption, lines });
    }
  }
  return captions;
}

function captionColumn(caption, lines, width) {
  const [left, , right] = caption.bbox;
  const mid = width / 2;
  const leftLines = lines.filter(line => line.column ? line.column === 'left' : line.x < mid && line.end <= mid + 2);
  const rightLines = lines.filter(line => line.column ? line.column === 'right' : line.x >= mid);
  const twoColumns = leftLines.length >= 5 && rightLines.length >= 5;
  const side = caption.lines[0].column;
  const column = !twoColumns || side === 'span' || (!side && left < mid && right > mid + width * 0.08)
    ? lines : (side ? side === 'left' : left < mid) ? leftLines : rightLines;
  const longLines = column.filter(line => line.end - line.x > width * 0.2 && !captionLabel(line.text));
  return [
    Math.min(left, ...longLines.map(line => line.x)),
    Math.max(right, ...longLines.map(line => line.end)),
  ];
}

function labelLike(line, bodySize) {
  const tokens = line.text.split(/\s+/);
  if (tokens.length > 12 || line.marked || captionLabel(line.text)) return false;
  const compact = tokens.filter(token => token.length <= 4 &&
    /^(?:[\d₀-₉⁰¹²³⁴⁵⁶⁷⁸⁹()+−–-]*|[\d()]*[A-Z][a-z]?(?:[A-Z][a-z]?|[\d₀-₉⁰¹²³⁴⁵⁶⁷⁸⁹])*(?:[+−–()′-])?)$/u.test(token));
  return compact.length > tokens.length * 0.6 &&
    (line.h <= bodySize * 1.05 || line.end - line.x < bodySize * 6);
}

function proseBarrier(line, column, bodySize) {
  const width = column[1] - column[0];
  if (captionLabel(line.text) || line.marked) return true;
  if (labelLike(line, bodySize)) return false;
  const words = line.text.match(/\p{L}*\p{Ll}{2,}\p{L}*/gu) ?? [];
  const reachesMargin = Math.abs(line.x - column[0]) <= bodySize * 1.7;
  const shortHeading = line.text.split(/\s+/).length <= 8 &&
    (line.h >= bodySize * 1.15 || /^(?:\d+(?:\.\d+)*[.)]?\s+\p{Lu}|\p{Lu}{4,}(?:[\s-]+\p{Lu}{2,})*$)/u.test(line.text));
  return line.h >= bodySize * 0.82 && (reachesMargin && (line.bold || shortHeading) ||
    (words.length >= 3 && line.end - line.x >= width * 0.28) ||
    (words.length >= 1 && reachesMargin && /[.!?:]$/.test(line.text)));
}

function textInColumn(lines, caption, column, bodySize) {
  const [left, right] = column;
  const width = right - left;
  return lines.filter(line =>
    (line.y + line.h <= caption.bbox[1] || line.y >= caption.bbox[3]) &&
    spanOverlap(textBounds(line), [left, 0, right, 0], 0) >= Math.min(line.end - line.x, width) * 0.5 &&
    proseBarrier(line, column, bodySize));
}

function nearestImage(images, caption, column, barriers, pageHeight) {
  const [left, right] = column;
  const [, top, , bottom] = caption.bbox;
  const center = (left + right) / 2;
  let best = null;
  let minDistance = Infinity;
  for (const image of images) {
    if (image.label) continue;
    const box = image.bbox;
    const overlap = spanOverlap(box, [left, 0, right, 0], 0);
    if (overlap < Math.min(box[2] - box[0], right - left) * 0.5) continue;
    const above = box[3] <= top + 3;
    if (!above && box[1] < bottom - 3) continue;
    const distance = above ? top - box[3] : box[1] - bottom;
    if (distance > pageHeight * 0.16) continue;
    const gapTop = above ? box[3] : bottom;
    const gapBottom = above ? top : box[1];
    if (barriers.some(line => line.y + line.h / 2 > gapTop + 2 &&
        line.y + line.h / 2 < gapBottom - 2 && spanOverlap(textBounds(line), box, 0) > 0)) continue;
    const score = distance + Math.abs((box[0] + box[2]) / 2 - center) * 0.05;
    if (score < minDistance) {
      best = image;
      minDistance = score;
    }
  }
  return best;
}

function vectorBounds(caption, column, barriers, figures, viewport, labels) {
  const [left, right] = column;
  const [, top, , bottom] = caption.bbox;
  const occupied = barriers.map(textBounds).concat(figures.map(image => image.bbox)
    .filter(box => spanOverlap(box, [left, 0, right, 0], 0) > (right - left) * 0.15));
  const start = Math.max(viewport.height * 0.06, ...occupied.filter(box => box[3] <= top).map(box => box[3]));
  const end = Math.min(viewport.height * 0.94, ...occupied.filter(box => box[1] >= bottom).map(box => box[1]));
  // Prefer the customary image-above-caption layout. Above-image labels can also introduce a graphic.
  const candidates = [[left, start + 4, right, top - 4], [left, bottom + 4, right, end - 4]];
  const valid = candidates.filter(box => box[3] - box[1] >= 30 && box[3] - box[1] <= viewport.height * 0.48 &&
    area(box) >= viewport.width * viewport.height * MIN_AREA);
  const labelsIn = box => labels.filter(line => area(intersection(box, textBounds(line))) > 0);
  if (valid.length === 2) {
    const [above, below] = valid.map(labelsIn);
    if (below.length >= 4 && (!above.length ||
        (above.length < 4 && below.length > above.length * 2))) return valid[1];
  }
  return valid[0];
}

function unlabeledStructures(lines, figures, viewport, bodySize) {
  const groups = new Map();
  for (const line of lines) {
    const key = line.column ?? 'page';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(line);
  }
  const found = [];
  for (const [side, group] of groups) {
    const cutsAt = side === 'left' ? Math.max(...group.map(line => line.end)) : viewport.width;
    const startsAt = side === 'right' ? Math.min(...group.map(line => line.x)) : 0;
    const column = [startsAt, cutsAt];
    const barriers = group.filter(line => proseBarrier(line, column, bodySize));
    const labels = group.filter(line => labelLike(line, bodySize) && !figures.some(({ bbox }) =>
      area(intersection(bbox, textBounds(line))) > 0));
    let cluster = [];
    const save = () => {
      if (cluster.length < 8) return;
      const box = cluster.map(textBounds).reduce(union);
      const [left, top, right, bottom] = box;
      const bands = new Set(cluster.map(line => Math.round(line.y / (bodySize * 0.65))));
      if (bands.size < 4 || right - left < bodySize * 5 || bottom - top < bodySize * 3 ||
          bottom - top > viewport.height * 0.48) return;
      if (barriers.some(line => area(intersection(box, textBounds(line))) > 0)) return;
      const nearestAbove = Math.max(0, ...barriers.filter(line => line.y + line.h <= top)
        .map(line => line.y + line.h));
      const nearestBelow = Math.min(viewport.height, ...barriers.filter(line => line.y >= bottom)
        .map(line => line.y));
      const pad = bodySize * 0.8;
      const bbox = [
        Math.max(startsAt, left - pad), Math.max(nearestAbove, top - pad),
        Math.min(cutsAt, right + pad), Math.min(nearestBelow, bottom + pad),
      ];
      if (!figures.some(figure => area(intersection(figure.bbox, bbox)) > 0)) {
        found.push({ bbox, label: null, caption: null });
      }
    };
    for (const line of labels) {
      const previous = cluster.at(-1);
      if (previous && (line.y - previous.y > bodySize * 2.5 ||
          barriers.some(barrier => barrier.y > previous.y && barrier.y <= line.y))) {
        save();
        cluster = [];
      }
      cluster.push(line);
    }
    save();
  }
  return found;
}

function tableBounds(caption, lines) {
  const [left, , , top] = caption.bbox;
  const size = caption.lines[0].h;
  const rows = [];
  for (const line of lines) {
    if (line.y < top - 1 || line.x < left - size ||
        line.end - line.x > size * 11 || line.text.split(/\s+/).length > 4) continue;
    const row = rows.at(-1);
    if (row && line.y - row.y <= size * 0.23) row.cells.push(line);
    else rows.push({ y: line.y, cells: [line] });
  }

  const dense = rows.filter(row => row.cells.length >= 3);
  const aligned = (row, next) => next.y - row.y <= size * 2 &&
    row.cells.filter(cell => next.cells.some(other => Math.abs(cell.x - other.x) <= size * 0.45)).length >= 3;
  const start = dense.findIndex((row, i) => row.y - top <= size * 16 &&
    dense[i + 1] && aligned(row, dense[i + 1]));
  if (start < 0) return null;
  let end = start + 1;
  while (dense[end + 1] && aligned(dense[end], dense[end + 1])) end++;

  const cells = dense.slice(start, end + 1).flatMap(row => row.cells);
  const cellSize = dense[end].cells[0].h;
  let bottom = Math.max(...cells.map(cell => cell.y + cell.h));
  const right = Math.max(caption.bbox[2], ...cells.map(cell => cell.end));
  const edge = Math.min(left, ...cells.map(cell => cell.x));
  for (const line of lines) {
    if (line.y >= bottom - cellSize * 0.3 && line.y <= bottom + cellSize * 1.5 &&
        line.h < cellSize * 0.88 && Math.abs(line.x - left) <= size &&
        line.end <= right + size) bottom = line.y + line.h;
  }
  return [edge, top, right, bottom];
}

/** Find figure rectangles in visual page coordinates. Page indexes are zero-based. */
export async function findFigures(page, items, pageIndex) {
  const viewport = page.getViewport({ scale: 1 });
  const { width, height } = viewport;
  const operators = await page.getOperatorList({ annotationMode: 0 });
  const minimum = width * height * MIN_AREA;
  const figures = mergePanels(drawingBounds(operators, viewport).boxes)
    .filter(box => area(box) >= minimum && (box[3] > height * 0.09 || box[2] - box[0] > width * 0.45))
    .filter(box => !items.length || area(box) < width * height * 0.9)
    .map(bbox => ({ bbox, label: null, caption: null }));
  const layout = paperLines({ width, height, items, figures: figures.map(({ bbox }) => ({
    bbox: [bbox[0], bbox[1], bbox[2] - bbox[0], bbox[3] - bbox[1]],
  })) }, pageIndex);
  const sizes = layout.filter(line => line.text.length >= 30).map(line => line.h).sort((a, b) => a - b);
  const bodySize = sizes[sizes.length >> 1] ?? 10;
  const labels = layout.filter(line => labelLike(line, bodySize));
  for (const caption of pageCaptions(readingGroups(layout))) {
    if (caption.label.startsWith('Table ')) {
      const bbox = tableBounds(caption, layout);
      if (bbox) {
        // A diagram above the grid may belong to the table itself.
        for (let i = figures.length - 1; i >= 0; i--) {
          const { bbox: image, label } = figures[i];
          if (!label && area(intersection(image, bbox)) >= area(image) * 0.95) figures.splice(i, 1);
        }
        figures.push({ bbox, label: caption.label, caption: caption.caption });
      }
      continue;
    }
    const column = captionColumn(caption, layout, width);
    const barriers = textInColumn(layout, caption, column, bodySize);
    const image = nearestImage(figures, caption, column, barriers, height);
    if (image) {
      image.label = caption.label;
      image.caption = caption.caption;
    } else {
      const bbox = vectorBounds(caption, column, barriers, figures, viewport, labels);
      if (bbox) figures.push({ bbox, label: caption.label, caption: caption.caption });
    }
  }

  figures.push(...unlabeledStructures(layout, figures, viewport, bodySize));
  return figures.sort((a, b) => a.bbox[1] - b.bbox[1] || a.bbox[0] - b.bbox[0])
    .map(({ bbox: [x, y, right, bottom], label, caption }, i) => ({
      id: 'p' + pageIndex + '-f' + (i + 1), page: pageIndex, bbox: [x, y, right - x, bottom - y], label, caption,
    }));
}

/** Render a page and crop its figure with a four-point margin, clipped at page edges. */
export async function cropFigure(doc, fig, scale = 2) {
  if (!Number.isFinite(scale) || scale <= 0) throw new RangeError('Figure scale must be positive');
  const page = await doc.getPage(fig.page + 1);
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const [x, y, width, height] = fig.bbox;
  const left = Math.max(0, Math.floor((x - CROP_MARGIN) * scale));
  const top = Math.max(0, Math.floor((y - CROP_MARGIN) * scale));
  const right = Math.min(canvas.width, Math.ceil((x + width + CROP_MARGIN) * scale));
  const bottom = Math.min(canvas.height, Math.ceil((y + height + CROP_MARGIN) * scale));
  if (!(right > left && bottom > top)) throw new RangeError('Figure bounds fall outside the page');
  const crop = document.createElement('canvas');
  crop.width = right - left;
  crop.height = bottom - top;
  const ctx = canvas.getContext('2d');
  await page.render({ canvasContext: ctx, viewport, annotationMode: 0 }).promise;
  crop.getContext('2d').drawImage(canvas, left, top, crop.width, crop.height, 0, 0, crop.width, crop.height);
  canvas.width = canvas.height = 0;
  const encode = (type, quality) => new Promise(resolve => crop.toBlob(resolve, type, quality));
  const webp = await encode('image/webp', 0.85);
  if (webp?.type === 'image/webp' || webp?.type === 'image/png') return webp;
  const png = await encode('image/png');
  if (!png) throw new Error('Unable to encode figure crop');
  return png;
}
