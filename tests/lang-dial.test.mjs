import assert from 'node:assert/strict';
import test from 'node:test';
import { decideSnap, dialSlots, openLangDial, showLangVeil } from '../public/core/lang-dial.js';

test('slots repeat small language sets and divide the full circle', () => {
  assert.deepEqual(dialSlots(2), { step: 90, slots: [0, 1, 0, 1] });
  assert.deepEqual(dialSlots(3), { step: 60, slots: [0, 1, 2, 0, 1, 2] });
  assert.deepEqual(dialSlots(4), { step: 90, slots: [0, 1, 2, 3] });
  assert.deepEqual(dialSlots(5), { step: 72, slots: [0, 1, 2, 3, 4] });
});

test('snap follows half a slot or a fast flick in the same direction', () => {
  for (const [progress, velocity, expected] of [
    [0.49, 0.1, 0], [0.51, 0, 1], [-0.55, 0, -1], [0.28, 0.6, 1], [0.28, -0.6, 0],
    [0.5, -1, 1], [-0.5, 1, -1], [-0.22, -0.45, -1], [0.219, 1, 0], [0.22, 0.449, 0],
  ]) {
    assert.equal(decideSnap({ progress, velocity }), expected, `${progress} at ${velocity} px/ms`);
  }
});

const langs = [
  { code: 'en', label: 'English', sub: 'ENGLISH', hint: 'Drag to switch', name: 'Switch language' },
  { code: 'fr', label: 'Français', sub: 'FRENCH', hint: 'Faites glisser', name: 'Changer de langue' },
  { code: 'de', label: 'Deutsch', sub: 'GERMAN', hint: 'Zum Wechseln ziehen', name: 'Sprache wechseln' },
];

function fakeBrowser(t, prefersReduced = false) {
  let now = 0;
  let frameId = 0;
  const frames = new Map();
  const animations = [];
  const document = {};

  class Node {
    children = [];
    dataset = {};
    attributes = new Map();
    listeners = new Map();
    style = new Map();
    textContent = '';

    constructor() {
      this.style.setProperty = this.style.set.bind(this.style);
    }

    append(...children) { this.children.push(...children); }
    setAttribute(name, value) { this.attributes.set(name, value); }
    removeAttribute(name) { this.attributes.delete(name); }
    addEventListener(type, listener) { this.listeners.set(type, listener); }
    animate(_, options) {
      let finish;
      const finished = new Promise(resolve => { finish = resolve; });
      animations.push({ node: this, options, end: now + options.duration + (options.delay ?? 0), finish });
      return { finished, cancel: finish };
    }
    showModal() { this.open = true; }
    close() { this.open = false; }
    remove() { this.removed = true; }
    focus() { document.activeElement = this; }
    closest() { return null; }
    setPointerCapture(id) { this.captured = id; }

    emit(type, fields = {}) {
      this.listeners.get(type)?.({
        type, target: this, timeStamp: now,
        preventDefault() {}, stopPropagation() {},
        ...fields,
      });
    }

    find(className) {
      if (this.className === className) return this;
      for (const child of this.children) {
        const found = child.find(className);
        if (found) return found;
      }
    }
  }

  document.createElement = () => new Node();
  document.body = new Node();
  const globals = {
    document,
    window: { innerWidth: 1000, matchMedia: () => ({ matches: prefersReduced }) },
    getComputedStyle: () => ({ opacity: '1' }),
    performance: { now: () => now },
    requestAnimationFrame: callback => {
      const id = ++frameId;
      frames.set(id, callback);
      return id;
    },
    cancelAnimationFrame: id => frames.delete(id),
  };
  for (const [name, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, name, previous);
      else delete globalThis[name];
    });
  }

  return {
    document,
    trigger: new Node(),
    animations,
    advance(ms) {
      now += ms;
      const callbacks = [...frames.values()];
      frames.clear();
      for (const callback of callbacks) callback(now);
      for (const animation of animations) {
        if (animation.end <= now) animation.finish();
      }
    },
    root: () => document.body.children.at(-1),
  };
}

test('a drag previews at halfway and confirms after snap and the 240 ms hold', async t => {
  const browser = fakeBrowser(t);
  let result;
  const done = openLangDial({ langs, current: 'en', trigger: browser.trigger });
  void done.then(value => { result = value; });
  const root = browser.root();
  const pointer = { pointerId: 1, isPrimary: true, button: 0 };

  root.emit('pointerdown', { ...pointer, clientX: 150 });
  assert.equal(root.captured, 1);
  browser.advance(180);
  root.emit('pointermove', { ...pointer, clientX: 260 });
  browser.advance(16);
  assert.equal(root.find('lang-overline').textContent, 'LANGUAGE · 03 / 03');
  assert.equal(root.find('lang-hint').textContent, langs[2].hint);
  assert.equal(browser.animations.filter(({ node }) => node.className === 'lang-reticle').length, 1);
  root.emit('pointerup', { ...pointer, clientX: 260 });
  browser.advance(340);
  assert.equal(root.find('lang-live').textContent, 'Deutsch');
  browser.advance(239);
  await Promise.resolve();
  assert.equal(result, undefined);
  browser.advance(1);
  assert.equal(await done, 'de');
  assert.equal(root.open, true);
  assert.ok('veil' in root.dataset);
});

test('an old flick or a cancelled pointer returns to the original face', async t => {
  const browser = fakeBrowser(t);
  const done = openLangDial({ langs, current: 'en', trigger: browser.trigger });
  const root = browser.root();
  const pointer = { pointerId: 1, isPrimary: true, button: 0 };

  root.emit('pointerdown', { ...pointer, clientX: 200 });
  browser.advance(12);
  root.emit('pointermove', { ...pointer, clientX: 138 });
  browser.advance(180);
  root.emit('pointerup', { ...pointer, clientX: 138 });
  browser.advance(340);
  assert.equal(root.find('lang-live').textContent, 'English');
  assert.equal(root.find('lang-track').style.get('--dial-angle'), '0deg');

  root.emit('pointerdown', { ...pointer, clientX: 200 });
  browser.advance(16);
  root.emit('pointermove', { ...pointer, clientX: 65 });
  browser.advance(16);
  root.emit('pointercancel', pointer);
  browser.advance(340);
  assert.equal(root.find('lang-live').textContent, 'English');

  root.emit('keydown', { key: 'Escape' });
  browser.advance(200);
  assert.equal(await done, null);
  assert.equal(root.removed, true);
  assert.equal(browser.document.activeElement, browser.trigger);
});

test('arrow and wheel inputs preview, with one wheel step per 280 ms burst', async t => {
  const browser = fakeBrowser(t);
  const done = openLangDial({ langs, current: 'en', trigger: browser.trigger });
  const root = browser.root();

  root.emit('keydown', { key: 'ArrowRight' });
  browser.advance(340);
  assert.equal(root.find('lang-live').textContent, 'Français');
  root.emit('wheel', { deltaY: 10, deltaX: 0 });
  browser.advance(100);
  root.emit('wheel', { deltaY: 10, deltaX: 0 });
  browser.advance(240);
  assert.equal(root.find('lang-live').textContent, 'Deutsch');
  root.emit('keydown', { key: ' ' });
  browser.advance(240);
  assert.equal(await done, 'de');
});

test('clicking the right neighbor rotates and keeps the confirmed face open', async t => {
  const browser = fakeBrowser(t);
  const done = openLangDial({ langs, current: 'en' });
  const root = browser.root();
  const wing = root.find('lang-stage').children.find(child => child.dataset.direction === 1);

  assert.equal(wing.textContent, 'Français');
  wing.emit('click');
  browser.advance(340);
  assert.equal(root.find('lang-live').textContent, 'Français');
  browser.advance(240);
  assert.equal(await done, 'fr');
  assert.equal(root.open, true);
});

test('system reduced motion selects immediately with a directional key', async t => {
  const browser = fakeBrowser(t, true);
  const done = openLangDial({ langs, current: 'en' });
  const root = browser.root();

  assert.ok('reduced' in root.dataset);
  assert.equal(browser.animations[0].options.duration, 150);
  assert.equal(root.find('lang-track').children.length, 3);
  assert.equal(root.find('lang-track').style.has('--dial-angle'), false);
  root.emit('keydown', { key: 'ArrowLeft' });
  assert.equal(await done, 'de');
  assert.equal(root.open, true);
});

test('confirming the current face resolves null and restores focus', async t => {
  const browser = fakeBrowser(t);
  const done = openLangDial({ langs, current: 'fr', trigger: browser.trigger });
  const root = browser.root();
  root.emit('keydown', { key: 'Enter' });
  browser.advance(200);
  assert.equal(await done, null);
  assert.equal(root.removed, true);
  assert.equal(browser.document.activeElement, browser.trigger);
});

test('startup veil appears on the requested face and dismisses only once', async t => {
  const browser = fakeBrowser(t);
  const veil = showLangVeil({ langs, code: 'fr' });
  const root = browser.root();

  assert.equal(root.find('lang-overline').textContent, 'LANGUAGE · 02 / 03');
  assert.equal(root.find('lang-live').textContent, 'Français');
  assert.equal(browser.animations.length, 0);
  const done = veil.dismiss();
  assert.equal(veil.dismiss(), done);
  browser.advance(240);
  await done;
  assert.equal(root.removed, true);
});
