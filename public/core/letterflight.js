// Letter flight: the looked-up word comes apart, each letter rises off the page on its own arc and they
// re-assemble as the word card's headword. While they fly they shed ghost copies that inherit a little of
// their speed, then sink, sway and fade like ash. Everything is drawn on one fixed canvas and driven by
// elapsed time, so a starved frame rate only makes it choppier, never longer.
// Timing and physics follow plans/20261205-v4-flight-gemini.md (trails live longer here, see TRAIL).

export const TIMING = {
  liftMs: 110, staggerPerChar: 34, staggerCap: 260, staggerExp: 0.92,
  flyMin: 360, flyBase: 260, flyPerPx: 0.24, flyMax: 500, flyJitter: 25,
  landCap: 900, settleMs: 90, handoffCap: 950, guardMs: 250, maxChars: 32,
};

const ARC = { alpha: 0.42, fan: 0.14, hMin: 44, hPerPx: 0.18, hMax: 128, jx: 36, jyUp: 44, jyDown: 26 };
const POSE = { liftY: -5, liftScale: 1.06, liftRot: 3, rotMin: 8, rotMax: 22, breath: 0.08, pressY: 1.5, pressScale: 0.03 };
// Ghosts: longer-lived and heavier than the spec's 340–480ms so the slow fall reads (the user asked for it).
const TRAIL = {
  window: [0.06, 0.9], minGapMs: 22, step: { short: 18, medium: 24, long: 32 }, perChar: { short: 12, medium: 8, long: 5 },
  pool: 180, moteRatio: 0.18, motes: ['·', '˙', '′', '¸', '‚'], cinnabarCap: 3,
  glyph: { inherit: 0.24, drag: 2.4, g: 240, gJitter: 40, drift: [8, 18], omega: [3.2, 4.8], rot: 1.1, rotDrag: 1.6, life: [620, 920], lifeLong: [480, 700], alpha: 0.5, alphaLong: 0.82, endScale: 0.7 },
  mote: { inherit: 0.16, drag: 3.0, g: 150, gJitter: 30, drift: [12, 22], omega: [4.0, 5.8], rot: 1.6, rotDrag: 1.4, life: [760, 1100], alpha: 0.55, cinnabarAlpha: 0.38, scale: [0.55, 0.72], endScale: 0.55 },
  fadeIn: 0.1, fadeExp: 1.7,
};

const flyEase = u => 1 - Math.pow(1 - u, 2.85);
const flyEaseD = u => 2.85 * Math.pow(1 - u, 1.85);
const liftEase = u => 1 - Math.pow(1 - u, 3);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;

/** Deterministic pseudo-random numbers so a word always flies the same way. */
export function rng(seedText, salt = 0) {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < seedText.length; i++) h = Math.imul(h ^ seedText.charCodeAt(i), 16777619);
  let a = h >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The schedule for one flight. letters: [{ space?: boolean }]; dist: px between the word centres.
 * Returns per-letter { start, fly } in ms and the moment the last letter lands. Pure, for tests.
 */
export function schedule(letters, dist, seed = '') {
  const T = TIMING;
  const visible = letters.filter(l => !l.space).length;
  const spaces = letters.length - visible;
  const nEff = visible + 0.5 * spaces;
  let span = Math.min(T.staggerCap, Math.max(0, nEff - 1) * T.staggerPerChar);
  let flyBase = clamp(T.flyBase + dist * T.flyPerPx, T.flyMin, T.flyMax);
  const r = rng(seed, 7);
  const steps = [];
  let s = 0;
  for (const l of letters) { steps.push(s); s += l.space ? 0.5 : 1; }
  const S = Math.max(1, s - 1);
  const jitter = letters.map((l, i) => (i === letters.length - 1 ? 0 : (r() * 2 - 1) * T.flyJitter));
  const plan = () => letters.map((l, i) => ({ start: span * Math.pow(steps[i] / S, T.staggerExp), fly: flyBase + jitter[i] }));
  let out = plan();
  let land = Math.max(...out.map(p => p.start + T.liftMs + p.fly), 0);
  if (land > T.landCap) {
    const k = (T.landCap - T.liftMs) / (land - T.liftMs);
    span *= k; flyBase *= k;
    for (let i = 0; i < jitter.length; i++) jitter[i] *= k;
    out = plan();
    land = Math.max(...out.map(p => p.start + T.liftMs + p.fly));
  }
  return { letters: out, land, handoff: Math.min(land + T.settleMs, T.handoffCap) };
}

// ---------- the shared stage ----------
const stage = { canvas: null, ctx: null, dpr: 1, raf: 0, flights: new Set(), trails: [], idle: 0, last: 0, colors: null };

function ensureCanvas() {
  if (stage.canvas?.isConnected) return;
  const c = document.createElement('canvas');
  c.className = 'letter-stage';
  c.setAttribute('aria-hidden', 'true');
  Object.assign(c.style, { position: 'fixed', inset: '0', width: '100vw', height: '100vh', pointerEvents: 'none', zIndex: '15' });
  document.body.append(c);
  stage.canvas = c;
  stage.ctx = c.getContext('2d');
}

function sizeCanvas() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.round(innerWidth * dpr), h = Math.round(innerHeight * dpr);
  if (stage.canvas.width !== w || stage.canvas.height !== h) { stage.canvas.width = w; stage.canvas.height = h; }
  stage.dpr = dpr;
}

function readColors() {
  const cs = getComputedStyle(document.documentElement);
  const v = (name, fallback) => cs.getPropertyValue(name).trim() || fallback;
  return { text: v('--text', '#231F1A'), accent: v('--accent', '#1F3A5F'), faint: v('--faint', '#827868'), card: v('--card', '#FBF8F0'),
    stamp: v('--stamp', '#A63429'), dust: 'oklch(0.62 0.085 78)' };
}

function loop(now) {
  stage.raf = 0;
  const raw = now - (stage.last || now);
  const dt = Math.min(raw / 1000, 0.033);
  stage.last = now;
  const ctx = stage.ctx;
  sizeCanvas();
  ctx.setTransform(stage.dpr, 0, 0, stage.dpr, 0, 0);
  ctx.clearRect(0, 0, innerWidth, innerHeight);
  for (const f of [...stage.flights]) f.drawVeils(ctx, now);
  stepTrails(ctx, dt, now);
  for (const f of [...stage.flights]) f.frame(ctx, now, raw);
  if (stage.flights.size || stage.trails.length) { stage.raf = requestAnimationFrame(loop); return; }
  ctx.clearRect(0, 0, innerWidth, innerHeight);
  stage.last = 0;
  clearTimeout(stage.idle);
  stage.idle = setTimeout(() => { if (!stage.raf && stage.canvas) { stage.canvas.width = stage.canvas.height = 0; } }, 10000);
}

function wake() {
  ensureCanvas();
  clearTimeout(stage.idle);
  if (!stage.raf) stage.raf = requestAnimationFrame(loop);
}

// ---------- ghosts ----------
function spawnTrail(t) {
  const pool = stage.trails;
  const cap = matchMedia('(pointer: coarse)').matches ? Math.floor(TRAIL.pool / 2) : TRAIL.pool;
  if (pool.length >= cap) {
    let worst = 0, score = -1;
    for (let i = 0; i < pool.length; i++) {
      const s = (pool[i].dying ? 2 : 0) + pool[i].age / pool[i].life;
      if (s > score) { score = s; worst = i; }
    }
    pool[worst].age = pool[worst].life;
    pool[worst] = t;
  } else pool.push(t);
}

function mixColor(ctx, a, b, t) {
  // Canvas understands color-mix() in current Chromium; fall back to the nearer endpoint.
  const css = `color-mix(in oklch, ${a} ${Math.round((1 - t) * 100)}%, ${b})`;
  ctx.fillStyle = a;
  ctx.fillStyle = css;
}

function stepTrails(ctx, dt, now) {
  const pool = stage.trails;
  let w = 0;
  for (let i = 0; i < pool.length; i++) {
    const p = pool[i];
    p.age += dt * 1000;
    if (p.age >= p.life) continue;
    const k = p.kind;
    p.vx *= Math.exp(-k.drag * dt);
    p.vy *= Math.exp(-k.drag * dt);
    p.vy += p.g * (p.dying ? 1.4 : 1) * dt;
    p.x += (p.vx + p.driftA * Math.sin(p.driftW * p.age / 1000 + p.phase)) * dt;
    p.y += p.vy * dt;
    p.vr *= Math.exp(-k.rotDrag * dt);
    p.rot += p.vr * dt;
    pool[w++] = p;
  }
  pool.length = w;
  if (!w) return;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  const c = stage.colors;
  // Motes first, then letter ghosts: the flying letters are drawn last, on top.
  for (const pass of [true, false]) {
    for (const p of pool) {
      if (p.mote !== pass) continue;
      const a = p.age / p.life;
      const alpha = p.peak * (a < TRAIL.fadeIn ? a / TRAIL.fadeIn : Math.pow(1 - (a - TRAIL.fadeIn) / (1 - TRAIL.fadeIn), TRAIL.fadeExp));
      if (alpha <= 0.004) continue;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      const s = p.scale * lerp(1, p.kind.endScale, a);
      ctx.scale(s, s);
      ctx.font = p.font;
      if (p.mote) ctx.fillStyle = p.cinnabar ? c.stamp : c.dust;
      else mixColor(ctx, c.accent, c.faint, a);
      ctx.fillText(p.ch, 0, 0);
      ctx.restore();
    }
  }
}

/** Ghosts in the air wash out quickly (a new lookup started). */
export function flushTrails() {
  for (const t of stage.trails) { t.dying = true; t.life = Math.min(t.life, t.age + 120); }
}
/** Remove everything from the stage at once (Esc, review, leaving the paper, resize). */
export function clearStage() {
  for (const f of [...stage.flights]) f.abort();
  stage.trails.length = 0;
  if (stage.ctx && stage.canvas) stage.ctx.clearRect(0, 0, stage.canvas.width, stage.canvas.height);
}

// ---------- one flight ----------
/**
 * Start a flight.
 *   letters: [{ ch, space?, from: { x, y, size }, to: { x, y } }] — x is the glyph's centre, y its baseline (viewport px);
 *            from.size is the source font size; the target size is `fontSize`.
 *   font: CSS font family/weight for the headword; fontSize: headword px.
 *   topbar: px below which arcs must stay. letter.veil?: { x, y, w, h } — the source box to soften while it is away.
 *   onHandoff(): show the real headword now. Called exactly once (also on cancel / finish / the background guard).
 * Returns { finish(), cancel() }: finish lands everything now; cancel drops the letters and lets ghosts wash out.
 */
export function startLetterFlight({ letters, font, fontSize, topbar = 0, seed = '', onHandoff = () => {} }) {
  const flying = letters.filter(l => !l.space && l.from && l.to);
  if (!flying.length) { onHandoff(); return { finish() {}, cancel() {}, plan: null }; }
  ensureCanvas();
  stage.colors = readColors();
  const n = flying.length;
  const tier = n <= 5 ? 'short' : n <= 15 ? 'medium' : 'long';
  const capTier = n <= 6 ? 'short' : n <= 14 ? 'medium' : 'long';
  const coarse = matchMedia('(pointer: coarse)').matches;
  const cx0 = avg(flying.map(l => l.from.x)), cy0 = avg(flying.map(l => l.from.y));
  const cx1 = avg(flying.map(l => l.to.x)), cy1 = avg(flying.map(l => l.to.y));
  const L = Math.hypot(cx1 - cx0, cy1 - cy0);
  const plan = schedule(letters, L, seed);
  const r = rng(seed, 13);
  const kL = Math.min(1, L / 320);
  const H = clamp(L * ARC.hPerPx, ARC.hMin, ARC.hMax);
  const fontAt = size => `${font.weight || 400} ${size}px ${font.family}`;
  const mainFont = fontAt(fontSize);
  let cinnabar = 0;

  const parts = letters.map((l, i) => {
    if (l.space || !l.from || !l.to) return null;
    const p = i / Math.max(1, letters.length - 1) - 0.5;
    const x0 = l.from.x, y0 = l.from.y + POSE.liftY, x1 = l.to.x, y1 = l.to.y;
    const cx = clamp(x0 + (x1 - x0) * (ARC.alpha + p * ARC.fan) + (r() * 2 - 1) * ARC.jx * kL, 16, innerWidth - 16);
    const cy = clamp(Math.min(y0, y1) - H + lerp(-ARC.jyUp, ARC.jyDown, r()) * kL, topbar + 18, innerHeight - 24);
    const sign = r() < 0.65 ? Math.sign((x1 - x0) || 1) : -Math.sign((x1 - x0) || 1);
    return {
      ch: l.ch, x0: l.from.x, y0: l.from.y, x1, y1, cx, cy,
      s0: (l.from.size || fontSize) / fontSize,
      start: plan.letters[i].start, fly: plan.letters[i].fly,
      liftRot: (i % 2 ? 1 : -1) * POSE.liftRot * (0.5 + r() * 0.5) * Math.PI / 180,
      peakRot: sign * lerp(POSE.rotMin, POSE.rotMax, r()) * Math.PI / 180,
      lastX: x0, lastY: y0, carried: 0, lastEmit: -1e9, alive: 0, trails: [], veil: l.veil || null,
    };
  }).filter(Boolean);

  const t0 = performance.now();
  let handed = false, ended = false, slow = 0;
  const handoff = () => {
    if (handed) return;
    handed = true;
    clearTimeout(guard);
    try { onHandoff(); } catch (e) { console.error(e); }
  };
  const guard = setTimeout(() => { finish(); }, plan.handoff + TIMING.guardMs);
  const onResize = () => finish();
  const onScroll = () => { veilsOn = false; };
  let veilsOn = parts.some(p => p.veil);
  addEventListener('resize', onResize);
  addEventListener('scroll', onScroll, true);

  function emit(part, x, y, vx, vy, rot, scale, now) {
    const live = part.trails.filter(t => t.age < t.life).length;
    if (live >= TRAIL.perChar[capTier]) return;
    const mote = r() < TRAIL.moteRatio;
    const k = mote ? TRAIL.mote : TRAIL.glyph;
    const lifeRange = !mote && tier === 'long' ? k.lifeLong : k.life;
    const isCinnabar = mote && cinnabar < TRAIL.cinnabarCap && r() < 0.25;
    if (isCinnabar) cinnabar++;
    const t = {
      kind: k, mote, cinnabar: isCinnabar,
      ch: mote ? TRAIL.motes[Math.floor(r() * TRAIL.motes.length)] : part.ch,
      x: x + (mote ? (r() * 2 - 1) * 4 : 0), y: y + (mote ? (r() * 2 - 1) * 4 : 0),
      vx: vx * k.inherit + (r() * 2 - 1) * (mote ? 26 : 18),
      vy: vy * k.inherit + lerp(mote ? -18 : -12, mote ? 12 : 10, r()),
      g: k.g + (r() * 2 - 1) * k.gJitter,
      driftA: lerp(k.drift[0], k.drift[1], r()), driftW: lerp(k.omega[0], k.omega[1], r()), phase: r() * Math.PI * 2,
      rot: mote ? (r() - 0.5) : rot, vr: (r() * 2 - 1) * k.rot,
      scale: mote ? scale * lerp(k.scale[0], k.scale[1], r()) : scale,
      age: 0, life: lerp(lifeRange[0], lifeRange[1], r()),
      peak: mote ? (isCinnabar ? k.cinnabarAlpha : k.alpha) : k.alpha * (tier === 'long' ? k.alphaLong : 1) * (coarse ? 0.8 : 1),
      font: mainFont, dying: false,
    };
    part.trails.push(t);
    if (part.trails.length > 24) part.trails = part.trails.filter(x => x.age < x.life);
    spawnTrail(t);
    part.lastEmit = now;
  }

  const flight = {
    drawVeils(ctx, now) {
      if (!veilsOn) return;
      const el = now - t0;
      const fall = el > plan.land ? 1 - clamp((el - plan.land) / 260, 0, 1) : 1;
      if (fall <= 0) { veilsOn = false; return; }
      ctx.save();
      ctx.fillStyle = stage.colors.card;
      for (const p of parts) {
        if (!p.veil) continue;
        const a = 0.56 * clamp((el - p.start) / TIMING.liftMs, 0, 1) * fall;
        if (a <= 0.004) continue;
        ctx.globalAlpha = a;
        ctx.fillRect(p.veil.x, p.veil.y, p.veil.w, p.veil.h);
      }
      ctx.restore();
    },
    abort() { veilsOn = false; handoff(); end(false); },
    frame(ctx, now, raw = 16) {
      const el = now - t0;
      if (raw > 34) slow++;
      if (el >= plan.handoff) {
        handoff();
        // The letters are gone; the veil keeps fading back over the next ~260ms.
        if (!veilsOn) end(false);
        return;
      }
      ctx.font = mainFont;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.lineJoin = 'round';
      ctx.miterLimit = 2;
      const step = TRAIL.step[tier] * (slow > 3 ? 2 : 1);
      for (const p of parts) {
        const t = el - p.start;
        let x, y, s, rot, u = 0, haloA = 1, colorT = 0;
        if (t <= 0) continue; // still on the page (the veil hasn't covered it yet either)
        if (t < TIMING.liftMs) {
          const e = liftEase(t / TIMING.liftMs);
          x = p.x0; y = p.y0 + POSE.liftY * e; s = p.s0 * lerp(1, POSE.liftScale, e); rot = p.liftRot * e;
        } else if (t < TIMING.liftMs + p.fly) {
          u = (t - TIMING.liftMs) / p.fly;
          const e = flyEase(u);
          const ax = p.x0, ay = p.y0 + POSE.liftY;
          x = (1 - e) * (1 - e) * ax + 2 * (1 - e) * e * p.cx + e * e * p.x1;
          y = (1 - e) * (1 - e) * ay + 2 * (1 - e) * e * p.cy + e * e * p.y1;
          s = lerp(p.s0 * POSE.liftScale, 1, e) + POSE.breath * Math.sin(Math.PI * u);
          rot = p.liftRot * (1 - u) + p.peakRot * Math.sin(Math.PI * Math.pow(u, 0.85));
          haloA = u < 0.82 ? 1 : 1 - (u - 0.82) / 0.18;
          colorT = u < 0.15 ? u / 0.15 : u < 0.8 ? 1 : 1 - (u - 0.8) / 0.2;
          // Ghosts: by distance travelled (not frames), inside the emission window.
          const dx = x - p.lastX, dy = y - p.lastY;
          p.carried += Math.hypot(dx, dy);
          if (u > TRAIL.window[0] && u < TRAIL.window[1] && p.carried >= step && now - p.lastEmit >= TRAIL.minGapMs) {
            p.carried = 0;
            const k = flyEaseD(u) / (p.fly / 1000);
            const vx = (2 * (1 - e) * (p.cx - ax) + 2 * e * (p.x1 - p.cx)) * k;
            const vy = (2 * (1 - e) * (p.cy - ay) + 2 * e * (p.y1 - p.cy)) * k;
            emit(p, x, y, vx, vy, rot, s, now);
          }
        } else {
          const v = clamp((t - TIMING.liftMs - p.fly) / TIMING.settleMs, 0, 1);
          const d = Math.sin(Math.PI * v) * (1 - v);
          x = p.x1; y = p.y1 + POSE.pressY * d; s = 1 + POSE.pressScale * d; rot = 0; haloA = 0;
        }
        p.lastX = x; p.lastY = y;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(rot);
        ctx.scale(s, s);
        if (haloA > 0.01) {
          ctx.globalAlpha = 0.86 * haloA;
          ctx.strokeStyle = stage.colors.card;
          ctx.lineWidth = 2.6 / s;
          ctx.strokeText(p.ch, 0, 0);
        }
        ctx.globalAlpha = 1;
        if (colorT > 0) mixColor(ctx, stage.colors.text, stage.colors.accent, colorT * 0.35);
        else ctx.fillStyle = stage.colors.text;
        ctx.fillText(p.ch, 0, 0);
        ctx.restore();
      }
    },
  };

  function end(soft) {
    if (ended) return;
    ended = true;
    clearTimeout(guard);
    removeEventListener('resize', onResize);
    removeEventListener('scroll', onScroll, true);
    stage.flights.delete(flight);
    if (soft) flushTrails();
    if (stage.raf === 0 && !stage.flights.size && !stage.trails.length && stage.ctx) stage.ctx.clearRect(0, 0, stage.canvas.width, stage.canvas.height);
  }
  function finish() { veilsOn = false; handoff(); end(true); wake(); }

  stage.flights.add(flight);
  wake();
  return { finish, cancel: finish, plan };
}

function avg(xs) { return xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length); }
