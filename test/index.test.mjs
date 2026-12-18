import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import { apply, name } from '../src/index.js';
import { decide, MODES } from '../src/decision.js';
import { createParticles, nestOrder, pairConverging, splitParticleCounts } from '../src/splash/particles.js';
import { distribute, locate, sampleStroke } from '../src/splash/paths.js';
import { playSplash } from '../src/splash/index.js';

const BOOT = new URL('../lib/boot.js', import.meta.url);
const SESSION_KEY = 'dsh-signature-startup-animation.played';
const DATE_KEY = 'dsh-signature-startup-animation.lastPlayedDate';

/** Apply the Host half against a context that records listeners. */
function load(config) {
  const listeners = [];
  apply({ on: (event, listener) => listeners.push({ event, listener }) }, config);
  return listeners;
}

/** Push the plugin's rows for one config. */
function rowsFor(config) {
  const listeners = load(config);
  assert.equal(listeners.length, 1, 'one index-inject listener');
  const table = [];
  listeners[0].listener(table);
  return table;
}

/** A page with controllable scheduling and a Canvas that fails on context creation. */
function page(mode, storages = {}, withWorkspace = false) {
  const appended = [];
  const removed = [];
  const timers = new Map();
  const frames = new Map();
  const observers = new Set();
  const events = new EventTarget();
  let next = 0;
  let mounted = false;
  let canvasRequests = 0;
  const root = { querySelector: () => mounted ? {} : null };
  const document = {
    getElementById: () => withWorkspace ? root : null,
    createElement(tag) {
      const element = {
        tagName: tag.toUpperCase(), style: {}, ownerDocument: document, children: [],
        setAttribute() {},
        getContext() { canvasRequests += 1; return null; },
        append(child) { this.children.push(child); },
        remove() { removed.push(this); },
      };
      return element;
    },
    body: { append: (node) => appended.push(node) },
    documentElement: { append: (node) => appended.push(node) },
  };
  root.ownerDocument = document;
  const storage = (filled = new Map()) => ({
    getItem: (key) => filled.get(key) ?? null,
    setItem: (key, value) => filled.set(key, String(value)),
    filled,
  });
  const sessionStorage = storage(storages.session);
  const localStorage = storage(storages.local);
  const window = {
    setTimeout(callback, delay) { timers.set(++next, { callback, delay }); return next; },
    clearTimeout(id) { timers.delete(id); },
    addEventListener: events.addEventListener.bind(events),
    requestAnimationFrame(callback) { frames.set(++next, callback); return next; },
    cancelAnimationFrame(id) { frames.delete(id); },
    MutationObserver: class {
      constructor(callback) { this.callback = callback; }
      observe() { observers.add(this); }
      disconnect() { observers.delete(this); }
    },
    matchMedia: () => ({ matches: false }), devicePixelRatio: 1,
  };
  document.defaultView = window;
  const warnings = [];
  const context = vm.createContext({
    __DSH_SPLASH_MODE__: mode, document, sessionStorage, localStorage,
    AbortController, setTimeout: window.setTimeout, clearTimeout: window.clearTimeout,
    console: { warn: (...args) => warnings.push(args) },
  });
  return {
    context, appended, removed, sessionStorage, localStorage, warnings, timers, frames, observers, events,
    get canvasRequests() { return canvasRequests; },
    mountWorkspace() {
      mounted = true;
      for (const observer of [...observers]) observer.callback();
    },
    paint() {
      const callbacks = [...frames.values()];
      frames.clear();
      for (const callback of callbacks) callback();
    },
    fireTimer(delay) {
      const [id, { callback }] = [...timers].find(([, timer]) => timer.delay === delay);
      timers.delete(id);
      callback();
    },
  };
}

/** Run the built script in the page and let the player's own failure settle. */
async function run(script, mode, storages, withWorkspace) {
  const state = page(mode, storages, withWorkspace);
  vm.runInContext(script, state.context, { filename: 'boot.js' });
  await new Promise((resolve) => setImmediate(resolve));
  return state;
}

test('every mode pushes the mode global ahead of the inline boot script', async () => {
  const [listener] = load({ mode: 'every' });
  assert.equal(name, 'dsh-signature-startup-animation');
  assert.equal(listener.event, 'webserver/index-inject');
  const table = [];
  listener.listener(table);
  assert.deepEqual(table[0], { kind: 'global', name: '__DSH_SPLASH_MODE__', value: 'every' });
  assert.equal(table[1].kind, 'script');
  assert.equal(table[1].placement, 'body');
  assert.equal(table[1].text, await readFile(BOOT, 'utf8'));
  assert.equal(table.length, 2);
});

test('daily mode is forwarded unchanged', () => {
  assert.equal(rowsFor({ mode: 'daily' })[0].value, 'daily');
});

test('a missing or empty config defaults to every', () => {
  for (const config of [undefined, {}, { mode: undefined }, { mode: null }]) {
    assert.equal(rowsFor(config)[0].value, 'every', JSON.stringify(config));
  }
});

test('off mode registers no listener and pushes no rows', () => {
  assert.deepEqual(load({ mode: 'off' }), []);
});

test('an unknown mode fails loudly at load', () => {
  for (const mode of ['sometimes', '', true, 1, {}]) {
    assert.throws(() => load({ mode }), (error) => {
      assert.ok(error instanceof Error);
      assert.match(error.message, /config\.mode must be one of every, daily, off/);
      assert.ok(error.message.includes(JSON.stringify(mode)));
      return true;
    }, `mode ${JSON.stringify(mode)} should be rejected`);
  }
});

test('the boot script parses as a classic script and carries every asset', async () => {
  const text = await readFile(BOOT, 'utf8');
  assert.doesNotThrow(() => new vm.Script(text, { filename: 'boot.js' }));
  assert.doesNotMatch(text, /<\/script/i);
  const config = JSON.parse(await readFile(new URL('../assets/config.json', import.meta.url), 'utf8'));
  for (const color of Object.values(config.colors)) assert.ok(text.includes(color), `color ${color}`);
  for (const asset of ['whale.svg', 'signature.svg']) {
    const svg = await readFile(new URL(`../assets/${asset}`, import.meta.url), 'utf8');
    // The bundler emits each SVG as an escaped string literal, so compare the escaped form.
    const literal = (value) => JSON.stringify(value).slice(1, -1);
    assert.ok(text.includes(literal(/viewBox="([^"]+)"/.exec(svg)[1])), `${asset} viewBox`);
    const paths = [...svg.matchAll(/<path[^>]*\sd="([^"]+)"/g)];
    assert.ok(paths.length > 0, `${asset} has paths`);
    for (const [, d] of paths) assert.ok(text.includes(literal(d)), `${asset} path data`);
  }
  assert.match(text, /__DSH_SPLASH_MODE__/);
  assert.doesNotMatch(text, /\bimport\s*\(/, 'the page script is one classic script');
});

test('the built script mounts the overlay, then removes it when the player fails', async () => {
  const script = await readFile(BOOT, 'utf8');
  const state = await run(script, 'every');
  assert.equal(state.appended.length, 1, 'one overlay appended to the body');
  assert.equal(state.canvasRequests, 1);
  assert.equal(state.removed.at(-1), state.appended[0], 'the overlay is removed after the failure');
  assert.equal(state.sessionStorage.getItem(SESSION_KEY), '1');
  assert.equal(state.localStorage.getItem(DATE_KEY), null, 'every mode records no date');
  assert.equal(vm.runInContext('typeof __DSH_SPLASH_MODE__', state.context), 'undefined', 'the mode global is consumed');
});

test('waits for workspace mount and a rendering opportunity before opening the Canvas context', async () => {
  const state = await run(await readFile(BOOT, 'utf8'), 'every', {}, true);
  assert.equal(state.appended.length, 1);
  assert.equal(state.canvasRequests, 0);
  assert.equal(state.observers.size, 1);
  state.mountWorkspace();
  state.paint();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(state.canvasRequests, 0);
  state.paint();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(state.canvasRequests, 1);
  assert.equal(state.removed.at(-1), state.appended[0]);
  assert.equal(state.timers.size, 0);
});

test('opens the Canvas after the workspace wait times out', async () => {
  const state = await run(await readFile(BOOT, 'utf8'), 'every', {}, true);
  state.fireTimer(2400);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(state.canvasRequests, 1);
  assert.equal(state.observers.size, 0);
  assert.equal(state.removed.at(-1), state.appended[0]);
});

test('skipping the workspace wait cancels the pending frame and leaves the daily date unset', async () => {
  const state = await run(await readFile(BOOT, 'utf8'), 'daily', {}, true);
  state.mountWorkspace();
  assert.equal(state.frames.size, 1);
  const key = new Event('keydown', { cancelable: true });
  state.events.dispatchEvent(key);
  assert.equal(key.defaultPrevented, true);
  assert.equal(state.frames.size, 0);
  assert.equal(state.observers.size, 0);
  state.fireTimer(300);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(state.canvasRequests, 0);
  assert.equal(state.removed.at(-1), state.appended[0]);
  assert.equal(state.localStorage.getItem(DATE_KEY), null);
  assert.equal(state.timers.size, 0);
  const after = new Event('keydown', { cancelable: true });
  state.events.dispatchEvent(after);
  assert.equal(after.defaultPrevented, false);
});

test('the outer watchdog aborts a pending workspace wait', async () => {
  const state = await run(await readFile(BOOT, 'utf8'), 'every', {}, true);
  state.fireTimer(12000);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(state.canvasRequests, 0);
  assert.equal(state.observers.size, 0);
  assert.equal(state.timers.size, 0);
  assert.ok(state.removed.includes(state.appended[0]));
});

test('the built script plays once per window session', async () => {
  const script = await readFile(BOOT, 'utf8');
  const state = await run(script, 'every');
  await run(script, 'every', { session: state.sessionStorage.filled, local: state.localStorage.filled });
  assert.equal(state.appended.length, 1, 'a reload in the same window session does not replay');
});

test('off mode and a same-day daily launch mount nothing', async () => {
  const script = await readFile(BOOT, 'utf8');
  const off = await run(script, 'off');
  assert.equal(off.appended.length, 0);
  assert.equal(off.sessionStorage.getItem(SESSION_KEY), null, 'a skipped launch leaves the guard unset');
  const today = await run(script, 'daily');
  assert.equal(today.appended.length, 1, 'the first launch of the day plays');
  const again = await run(script, 'daily', { local: new Map([[DATE_KEY, localDate()]]) });
  assert.equal(again.appended.length, 0, 'the same local date does not replay');
});

function localDate() {
  const now = new Date();
  return `${String(now.getFullYear()).padStart(4, '0')}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

test('decide follows the mode, the per-window guard, and the saved date', () => {
  const fresh = { playedThisSession: false, lastPlayedDate: undefined };
  const skip = { play: false, recordDate: false };
  assert.deepEqual(MODES, ['every', 'daily', 'off']);
  assert.deepEqual(decide('every', fresh, '2026-12-02'), { play: true, recordDate: false });
  assert.deepEqual(decide('daily', fresh, '2026-12-02'), { play: true, recordDate: true });
  assert.deepEqual(decide('daily', { ...fresh, lastPlayedDate: '2026-12-01' }, '2026-12-02'), { play: true, recordDate: true });
  assert.deepEqual(decide('daily', { ...fresh, lastPlayedDate: '2026-12-02' }, '2026-12-02'), skip);
  assert.deepEqual(decide('off', fresh, '2026-12-02'), skip);
  assert.deepEqual(decide('every', { ...fresh, playedThisSession: true }, '2026-12-02'), skip);
  assert.deepEqual(decide('daily', { ...fresh, playedThisSession: true }, '2026-12-02'), skip);
  for (const mode of [undefined, null, 'sometimes']) {
    assert.deepEqual(decide(mode, fresh, '2026-12-02'), { play: true, recordDate: false });
  }
});

/** Mock Canvas 2D + DOM environment capable of driving playSplash and createParticles deterministically. */
function makeMockEnv() {
  const timers = new Map();
  const frames = new Map();
  const events = new EventTarget();
  let nextId = 0;
  let nowMs = 0;
  const drawCalls = [];
  const strokeCalls = [];
  const clears = [];

  class FakePath2D {
    addPath() {}
    moveTo() {}
    lineTo() {}
    bezierCurveTo() {}
  }
  class FakeDOMMatrix {
    constructor(values) { this.values = values; }
  }
  const origPath2D = globalThis.Path2D;
  const origDOMMatrix = globalThis.DOMMatrix;
  globalThis.Path2D = FakePath2D;
  globalThis.DOMMatrix = FakeDOMMatrix;

  function makeCtx(tag) {
    const gradient = { addColorStop() {} };
    return {
      tag,
      globalAlpha: 1,
      globalCompositeOperation: 'source-over',
      lineWidth: 1,
      lineCap: 'butt',
      lineJoin: 'miter',
      shadowBlur: 0,
      shadowColor: '',
      strokeStyle: '',
      fillStyle: '',
      save() {},
      restore() {},
      resetTransform() {},
      setTransform() {},
      translate() {},
      scale() {},
      fillText() {},
      clearRect(...rect) { clears.push(rect); },
      fillRect(x, y, w, h) { drawCalls.push({ x, y, w, h, alpha: this.globalAlpha }); },
      fill() {},
      stroke(path) { strokeCalls.push({ tag, alpha: this.globalAlpha, path }); },
      createLinearGradient: () => gradient,
      createRadialGradient: () => gradient,
      drawImage(img, ...args) {
        const [x, y, w, h] = args.slice(-4);
        drawCalls.push({ img, x, y, w, h, alpha: this.globalAlpha });
      },
    };
  }

  function makeElement(tag) {
    const el = {
      tagName: tag.toUpperCase(),
      width: 0,
      height: 0,
      clientWidth: 1280,
      clientHeight: 720,
      style: {},
      children: [],
      removedCount: 0,
      setAttribute() {},
      append(...nodes) { this.children.push(...nodes); },
      remove() { this.removedCount += 1; },
      getContext() { return makeCtx(tag); },
    };
    return el;
  }

  const window = {
    performance: { now: () => nowMs },
    devicePixelRatio: 1,
    DOMParser: class {
      parseFromString(xml) {
        const viewBox = /viewBox="([^"]+)"/.exec(xml)?.[1] ?? '';
        const paths = [...xml.matchAll(/<path\b([^>]*)>/g)].map(m => ({
          attrs: m[1],
          getAttribute: name => (name === 'd' ? /\sd="([^"]+)"/.exec(m[1])?.[1] ?? null : null),
        }));
        return {
          documentElement: {
            namespaceURI: 'http://www.w3.org/2000/svg',
            getAttribute: name => (name === 'viewBox' ? viewBox : null),
            querySelectorAll: selector => paths.filter(p => !selector.includes('signature-') || p.attrs.includes('id="signature-')),
          },
        };
      }
    },
    matchMedia: () => ({ matches: false }),
    addEventListener: events.addEventListener.bind(events),
    removeEventListener: events.removeEventListener.bind(events),
    setTimeout(callback, delay) { const id = ++nextId; timers.set(id, { callback, delay, fireAt: nowMs + (delay ?? 0) }); return id; },
    clearTimeout(id) { timers.delete(id); },
    requestAnimationFrame(callback) { const id = ++nextId; frames.set(id, callback); return id; },
    cancelAnimationFrame(id) { frames.delete(id); },
  };
  const document = {
    defaultView: window,
    createElement(tag) {
      const el = makeElement(tag);
      el.ownerDocument = document;
      return el;
    },
  };
  const container = makeElement('div');
  container.ownerDocument = document;

  return {
    container,
    document,
    window,
    events,
    timers,
    frames,
    drawCalls,
    strokeCalls,
    clears,
    setNow(t) { nowMs = t; },
    stepFrame(t) {
      nowMs = t;
      const cbs = [...frames.values()];
      frames.clear();
      for (const cb of cbs) cb(t);
    },
    fireTimer(delay) {
      const entry = [...timers].find(([, t]) => t.delay === delay);
      if (!entry) return false;
      timers.delete(entry[0]);
      entry[1].callback();
      return true;
    },
    restore() {
      globalThis.Path2D = origPath2D;
      globalThis.DOMMatrix = origDOMMatrix;
    },
  };
}

function parseSvgArt(xml, filterRegex) {
  const viewBox = /viewBox="([^"]+)"/.exec(xml)[1].trim().split(/[\s,]+/).map(Number);
  const paths = [];
  for (const m of xml.matchAll(/<path\b([^>]*)>/g)) {
    if (filterRegex && !filterRegex.test(m[1])) continue;
    paths.push(/\sd="([^"]+)"/.exec(m[1])[1]);
  }
  return { viewBox, paths };
}

test('splitParticleCounts and nestOrder preserve 5/8:3/8 ratio and strict nested subsets across downgrades', async () => {
  assert.deepEqual(splitParticleCounts(2048), { converge: 1280, dissipate: 768 });
  assert.deepEqual(splitParticleCounts(1024), { converge: 640, dissipate: 384 });
  assert.deepEqual(splitParticleCounts(512), { converge: 320, dissipate: 192 });

  const items = Array.from({ length: 16 }, (_, i) => i);
  const nested = nestOrder(items);
  assert.deepEqual(nested.slice(0, 8).slice().sort((a, b) => a - b), [0, 2, 4, 6, 8, 10, 12, 14]);
  assert.deepEqual(nested.slice(0, 4).slice().sort((a, b) => a - b), [0, 4, 8, 12]);

  const env = makeMockEnv();
  try {
    const config = JSON.parse(await readFile(new URL('../assets/config.json', import.meta.url), 'utf8'));
    const sigXml = await readFile(new URL('../assets/signature.svg', import.meta.url), 'utf8');
    const whaleXml = await readFile(new URL('../assets/whale.svg', import.meta.url), 'utf8');
    const sigArt = parseSvgArt(sigXml, /id="signature-/);
    const whaleArt = parseSvgArt(whaleXml);
    const sigLoc = locate(sigArt, config.logicalSize, 0.6);
    const whaleLoc = locate(whaleArt, config.logicalSize, config.whale?.widthRatio ?? 0.205);
    const signature = { strokes: sigArt.paths.map(d => sampleStroke(d, sigLoc)), bounds: sigLoc.bounds };
    const whale = { strokes: whaleArt.paths[0].match(/M[^M]+/g).map(d => sampleStroke(d, whaleLoc)).filter((_, i) => i !== 2), bounds: whaleLoc.bounds };

    const config2048 = { ...config, particles: { ...config.particles, count: 2048 } };
    const draw2048 = createParticles(env.document, signature, whale, config2048);
    const draw512 = createParticles(env.document, signature, whale, config2048);
    const ctx = env.document.createElement('canvas').getContext('2d');
    env.drawCalls.length = 0;
    draw2048(ctx, 0.6, 1, { count: 2048 });
    const calls2048 = env.drawCalls.splice(0);
    draw512(ctx, 0.6, 1, { count: 512 });
    const calls512 = env.drawCalls.splice(0);

    assert.equal(calls2048.length, 2048);
    assert.equal(calls512.length, 512);
    const coords2048 = new Set(calls2048.map(c => `${c.x.toFixed(4)},${c.y.toFixed(4)}`));
    for (const c of calls512) {
      assert.ok(coords2048.has(`${c.x.toFixed(4)},${c.y.toFixed(4)}`), '512 tier particle matches a 2048 tier particle position');
    }
  } finally {
    env.restore();
  }
});

test('mid-transition downgrade fades dropped particles over ~100ms without instant vanishing or restoring', async () => {
  const env = makeMockEnv();
  try {
    const config = JSON.parse(await readFile(new URL('../assets/config.json', import.meta.url), 'utf8'));
    const sigXml = await readFile(new URL('../assets/signature.svg', import.meta.url), 'utf8');
    const whaleXml = await readFile(new URL('../assets/whale.svg', import.meta.url), 'utf8');
    const sigArt = parseSvgArt(sigXml, /id="signature-/);
    const whaleArt = parseSvgArt(whaleXml);
    const sigLoc = locate(sigArt, config.logicalSize, 0.6);
    const whaleLoc = locate(whaleArt, config.logicalSize, config.whale?.widthRatio ?? 0.205);
    const signature = { strokes: sigArt.paths.map(d => sampleStroke(d, sigLoc)), bounds: sigLoc.bounds };
    const whale = { strokes: whaleArt.paths[0].match(/M[^M]+/g).map(d => sampleStroke(d, whaleLoc)).filter((_, i) => i !== 2), bounds: whaleLoc.bounds };

    const draw = createParticles(env.document, signature, whale, config);
    const ctx = env.document.createElement('canvas').getContext('2d');
    const transitionMs = config.durationMs.transition;
    const baseMs = transitionMs * 0.50;

    env.drawCalls.length = 0;
    draw(ctx, 0.50, 1, { count: config.particles.count });
    assert.equal(env.drawCalls.splice(0).length, config.particles.count);

    // Trigger downgrade to 512 at transition midpoint; dropped particles fade over ~100ms
    draw(ctx, 0.50, 1, { count: 512 });
    assert.equal(env.drawCalls.splice(0).length, config.particles.count, 'downgrade frame itself fades dropped subset from 100%');

    draw(ctx, (baseMs + 50) / transitionMs, 1, { count: 512 });
    const midCalls = env.drawCalls.splice(0);
    assert.ok(midCalls.length > 512 && midCalls.length <= config.particles.count, 'dropped particles remain partially visible during 100ms fade');

    // Attempt to restore quality.count back up: downgrade must never restore
    draw(ctx, (baseMs + 110) / transitionMs, 1, { count: config.particles.count });
    assert.equal(env.drawCalls.splice(0).length, 512, 'expired fading particles are gone and count never restores');
  } finally {
    env.restore();
  }
});

test('particle pairing crossing count on real artwork stays well below baseline and threshold', async () => {
  const config = JSON.parse(await readFile(new URL('../assets/config.json', import.meta.url), 'utf8'));
  const sigXml = await readFile(new URL('../assets/signature.svg', import.meta.url), 'utf8');
  const whaleXml = await readFile(new URL('../assets/whale.svg', import.meta.url), 'utf8');
  const sigArt = parseSvgArt(sigXml, /id="signature-/);
  const whaleArt = parseSvgArt(whaleXml);
  const sigLoc = locate(sigArt, config.logicalSize, 0.6);
  const whaleLoc = locate(whaleArt, config.logicalSize, config.whale?.widthRatio ?? 0.205);
  const sigStrokes = sigArt.paths.map(d => sampleStroke(d, sigLoc));
  const whaleStrokes = whaleArt.paths[0].match(/M[^M]+/g).map(d => sampleStroke(d, whaleLoc)).filter((_, i) => i !== 2);

  const { converge } = splitParticleCounts(2048);
  const paired = pairConverging(
    distribute(sigStrokes, converge),
    distribute(whaleStrokes, converge),
    { x: whaleLoc.bounds.x + whaleLoc.bounds.width / 2, y: whaleLoc.bounds.y + whaleLoc.bounds.height / 2 },
  );
  let crossings = 0;
  for (let i = 0; i < paired.length; i += 1) {
    const a = paired[i].source, b = paired[i].target;
    const ax0 = Math.min(a.x, b.x), ax1 = Math.max(a.x, b.x);
    const ay0 = Math.min(a.y, b.y), ay1 = Math.max(a.y, b.y);
    const dx1 = b.x - a.x, dy1 = b.y - a.y;
    for (let j = i + 1; j < paired.length; j += 1) {
      const c = paired[j].source, d = paired[j].target;
      if (Math.max(c.x, d.x) < ax0 || Math.min(c.x, d.x) > ax1 || Math.max(c.y, d.y) < ay0 || Math.min(c.y, d.y) > ay1) continue;
      const dx2 = d.x - c.x, dy2 = d.y - c.y;
      const denom = dx1 * dy2 - dy1 * dx2;
      if (Math.abs(denom) < 1e-9) continue;
      const t = ((c.x - a.x) * dy2 - (c.y - a.y) * dx2) / denom;
      const u = ((c.x - a.x) * dy1 - (c.y - a.y) * dx1) / denom;
      if (t > 1e-6 && t < 1 - 1e-6 && u > 1e-6 && u < 1 - 1e-6) crossings += 1;
    }
  }
  assert.ok(crossings <= 65000, `expected crossings <= 65000, got ${crossings}`);
});

async function withPlayer(run, reduced = false) {
  const env = makeMockEnv();
  try {
    const defaults = JSON.parse(await readFile(new URL('../assets/config.json', import.meta.url), 'utf8'));
    const signature = await readFile(new URL('../assets/signature.svg', import.meta.url), 'utf8');
    const whale = await readFile(new URL('../assets/whale.svg', import.meta.url), 'utf8');
    env.window.matchMedia = () => ({ matches: reduced });
    const done = playSplash(env.container, { assets: { defaults, signature, whale } });
    await run(env, env.container.children[0], defaults.durationMs);
    env.stepFrame(8000);
    assert.equal((await done).reason, 'played');
    assert.equal(env.frames.size, 0);
    assert.equal(env.timers.size, 0);
  } finally {
    env.restore();
  }
}

test('the two visible canvases stay within the pixel budget at 4K and after a portrait resize', async () => {
  await withPlayer((env, layer) => {
    const [ink, sea] = layer.children;
    env.window.devicePixelRatio = 3;
    for (const [width, height, time] of [[3840, 2160, 2800], [420, 780, 3800]]) {
      layer.clientWidth = width;
      layer.clientHeight = height;
      env.stepFrame(time);
      assert.ok(ink.width > 0 && ink.width <= 1600 && ink.height > 0 && ink.height <= 880);
      assert.ok(sea.width > 0 && sea.width <= 1280 && sea.height > 0 && sea.height <= 840);
      assert.ok(parseFloat(ink.style.width) <= width && parseFloat(ink.style.height) <= height);
    }
  });
});

test('hold and fade retain the artwork, with independent sea updates and resize invalidation', async () => {
  await withPlayer((env, layer, d) => {
    env.stepFrame(d.signature);
    env.clears.length = 0;
    env.stepFrame(d.signature + 11);
    assert.equal(env.clears.length, 0);
    env.stepFrame(d.signature + 34);
    assert.equal(env.clears.length, 1);
    assert.ok(env.clears[0][1] > 0, 'the sky stays intact');
    layer.clientWidth = 720;
    env.stepFrame(d.signature + 40);
    assert.ok(env.clears.some(rect => rect[1] === 0), 'redraw ink after a resize');
    const pulse = d.signature + d.hold + d.transition + d.whaleOutline + d.whaleFill;
    env.stepFrame(pulse);
    env.clears.length = 0;
    env.stepFrame(pulse + d.whalePulse + d.fade / 2);
    assert.equal(Number(layer.style.opacity), 0.5);
    assert.ok(env.clears.every(rect => rect[1] > 0), 'fade only changes layer opacity and water');
  });
});

test('reduced motion draws only the centered whale and never initializes the sea', async () => {
  await withPlayer((env, layer, d) => {
    assert.equal(layer.children.length, 1);
    assert.equal(layer.children[0].style.top, '50%');
    env.stepFrame(d.reducedMotion * 0.81);
    assert.ok(Math.abs(Number(layer.style.opacity) - 0.5) < 0.001);
    env.stepFrame(d.reducedMotion);
    assert.equal(layer.removedCount, 1);
  }, true);
});

test('a stalled animation frame has a timer fallback and leaves no callback after playback', async () => {
  await withPlayer((env, layer) => {
    env.setNow(3620);
    assert.ok(env.fireTimer(34));
    assert.equal(env.frames.size, 1);
    assert.equal(layer.removedCount, 0);
    env.setNow(7200);
    assert.ok(env.fireTimer(34));
    assert.equal(layer.removedCount, 1);
  });
});

test('boundary frames render cleanly without prior frames, and skip during fade decreases opacity monotonically with single cleanup', async () => {
  const env = makeMockEnv();
  try {
    const defaults = JSON.parse(await readFile(new URL('../assets/config.json', import.meta.url), 'utf8'));
    const signature = await readFile(new URL('../assets/signature.svg', import.meta.url), 'utf8');
    const whale = await readFile(new URL('../assets/whale.svg', import.meta.url), 'utf8');
    let doneCount = 0;
    let skipCount = 0;

    const donePromise = playSplash(env.container, {
      assets: { defaults, signature, whale },
      onSkip: () => { skipCount += 1; },
      onDone: () => { doneCount += 1; },
    });
    await new Promise(resolve => setImmediate(resolve));
    const layer = env.container.children[0];
    assert.ok(layer.style.background, 'inner layer holds initial backdrop synchronously');

    // Jump directly to boundary frames (whaleOutline start, whaleFill start, fade midpoint) without prior frames
    const d = defaults.durationMs;
    const outlineStart = d.signature + d.hold + d.transition;
    const fillStart = outlineStart + d.whaleOutline;
    const fadeMid = fillStart + d.whaleFill + d.whalePulse + d.fade / 2;
    env.stepFrame(outlineStart);
    assert.ok(env.strokeCalls.length > 0, 'whaleOutline start draws outline without prior transition frames');
    env.stepFrame(fillStart);
    env.stepFrame(fadeMid); // midpoint of fade -> opacity ~ 0.5
    const midOpacity = Number(layer.style.opacity);
    assert.ok(midOpacity > 0.1 && midOpacity < 0.9, `expected partial opacity during fade, got ${midOpacity}`);

    // Skip mid-fade and press again: opacity must not jump back to 1, must finish to 0 and clean up once
    const firstKey = new Event('keydown', { cancelable: true });
    env.events.dispatchEvent(firstKey);
    const secondKey = new Event('keydown', { cancelable: true });
    env.events.dispatchEvent(secondKey);
    assert.equal(skipCount, 1);
    assert.ok(Number(layer.style.opacity) <= midOpacity, 'opacity must not reset to 1 on skip during fade');

    const skipDelay = [...env.timers.values()][0].delay;
    assert.ok(skipDelay > 0 && skipDelay < 300, `scaled skip fade duration expected, got ${skipDelay}`);
    env.fireTimer(skipDelay);
    const outcome = await donePromise;
    assert.equal(outcome.reason, 'skipped');
    assert.equal(doneCount, 1);
    assert.equal(layer.removedCount, 1);
    assert.equal(env.timers.size, 0);
  } finally {
    env.restore();
  }
});

test('boot script keeps outer host transparent and runs idempotent cleanup when watchdog races', async () => {
  const script = await readFile(BOOT, 'utf8');
  const state = await run(script, 'every', {}, true);
  const host = state.appended[0];
  assert.equal(host.style.background, undefined, 'outer host remains transparent so inner layer fades out cleanly');
  state.fireTimer(12000);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(state.removed.filter(node => node === host).length, 1, 'host is removed exactly once');
});
