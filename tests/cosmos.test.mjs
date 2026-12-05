import test from 'node:test';
import assert from 'node:assert/strict';
import { mountCosmos } from '../public/core/cosmos.js';

function environment({ webgl = false } = {}) {
  const pending = new Map();
  let requested = 0;
  let released = 0;
  const gl = {
    createProgram: () => ({}), createShader: () => ({}), getProgramParameter: () => true,
    getUniformLocation: (_, name) => name,
    uniform1f: (name, value) => assert.ok(Number.isFinite(value), name + " should be finite"),
    getExtension: () => ({ loseContext() { released++; } }),
    ...Object.fromEntries(['shaderSource', 'compileShader', 'attachShader', 'deleteShader',
      'linkProgram', 'deleteProgram', 'useProgram', 'enable', 'clearColor', 'viewport',
      'clear', 'uniform2f', 'drawArrays'].map(name => [name, () => {}])),
  };
  class FakeElement extends EventTarget {
    children = [];
    attributes = new Set();
    dataset = {};
    style = {};
    getContext(kind) { return webgl && kind === 'webgl2' ? gl : null; }
    setAttribute(name) { this.attributes.add(name); }
    hasAttribute(name) { return this.attributes.has(name); }
    toggleAttribute(name, force) { if (force) this.attributes.add(name); else this.attributes.delete(name); }
    append(...children) { for (const child of children) child.parent = this; this.children.push(...children); }
    remove() { this.parent.children = this.parent.children.filter(child => child !== this); }
    getBoundingClientRect() { return { width: 1000, height: 800, left: 0, top: 0 }; }
  }
  const win = new EventTarget();
  win.requestAnimationFrame = fn => { pending.set(++requested, fn); return requested; };
  win.cancelAnimationFrame = id => pending.delete(id);
  const doc = new EventTarget();
  doc.defaultView = win;
  doc.documentElement = new FakeElement();
  doc.createElement = () => new FakeElement();
  doc.hidden = false;
  const container = new FakeElement();
  container.ownerDocument = doc;

  return { container, doc, win, pending, requested: () => requested, released: () => released, tick(now) {
    const callbacks = [...pending.values()];
    pending.clear();
    for (const fn of callbacks) fn(now);
  } };
}

test('fallback mounts without WebGL or Canvas 2D, runs one loop and releases it on destroy', () => {
  const env = environment();
  const controller = mountCosmos(env.container);
  const scene = env.container.children[0];
  assert.notEqual(scene.dataset.webgl, '');
  assert.equal(env.pending.size, 1);
  controller.pulse('flip');
  controller.pulse('good');
  controller.step();
  env.tick(16);
  assert.equal(env.pending.size, 1);
  const lastFrame = [...env.pending.values()][0];
  controller.destroy();
  const requests = env.requested();
  lastFrame(32);
  env.doc.dispatchEvent(new Event('visibilitychange'));
  controller.setPaused(false);
  controller.setReduced(false);
  assert.equal(env.container.children.length, 0);
  assert.equal(env.pending.size, 0);
  assert.equal(env.requested(), requests);
});

test('pause and document visibility release WebGL; reduced motion keeps a static frame', () => {
  const env = environment({ webgl: true });
  const controller = mountCosmos(env.container, { reduced: true });
  assert.equal(env.pending.size, 0);
  assert.equal(env.container.children[0].dataset.webgl, '');
  controller.setReduced(false);
  assert.equal(env.pending.size, 1);
  controller.setPaused(true);
  assert.equal(env.pending.size, 0);
  assert.equal(env.released(), 1);
  controller.setPaused(false);
  env.doc.hidden = true;
  env.doc.dispatchEvent(new Event('visibilitychange'));
  assert.equal(env.pending.size, 0);
  assert.equal(env.released(), 2);
  env.doc.hidden = false;
  env.doc.dispatchEvent(new Event('visibilitychange'));
  assert.equal(env.pending.size, 1);
  env.win.dispatchEvent(new Event('blur'));
  assert.equal(env.pending.size, 0);
  assert.equal(env.released(), 3);
  controller.destroy();
});

test('two runs of fifteen slow frames first lower resolution, then freeze the scene', () => {
  const env = environment({ webgl: true });
  env.win.devicePixelRatio = 2;
  const controller = mountCosmos(env.container);
  const [field] = env.container.children[0].children;
  assert.equal(field.width, 2000);
  for (let i = 0; i <= 15; i++) env.tick(i * 36);
  assert.equal(field.width, 1000);
  assert.equal(env.pending.size, 1);
  for (let i = 16; i <= 30; i++) env.tick(i * 36);
  assert.equal(env.released(), 1);
  assert.equal(env.pending.size, 0);
  controller.destroy();
});
