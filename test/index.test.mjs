import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import { apply, name } from '../src/index.js';
import { decide, MODES } from '../src/decision.js';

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
