const vertexSource = `#version 300 es
precision highp float;
uniform vec2 uTilt;
uniform float uTurn;
out vec3 vPosition;
out vec3 vNormal;
const float TAU = 6.2831853;
const int SIDES = 72;
const int TUBE = 28;
const ivec2 corners[6] = ivec2[6](
  ivec2(0,0), ivec2(1,0), ivec2(1,1),
  ivec2(0,0), ivec2(1,1), ivec2(0,1)
);

vec3 rotateX(vec3 p, float a) {
  float c = cos(a), s = sin(a);
  return vec3(p.x, c*p.y - s*p.z, s*p.y + c*p.z);
}
vec3 rotateY(vec3 p, float a) {
  float c = cos(a), s = sin(a);
  return vec3(c*p.x + s*p.z, p.y, c*p.z - s*p.x);
}
vec3 orient(vec3 p) {
  return rotateY(rotateX(p, .42 + uTilt.y), uTurn + uTilt.x);
}
void main() {
  int cell = gl_VertexID / 6;
  ivec2 corner = corners[gl_VertexID % 6];
  float a = TAU * float(cell / TUBE + corner.x) / float(SIDES);
  float b = TAU * float(cell % TUBE + corner.y) / float(TUBE);
  vec2 rim = vec2(cos(a), sin(a));
  float radius = .68 + .035 * cos(3. * a);
  float tube = .15 + .025 * sin(2. * a);
  vPosition = orient(vec3((radius + tube * cos(b)) * rim, tube * sin(b)));
  vNormal = orient(vec3(cos(b) * rim, sin(b)));
  float w = 1. - vPosition.z * .19;
  gl_Position = vec4(vPosition.xy, -vPosition.z * .75, w);
}`;

const fragmentSource = `#version 300 es
precision highp float;
uniform float uHeat;
in vec3 vPosition;
in vec3 vNormal;
out vec4 fragColor;

vec3 film(float p) {
  vec3 cyan = vec3(.478, .906, .961);
  vec3 violet = vec3(.722, .596, 1.);
  vec3 gold = vec3(.969, .776, .639);
  vec3 silver = vec3(.918, .949, 1.);
  vec3 color = mix(cyan, violet, smoothstep(0., .3, p));
  color = mix(color, gold, smoothstep(.3, .65, p));
  return mix(color, silver, smoothstep(.65, 1., p));
}

float lightStrip(float y, float center, float width) {
  return 1. - smoothstep(width * .65, width, abs(y - center));
}
void main() {
  vec3 n = normalize(vNormal);
  vec3 eye = normalize(vec3(0., 0., 5.25) - vPosition);
  vec3 reflection = reflect(-eye, n);
  float fresnel = pow(1. - clamp(dot(n, eye), 0., 1.), 2.2);
  float band = lightStrip(reflection.y + reflection.x * .28, .28, .28);
  float edge = lightStrip(reflection.y - reflection.x * .18, -.57, .15);
  float glint = pow(max(dot(reflection, normalize(vec3(-.5, .4, 1.))), 0.), 20.);
  float phase = .5 + .5 * sin(8. * fresnel + 3. * reflection.x - 2. * reflection.y);
  vec3 chrome = vec3(.14, .17, .23) + band * vec3(.65, .71, .81) + edge * vec3(.35, .41, .50);
  chrome = mix(chrome, film(phase) * (.42 + .48 * band), .18 + .70 * fresnel);
  chrome += glint * .38;
  chrome = mix(chrome, vec3(.94, .482, .439) * (.52 + band * .43), uHeat * .72);
  fragColor = vec4(chrome, 1.);
}`;

function context(canvas, kind, options) {
  try { return canvas.getContext(kind, options); } catch { return null; }
}

function createRing(canvas) {
  const gl = context(canvas, 'webgl2', { alpha: true, antialias: true });
  if (!gl) return null;
  const program = gl.createProgram();
  function compile(type, code) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, code);
    gl.compileShader(shader);
    return shader;
  }
  const shaders = [compile(gl.VERTEX_SHADER, vertexSource), compile(gl.FRAGMENT_SHADER, fragmentSource)];
  for (const shader of shaders) {
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return null;
  }

  gl.useProgram(program);
  gl.enable(gl.DEPTH_TEST);
  gl.clearColor(0, 0, 0, 0);
  const tilt = gl.getUniformLocation(program, 'uTilt');
  const turn = gl.getUniformLocation(program, 'uTurn');
  const heat = gl.getUniformLocation(program, 'uHeat');
  return {
    draw(angle, x, y, tint) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.uniform1f(turn, angle);
      gl.uniform2f(tilt, x, y);
      gl.uniform1f(heat, tint);
      gl.drawArrays(gl.TRIANGLES, 0, 72 * 28 * 6);
    },
    release() {
      gl.deleteProgram(program);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}

function starField() {
  let seed = 14731;
  const sample = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  return Array.from({ length: 90 }, () => ({
    x: sample(), y: sample(), phase: sample() * Math.PI * 2, period: 6 + 6 * sample(),
  }));
}

const easeOut = value => 1 - (1 - Math.min(1, value)) ** 3;

export function mountCosmos(container, { reduced = false } = {}) {
  const doc = container.ownerDocument;
  const win = doc.defaultView;
  const scene = doc.createElement('div');
  scene.className = 'cosmos';
  scene.setAttribute('aria-hidden', 'true');
  const field = doc.createElement('canvas');
  field.className = 'cosmos-field';
  const ringSlot = doc.createElement('div');
  ringSlot.className = 'cosmos-ring-slot';
  const wave = doc.createElement('div');
  wave.className = 'cosmos-wave';
  scene.append(field, ringSlot, wave);
  container.append(scene);

  const ctx = context(field, '2d');
  const stars = starField();
  const motion = win.matchMedia?.('(prefers-reduced-motion: reduce)');
  let frame = null;
  let ringCanvas;
  let ring;
  let ringUnavailable = false;
  let paused = false;
  let blurred = false;
  let destroyed = false;
  let lowQuality = false;
  let staticScene = false;
  let sceneTime = 0;
  let lastTime = null;
  let slowFrames = 0;
  let dirty = true;
  let gridOffset = 0;
  let turnOffset = 0;
  let push = null;
  let flip = null;
  let reaction = null;
  let bounds;
  let width = 0;
  let height = 0;
  let x = 0;
  let y = 0;
  let targetX = 0;
  let targetY = 0;

  const reducedMotion = () => Boolean(reduced || motion?.matches || doc.documentElement?.hasAttribute('data-reduce-motion'));
  const suspended = () => destroyed || paused || blurred || doc.hidden;
  const idle = () => reducedMotion() || staticScene;
  const dpr = () => lowQuality ? 1 : Math.min(2, win.devicePixelRatio || 1);

  function resize() {
    bounds = container.getBoundingClientRect();
    width = Math.max(1, bounds.width);
    height = Math.max(1, bounds.height);
    field.width = Math.max(1, Math.round(width * dpr()));
    field.height = Math.max(1, Math.round(height * dpr()));
    ctx?.setTransform(field.width / width, 0, 0, field.height / height, 0, 0);
    if (ringCanvas) {
      const diameter = ringSlot.clientWidth || Math.min(width * .34, 230);
      ringCanvas.width = ringCanvas.height = Math.max(1, Math.round(diameter * dpr()));
    }
    dirty = true;
    if (!suspended() && idle()) draw();
  }

  function releaseRing() {
    const previousRing = ring;
    ring = null;
    if (!ringCanvas) return;
    ringCanvas.removeEventListener('webglcontextlost', contextLost);
    previousRing?.release();
    ringCanvas.remove();
    ringCanvas = null;
    delete scene.dataset.webgl;
  }

  function contextLost() {
    ringUnavailable = true;
    releaseRing();
  }

  function ensureRing() {
    if (ring || ringUnavailable || staticScene) return;
    ringCanvas = doc.createElement('canvas');
    ringCanvas.className = 'cosmos-ring-gl';
    ringCanvas.addEventListener('webglcontextlost', contextLost);
    ringSlot.append(ringCanvas);
    ring = createRing(ringCanvas);
    if (!ring) {
      ringUnavailable = true;
      releaseRing();
      return;
    }
    scene.dataset.webgl = '';
  }

  function drawGrid() {
    const horizon = height * .58;
    const vanishingX = width * .5 + x * 10;
    const base = height - horizon;
    const gradient = ctx.createLinearGradient(0, horizon, 0, height);
    gradient.addColorStop(0, 'rgba(168,206,255,0)');
    gradient.addColorStop(.40, 'rgba(168,206,255,.16)');
    gradient.addColorStop(.78, 'rgba(168,206,255,.12)');
    gradient.addColorStop(1, 'rgba(168,206,255,0)');
    ctx.strokeStyle = gradient;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = -16; i <= 16; i++) {
      ctx.moveTo(vanishingX, horizon);
      ctx.lineTo(vanishingX + i * width / 18 + x * 10, height);
    }
    const phase = (sceneTime * .12 + gridOffset + (push ? push.distance * easeOut((sceneTime - push.start) / .42) : 0)) % 1;
    for (let i = 1; i < 16; i++) {
      const row = horizon + base / (i + 1 - phase);
      ctx.moveTo(0, row);
      ctx.lineTo(width, row);
    }
    ctx.stroke();
  }

  function draw() {
    if (ctx && (!lowQuality || dirty)) {
      ctx.clearRect(0, 0, width, height);
      for (const star of stars) {
        ctx.fillStyle = 'rgb(220 232 255 / ' + (.325 + .175 * Math.sin(star.phase + sceneTime / star.period * 2 * Math.PI)) + ')';
        ctx.fillRect(star.x * width, star.y * height, 1, 1);
      }
      drawGrid();
    }
    const spin = flip ? flip.angle * easeOut((sceneTime - flip.start) / .54) : 0;
    const age = reaction ? sceneTime - reaction.start : Infinity;
    const heat = reaction?.kind === 'again' ? Math.max(0, 1 - age / .32) : 0;
    const shake = heat ? heat * Math.sin(age * 95) * .075 : 0;
    ring?.draw(.28 + sceneTime * Math.PI * 2 / 28 + turnOffset + spin + shake, x * .14, y * .14, heat);
    if (reaction?.kind === 'good') {
      wave.style.opacity = String(Math.max(0, 1 - age / .42) * .6);
      wave.style.transform = 'scale(' + (.85 + easeOut(age / .42) * .8) + ')';
    }
    dirty = false;
  }

  function finishTransient() {
    if (push && sceneTime - push.start >= .42) {
      gridOffset += push.distance;
      push = null;
    }
    if (flip && sceneTime - flip.start >= .54) {
      turnOffset += flip.angle;
      flip = null;
    }
    if (reaction && sceneTime - reaction.start >= .42) reaction = null;
  }

  function animate(now) {
    frame = null;
    if (suspended() || idle()) return;
    if (lastTime !== null) {
      const elapsed = now - lastTime;
      sceneTime += Math.min(elapsed, 100) / 1000;
      slowFrames = elapsed > 1000 / 35 ? slowFrames + 1 : 0;
      if (slowFrames >= 15) {
        slowFrames = 0;
        if (lowQuality) {
          staticScene = true;
          scene.toggleAttribute('data-static', true);
          wave.style.opacity = '0';
          reaction = null;
          releaseRing();
        } else {
          lowQuality = true;
          resize();
        }
      }
    }
    lastTime = now;
    x += (targetX - x) * .075;
    y += (targetY - y) * .075;
    draw();
    finishTransient();
    if (!idle()) frame = win.requestAnimationFrame(animate);
  }

  function stopFrames() {
    if (frame !== null) win.cancelAnimationFrame(frame);
    frame = null;
    lastTime = null;
    slowFrames = 0;
  }

  function sync() {
    stopFrames();
    scene.toggleAttribute('data-static', idle() || suspended());
    scene.toggleAttribute('data-reduced', reducedMotion());
    if (suspended()) {
      releaseRing();
      return;
    }
    ensureRing();
    resize();
    if (idle()) {
      wave.style.opacity = '0';
    } else {
      draw();
      frame = win.requestAnimationFrame(animate);
    }
  }

  function onPointer(event) {
    if (idle() || !bounds) return;
    targetX = (event.clientX - bounds.left) / width * 2 - 1;
    targetY = (event.clientY - bounds.top) / height * 2 - 1;
    targetX = Math.max(-1, Math.min(1, targetX));
    targetY = Math.max(-1, Math.min(1, targetY));
  }
  const resetPointer = () => { targetX = 0; targetY = 0; };
  const onBlur = () => { blurred = true; sync(); };
  const onFocus = () => { blurred = false; sync(); };
  const resizeObserver = win.ResizeObserver ? new win.ResizeObserver(resize) : null;
  const motionObserver = win.MutationObserver && doc.documentElement ? new win.MutationObserver(sync) : null;
  resizeObserver?.observe(container);
  motionObserver?.observe(doc.documentElement, { attributes: true, attributeFilter: ['data-reduce-motion'] });
  motion?.addEventListener('change', sync);
  doc.addEventListener('visibilitychange', sync);
  win.addEventListener('blur', onBlur);
  win.addEventListener('focus', onFocus);
  win.addEventListener('resize', resize);
  container.addEventListener('pointermove', onPointer);
  container.addEventListener('pointerleave', resetPointer);
  sync();

  return {
    pulse(kind) {
      if (suspended() || idle()) return;
      if (kind === 'flip') {
        if (flip) turnOffset += flip.angle * easeOut((sceneTime - flip.start) / .54);
        flip = { start: sceneTime, angle: 110 * Math.PI / 180 };
      } else if (kind === 'again' || kind === 'good') {
        wave.style.opacity = '0';
        reaction = { kind, start: sceneTime };
      }
    },
    step() {
      if (suspended() || idle()) return;
      const traveled = push ? easeOut((sceneTime - push.start) / .42) * push.distance : 0;
      gridOffset += traveled;
      push = { start: sceneTime, distance: (push?.distance || 0) - traveled + 1.2 };
    },
    setPaused(value) {
      if (destroyed || paused === Boolean(value)) return;
      paused = Boolean(value);
      sync();
    },
    setReduced(value) {
      if (destroyed || reduced === Boolean(value)) return;
      reduced = Boolean(value);
      sync();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      stopFrames();
      releaseRing();
      resizeObserver?.disconnect();
      motionObserver?.disconnect();
      motion?.removeEventListener('change', sync);
      doc.removeEventListener('visibilitychange', sync);
      win.removeEventListener('blur', onBlur);
      win.removeEventListener('focus', onFocus);
      win.removeEventListener('resize', resize);
      container.removeEventListener('pointermove', onPointer);
      container.removeEventListener('pointerleave', resetPointer);
      scene.remove();
    },
  };
}
