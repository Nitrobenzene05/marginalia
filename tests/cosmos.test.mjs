import test from 'node:test';
import assert from 'node:assert/strict';
import { mountCosmos } from '../public/core/cosmos.js';

function environment({ webgl = true, renderer = '', cores = 8 } = {}) {
  const pending = new Map();
  const timers = new Map();
  const contexts = [];
  const uniforms = new Map();
  const draws = [];
  const pointData = [];
  let requested = 0, released = 0, timerID = 0;
  const POINTS = 0;
  const gl = {
    POINTS, TRIANGLES: 4,
    createProgram: () => ({}), createShader: () => ({}), getProgramParameter: () => true,
    getShaderParameter: () => true, createVertexArray: () => ({}), createBuffer: () => ({}),
    isContextLost: () => false, getParameter: () => renderer,
    getUniformLocation: (_, name) => name,
    uniform1f: (name, value) => { assert.ok(Number.isFinite(value), name); uniforms.set(name, value); },
    uniform3fv: (name, value) => uniforms.set(name, [...value]),
    drawArrays: (mode, _, count) => draws.push({ mode, count }),
    bufferSubData: (_, offset, points, start, count) => {
      assert.equal(offset, 0);
      pointData.push(Array.from(points.subarray(start, start + count)));
    },
    getExtension(name) {
      if (name === 'WEBGL_lose_context') return { loseContext() { released++; } };
      if (name === 'WEBGL_debug_renderer_info' && renderer) return { UNMASKED_RENDERER_WEBGL: 1 };
      return null;
    },
    ...Object.fromEntries(['shaderSource', 'compileShader', 'attachShader', 'deleteShader',
      'linkProgram', 'deleteProgram', 'useProgram', 'enable', 'disable', 'viewport',
      'clear', 'uniform1i', 'uniform2f', 'uniform3f', 'bindVertexArray', 'bindBuffer', 'bufferData',
      'enableVertexAttribArray', 'vertexAttribPointer', 'drawElements', 'blendFunc', 'depthMask',
      'deleteVertexArray', 'deleteBuffer'].map(name => [name, () => {}])),
  };
  class FakeElement extends EventTarget {
    children = [];
    attributes = new Set();
    dataset = {};
    classList = { toggle() {} };
    getContext(kind, options) {
      if (!webgl || kind !== 'webgl2') return null;
      contexts.push({ canvas: this, options });
      return gl;
    }
    hasAttribute(name) { return this.attributes.has(name); }
    toggleAttribute(name, force) { if (force) this.attributes.add(name); else this.attributes.delete(name); }
    append(...children) { for (const child of children) child.parent = this; this.children.push(...children); }
    remove() { if (this.parent) this.parent.children = this.parent.children.filter(child => child !== this); }
    getBoundingClientRect() { return { width: 1000, height: 800, left: 50, top: 20 }; }
  }
  const win = new EventTarget();
  win.navigator = { hardwareConcurrency: cores };
  win.requestAnimationFrame = fn => { pending.set(++requested, fn); return requested; };
  win.cancelAnimationFrame = id => pending.delete(id);
  win.setTimeout = (fn, ms) => { timers.set(++timerID, { fn, ms }); return timerID; };
  win.clearTimeout = id => timers.delete(id);
  const doc = new EventTarget();
  doc.defaultView = win;
  doc.documentElement = new FakeElement();
  doc.createElement = () => new FakeElement();
  doc.hidden = false;
  const container = new FakeElement();
  container.ownerDocument = doc;

  return { container, doc, win, pending, contexts, uniforms, draws, pointData, timers,
    requested: () => requested, released: () => released,
    tick(now) {
      const callbacks = [...pending.values()];
      pending.clear();
      for (const fn of callbacks) fn(now);
    },
    expire(ms) {
      for (const [id, timer] of timers) {
        if (timer.ms <= ms) { timers.delete(id); timer.fn(); }
      }
    },
    visibility(hidden) {
      doc.hidden = hidden;
      doc.dispatchEvent(new Event('visibilitychange'));
    },
  };
}

test('Tier 0 uses the inline SVG and accepts reveal without scheduling frames', () => {
  const env = environment({ webgl: false });
  const controller = mountCosmos(env.container);
  const scene = env.container.children[0];
  assert.equal(scene.dataset.tier, '0');
  assert.ok(scene.hasAttribute('data-static'));
  assert.match(scene.innerHTML, /class="cosmos-fallback"/);
  controller.setRevealed(true);
  controller.hoverGrade(1);
  assert.equal(controller.pulse('reveal'), true);
  assert.equal(env.pending.size, 0);
  controller.destroy();
  assert.equal(env.container.children.length, 0);
  controller.setPaused(false);
  controller.setReduced(false);
  assert.equal(env.requested(), 0);
});

test('reduced motion draws a single frame per pose and never schedules a loop or particles', () => {
  const env = environment();
  const controller = mountCosmos(env.container, { reduced: true });
  const frames = () => env.draws.filter(draw => draw.count === 3).length;
  assert.equal(frames(), 1);
  assert.equal(env.uniforms.get('uReveal'), 0);
  controller.setRevealed(true);
  assert.equal(frames(), 2);
  assert.equal(env.uniforms.get('uReveal'), 1);
  controller.setRevealed(true);
  controller.pulse('reveal');
  controller.pulse('grade-3');
  controller.hoverGrade(3);
  assert.equal(frames(), 2);
  assert.equal(env.pointData.length, 0);
  controller.setRevealed(false);
  assert.equal(env.uniforms.get('uReveal'), 0);
  env.win.dispatchEvent(new Event('resize'));
  assert.equal(frames(), 4);
  assert.equal(env.requested(), 0);
  controller.destroy();
});

test('reveal and hover interpolate, and only supported pulse kinds emit particles', () => {
  const env = environment();
  const controller = mountCosmos(env.container);
  controller.setRevealed(true);
  controller.hoverGrade(0);
  const blue = env.uniforms.get('uBounce');
  for (let t = 0; t <= 160; t += 16) env.tick(t);
  assert.ok(env.uniforms.get('uReveal') > 0 && env.uniforms.get('uReveal') < 1);
  assert.ok(env.uniforms.get('uBounce')[0] > blue[0]);
  controller.hoverGrade(4);
  controller.hoverGrade(NaN);
  const pink = env.uniforms.get('uBounce');
  for (const kind of ['flip', 'good', 'grade-4', 'grade-00', null]) assert.equal(controller.pulse(kind), false);
  for (let t = 176; t <= 400; t += 16) env.tick(t);
  assert.equal(env.uniforms.get('uReveal'), 1);
  assert.deepEqual(env.uniforms.get('uBounce'), pink);
  assert.equal(env.draws.at(-1).count, 24);
  controller.hoverGrade(-1);
  controller.setRevealed(false);
  assert.equal(controller.pulse('reveal'), true);
  for (const [grade, count] of [[0, 16], [1, 12], [2, 9], [3, 23]]) {
    assert.equal(controller.pulse('grade-' + grade, { x: 550, y: 680 }), true);
    for (let i = 1; i <= 7; i++) env.tick(400 + (grade * 7 + i) * 16);
    assert.equal(env.draws.at(-1).count, 24 + count);
    if (grade < 2) {
      const [x, y] = env.pointData.at(-1).slice(96, 98);
      assert.ok(Math.abs(x - 500) < 30);
      assert.ok(Math.abs(y - 660) < 10);
    }
  }
  for (let t = 864; t <= 1008; t += 16) env.tick(t);
  assert.equal(env.uniforms.get('uReveal'), 0);
  assert.deepEqual(env.uniforms.get('uBounce'), blue);
  controller.destroy();
});

test('blur and explicit pause freeze the canvas; only sustained hiding or destroy releases it', () => {
  const env = environment();
  const controller = mountCosmos(env.container);
  const lastFrame = [...env.pending.values()][0];
  controller.setPaused(true);
  assert.equal(env.pending.size, 0);
  assert.equal(env.released(), 0);
  controller.setPaused(false);
  env.win.dispatchEvent(new Event('blur'));
  assert.equal(env.pending.size, 0);
  assert.equal(env.released(), 0);
  assert.ok(env.container.hasAttribute('data-paused'));
  env.win.dispatchEvent(new Event('focus'));
  assert.equal(env.pending.size, 1);
  env.visibility(true);
  env.expire(14999);
  assert.equal(env.released(), 0);
  env.visibility(false);
  assert.equal(env.contexts.length, 1);
  env.visibility(true);
  env.expire(15000);
  assert.equal(env.released(), 1);
  assert.equal(env.pending.size, 0);
  env.visibility(false);
  assert.equal(env.contexts.length, 2);
  assert.equal(env.pending.size, 1);
  controller.destroy();
  const requests = env.requested();
  lastFrame(32);
  env.visibility(false);
  assert.equal(env.released(), 2);
  assert.equal(env.requested(), requests);
});

test('Tier 2 caps DPR, then two runs of fifteen slow frames select Tier 1 and Tier 0', () => {
  const env = environment();
  env.win.devicePixelRatio = 2;
  const controller = mountCosmos(env.container);
  const scene = env.container.children[0];
  const { canvas, options } = env.contexts[0];
  assert.equal(canvas.width, 1500);
  assert.equal(options.alpha, false);
  assert.equal(options.antialias, true);
  for (let i = 0; i <= 15; i++) env.tick(i * 36);
  assert.equal(scene.dataset.tier, '1');
  assert.equal(env.contexts[1].canvas.width, 1000);
  assert.equal(env.contexts[1].options.antialias, false);
  assert.equal(env.pending.size, 1);
  for (let i = 16; i <= 31; i++) env.tick(i * 36);
  assert.equal(scene.dataset.tier, '0');
  assert.equal(env.released(), 2);
  assert.equal(env.pending.size, 0);
  controller.destroy();
});

test('low-core software renderer uses Tier 1 and a context loss can restore or fall back', () => {
  const env = environment({ renderer: 'ANGLE (SwiftShader)', cores: 4 });
  const controller = mountCosmos(env.container);
  const scene = env.container.children[0];
  const { canvas } = env.contexts[1];
  assert.equal(scene.dataset.tier, '1');
  assert.equal(env.pending.size, 1);
  const lose = () => canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
  assert.equal(lose(), false);
  assert.equal(env.pending.size, 0);
  assert.equal(scene.hasAttribute('data-webgl'), false);
  canvas.dispatchEvent(new Event('webglcontextrestored'));
  assert.equal(env.pending.size, 1);
  assert.equal(scene.hasAttribute('data-webgl'), true);
  lose();
  env.expire(2000);
  assert.equal(scene.dataset.tier, '0');
  canvas.dispatchEvent(new Event('webglcontextrestored'));
  assert.equal(env.pending.size, 0);
  controller.destroy();
});
