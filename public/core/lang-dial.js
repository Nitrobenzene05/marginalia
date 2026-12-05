const REVEAL = 'cubic-bezier(0.22, 1, 0.36, 1)';
const EXIT = 'cubic-bezier(0.3, 0, 0.8, 0.15)';
const DRAG_SLOP = 5;
const VELOCITY_WINDOW = 80;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const wrap = (index, size) => ((index % size) + size) % size;

export function dialSlots(n) {
  const count = n === 2 || n === 3 ? n * 2 : n;
  return {
    step: count ? 360 / count : 0,
    slots: Array.from({ length: count }, (_, index) => index % n),
  };
}

export function decideSnap({ progress, velocity }) {
  const direction = Math.sign(progress);
  if (Math.abs(progress) >= 0.5) return direction;
  if (Math.abs(progress) >= 0.22 && Math.sign(velocity) === direction && Math.abs(velocity) >= 0.45) {
    return direction;
  }
  return 0;
}

function reducedMotion(requested) {
  return requested || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function markCurrent(button, current) {
  if (current) button.setAttribute('aria-current', 'true');
  else button.removeAttribute('aria-current');
}

function makeFace(lang, index, step) {
  const button = element('button', 'lang-face');
  button.type = 'button';
  button.lang = lang.code;
  button.style.setProperty('--face-angle', `${index * step}deg`);

  const content = element('span', 'lang-face-content');
  const title = element('span', 'lang-label', lang.label);
  title.dataset.label = lang.label;
  const sub = element('span', 'lang-sub', lang.sub);
  sub.setAttribute('aria-hidden', 'true');
  content.append(title, sub);
  button.append(content);
  return button;
}

function mountDial(langs, code, reduced, veil = false) {
  const { slots, step } = dialSlots(langs.length);
  const start = Math.max(0, langs.findIndex(lang => lang.code === code));
  const root = element('dialog', 'lang-dial');
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', langs[start].name);
  root.lang = langs[start].code;
  if (reduced) root.dataset.reduced = '';
  if (veil) root.dataset.veil = '';

  const overline = element('p', 'lang-overline');
  overline.setAttribute('aria-hidden', 'true');
  const stage = element('div', 'lang-stage');
  stage.tabIndex = -1;
  const bloom = element('div', 'lang-bloom');
  const perspective = element('div', 'lang-perspective');
  const track = element('div', 'lang-track');
  const rail = element('div', 'lang-rail');
  const ticks = element('span', 'lang-ticks');
  const reticle = element('span', 'lang-reticle');
  const hint = element('p', 'lang-hint');
  const live = element('p', 'lang-live');
  live.setAttribute('aria-live', 'polite');
  live.setAttribute('aria-atomic', 'true');
  live.lang = langs[start].code;
  live.textContent = langs[start].label;

  const faces = (reduced ? langs.map((_, index) => index) : slots)
    .map((index, slot) => makeFace(langs[index], slot, step));
  track.append(...faces);
  perspective.append(track);
  stage.append(bloom, perspective);

  // A perpendicular face has no clickable width at rest. Give each wing a
  // click target showing the language that would rotate in from that side.
  const wings = [];
  if (!reduced && langs.length > 1) {
    for (const direction of [-1, 1]) {
      const button = element('button', 'lang-wing');
      button.type = 'button';
      button.dataset.direction = direction;
      stage.append(button);
      wings.push({ button, direction });
    }
  }

  rail.setAttribute('aria-hidden', 'true');
  rail.append(ticks, reticle);
  root.append(overline, stage, rail, hint, live);

  const indexAt = slot => slots[wrap(slot, slots.length)];
  const number = value => String(value).padStart(2, '0');
  let displayed = -1;
  let announced = start;
  let centered = -1;
  let pulse;

  function render(position, slot = Math.round(position)) {
    const index = indexAt(slot);
    if (displayed !== index) {
      const lang = langs[index];
      overline.textContent = `LANGUAGE · ${number(index + 1)} / ${number(langs.length)}`;
      hint.lang = lang.code;
      hint.textContent = lang.hint;
      displayed = index;
    }

    if (!reduced) {
      track.style.setProperty('--dial-angle', `${-position * step}deg`);
      ticks.style.setProperty('--tick-shift', `${(slot - position) * 24}px`);
    }

    for (const [faceIndex, face] of faces.entries()) {
      if (reduced) {
        const half = langs.length / 2;
        const distance = Math.abs(wrap(faceIndex - position + half, langs.length) - half);
        face.style.setProperty('--focus', Math.max(0, 1 - distance));
        continue;
      }
      const angle = wrap((faceIndex - position) * step + 180, 360) - 180;
      face.style.setProperty('--focus', Math.max(0, 1 - Math.abs(angle) / 90));
    }
  }

  function center(slot) {
    const selected = reduced ? indexAt(slot) : wrap(slot, slots.length);
    if (selected !== centered) {
      for (const [index, face] of faces.entries()) {
        const current = index === selected;
        markCurrent(face, current);
        face.tabIndex = reduced || current ? 0 : -1;
        if (!reduced) face.setAttribute('aria-hidden', String(!current));
      }
      for (const { button, direction } of wings) {
        const lang = langs[indexAt(slot + direction)];
        button.lang = lang.code;
        button.textContent = lang.label;
      }
      centered = selected;
    }
    const index = indexAt(slot);
    if (announced !== index) {
      live.lang = langs[index].code;
      live.textContent = langs[index].label;
      announced = index;
    }
  }

  function feedback() {
    if (reduced) return;
    pulse?.cancel();
    pulse = bloom.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.14)', offset: 0.45 }, {
      transform: 'scale(1)',
    }], { duration: 240, easing: REVEAL });
    return pulse.finished.catch(() => {});
  }

  let exit;
  function dismiss(confirmed) {
    exit ??= (async () => {
      root.dataset.closing = '';
      const duration = reduced ? 150 : confirmed ? 240 : 200;
      const options = { duration, easing: EXIT, fill: 'forwards' };
      if (confirmed && !reduced) {
        perspective.animate([
          { transform: 'scale(1)', filter: 'blur(0px)' },
          { transform: 'scale(1.04)', filter: 'blur(4px)' },
        ], options);
      }
      // Use the current opacity if Escape interrupts the opening animation.
      const opacity = getComputedStyle(root).opacity;
      await root.animate([{ opacity }, { opacity: 0 }], options).finished.catch(() => {});
      root.close();
      root.remove();
    })();
    return exit;
  }

  function buttons() {
    if (root.dataset.veil !== undefined) return [];
    const visibleFaces = reduced ? faces : [faces[centered]];
    if (root.dataset.moving !== undefined) return reduced ? visibleFaces : [];
    return wings.length ? [wings[0].button, ...visibleFaces, wings[1].button] : visibleFaces;
  }

  render(start);
  center(start);
  (document.body ?? document.documentElement).append(root);
  // Native modal dialogs enter the top layer and make the underlying app inert.
  root.showModal();
  stage.focus({ preventScroll: true });
  if (!veil) {
    root.animate([{ opacity: 0 }, { opacity: 1 }], { duration: reduced ? 150 : 320, easing: REVEAL });
    if (!reduced) {
      perspective.animate([
        { transform: 'scale(.94)', opacity: 0, filter: 'blur(6px)' },
        { transform: 'scale(1)', opacity: 1, filter: 'blur(0px)' },
      ], { duration: 320, delay: 40, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', fill: 'backwards' });
    }
  }

  return { root, stage, reticle, faces, wings, buttons, start, indexAt, render, center, feedback, dismiss };
}

// Solve the x component of the reveal curve before evaluating its y component.
function easeSnap(progress) {
  if (progress <= 0 || progress >= 1) return progress;
  let lower = 0;
  let upper = 1;
  for (let pass = 0; pass < 12; pass++) {
    const t = (lower + upper) / 2;
    const x = 3 * t * (1 - t) * ((1 - t) * 0.22 + t * 0.36) + t ** 3;
    if (x < progress) lower = t;
    else upper = t;
  }
  return 1 - (1 - (lower + upper) / 2) ** 3;
}

function addSample(samples, event) {
  samples.push({ x: event.clientX, time: event.timeStamp });
  while (samples.length > 2 && samples[1].time <= event.timeStamp - VELOCITY_WINDOW) samples.shift();
}

function releaseVelocity(samples) {
  const first = samples[0];
  const last = samples.at(-1);
  const elapsed = last.time - first.time;
  if (elapsed <= VELOCITY_WINDOW) return elapsed > 0 ? (last.x - first.x) / elapsed : 0;

  const second = samples[1];
  const fraction = (elapsed - VELOCITY_WINDOW) / (second.time - first.time);
  const startX = first.x + (second.x - first.x) * fraction;
  return (last.x - startX) / VELOCITY_WINDOW;
}

function trapTab(event, dial) {
  const buttons = dial.buttons();
  const active = buttons.indexOf(document.activeElement);
  const next = active < 0 ? (event.shiftKey ? buttons.length - 1 : 0)
    : wrap(active + (event.shiftKey ? -1 : 1), buttons.length);
  (buttons[next] ?? dial.stage).focus({ preventScroll: true });
}

export function openLangDial({ langs, current, trigger, reduceMotion = false }) {
  if (langs.length === 0) return Promise.resolve(null);
  const reduced = reducedMotion(reduceMotion);
  const dial = mountDial(langs, current, reduced);
  const { root, stage, reticle, faces, wings } = dial;
  const original = langs[dial.start].code;
  let position = dial.start;
  let target = position;
  let frame = null;
  let tween = null;
  let drag = null;
  let committing = false;
  let closed = false;
  let wheelAt = -Infinity;
  let ignorePointerClick = false;

  return new Promise(resolve => {
    function stopMotion() {
      if (frame !== null) cancelAnimationFrame(frame);
      frame = null;
      tween = null;
      drag = null;
    }

    async function cancel() {
      if (closed) return;
      closed = true;
      stopMotion();
      await dial.dismiss(false);
      trigger?.focus({ preventScroll: true });
      resolve(null);
    }

    async function arrived(commit) {
      dial.center(target);
      delete root.dataset.moving;
      if (!commit) return;
      const code = langs[dial.indexAt(target)].code;
      if (code === original) {
        await cancel();
        return;
      }

      stage.focus({ preventScroll: true });
      root.dataset.veil = '';
      if (!reduced) await dial.feedback();
      if (closed) return;
      closed = true;
      stopMotion();
      resolve(code);
    }

    function paint(now) {
      frame = null;
      if (tween) {
        const progress = clamp((now - tween.start) / tween.duration, 0, 1);
        position = tween.from + (target - tween.from) * easeSnap(progress);
        dial.render(position);
        if (progress === 1) {
          const { commit } = tween;
          tween = null;
          void arrived(commit);
          return;
        }
        requestFrame();
      } else if (drag?.moved) {
        position = drag.base - drag.progress;
        const crossed = Math.abs(drag.progress) >= 0.5;
        dial.render(position, drag.base - (crossed ? Math.sign(drag.progress) : 0));
        flashDetent();
      }
    }

    function flashDetent() {
      if (reduced || drag.flashed || Math.abs(drag.progress) < 0.5) return;
      drag.flashed = true;
      reticle.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120, easing: 'ease-out' });
    }

    function requestFrame() {
      frame ??= requestAnimationFrame(paint);
    }

    function settle(slot, commit) {
      target = slot;
      committing = commit;
      const distance = Math.abs(target - position);
      if (reduced || distance < 0.001) {
        tween = null;
        position = target;
        dial.render(position);
        void arrived(commit);
        return;
      }

      root.dataset.moving = '';
      stage.focus({ preventScroll: true });
      tween = { from: position, start: performance.now(), duration: 220 + 120 * Math.min(distance, 1), commit };
      requestFrame();
    }

    function onKey(event) {
      const { key } = event;
      if (key !== 'Tab' && key !== 'Escape' && key !== 'Enter' && key !== ' ' && !Object.hasOwn(directions, key)) return;
      event.preventDefault();
      event.stopPropagation();
      if (key === 'Escape') void cancel();
      else if (key === 'Tab') trapTab(event, dial);
      else if (!committing && !drag) {
        if (key === 'Enter' || key === ' ') {
          const wing = wings.find(({ button }) => button === document.activeElement);
          const face = reduced ? faces.indexOf(document.activeElement) : -1;
          settle(wing ? target + wing.direction : face >= 0 ? face : target, true);
        } else if (langs.length > 1) {
          settle(target + directions[key], reduced);
        }
      }
    }

    function onPointerDown(event) {
      if (!event.isPrimary || event.button !== 0 || drag || tween || committing || langs.length < 2) return;
      ignorePointerClick = false;
      const capture = event.target.closest('button') ?? root;
      try { capture.setPointerCapture(event.pointerId); } catch { /* pointer already gone */ }
      drag = {
        id: event.pointerId,
        base: target,
        x: event.clientX,
        stepPx: clamp(window.innerWidth * 0.22, 180, 280),
        progress: 0,
        moved: false,
        flashed: false,
        samples: [],
      };
      addSample(drag.samples, event);
    }

    function trackPointer(event) {
      const dx = event.clientX - drag.x;
      addSample(drag.samples, event);
      if (!drag.moved && Math.abs(dx) < DRAG_SLOP) return;
      if (!drag.moved) {
        drag.moved = true;
        root.dataset.dragging = '';
        root.dataset.moving = '';
        stage.focus({ preventScroll: true });
      }
      drag.progress = clamp(dx / drag.stepPx, -1, 1);
    }

    function endPointer(event) {
      if (drag?.id !== event.pointerId) return;
      const cancelled = event.type !== 'pointerup';
      if (!cancelled) {
        trackPointer(event);
        flashDetent();
      }
      const released = drag;
      drag = null;
      delete root.dataset.dragging;
      if (!released.moved) return;
      ignorePointerClick = true;

      const direction = cancelled ? 0 : decideSnap({
        progress: released.progress,
        velocity: releaseVelocity(released.samples),
      });
      settle(released.base - direction, direction !== 0);
    }

    const directions = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 };
    root.addEventListener('keydown', onKey);
    root.addEventListener('cancel', event => {
      event.preventDefault();
      void cancel();
    });
    root.addEventListener('pointerdown', onPointerDown);
    root.addEventListener('pointermove', event => {
      if (drag?.id !== event.pointerId) return;
      trackPointer(event);
      if (drag.moved) requestFrame();
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      root.addEventListener(type, endPointer);
    }

    root.addEventListener('wheel', event => {
      event.preventDefault();
      if (event.ctrlKey || committing || drag || langs.length < 2) return;
      const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
      if (!delta) return;
      const ready = event.timeStamp - wheelAt >= 280;
      wheelAt = event.timeStamp;
      if (ready) settle(target + Math.sign(delta), false);
    }, { passive: false });

    // Suppress the click from pointer capture even if a drag snapped back instantly.
    root.addEventListener('click', event => {
      if (ignorePointerClick && event.detail > 0) {
        event.stopPropagation();
        return;
      }
      if (event.target === root && root.dataset.moving === undefined && !committing) void cancel();
    }, { capture: true });
    for (const { button, direction } of wings) {
      button.addEventListener('click', () => {
        if (root.dataset.moving === undefined && !committing) settle(target + direction, true);
      });
    }
    for (const [index, face] of faces.entries()) {
      face.addEventListener('click', () => {
        if (root.dataset.moving === undefined && !committing) settle(reduced ? index : target, true);
      });
    }
  });
}

export function showLangVeil({ langs, code, reduceMotion = false }) {
  if (langs.length === 0) return { dismiss: async () => {} };
  const dial = mountDial(langs, code, reducedMotion(reduceMotion), true);
  const preventCancel = event => event.preventDefault();
  dial.root.addEventListener('cancel', preventCancel);
  dial.root.addEventListener('keydown', event => {
    if (event.key === 'Tab') {
      event.preventDefault();
      trapTab(event, dial);
    }
    event.stopPropagation();
  });
  return { dismiss: () => dial.dismiss(true) };
}
