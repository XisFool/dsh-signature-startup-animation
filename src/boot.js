/**
 * Page script: runs from an inline `script` injection row after the Host is ready
 * and before the application mounts, so the overlay covers the content area from
 * the first frame of the mounted application. Bundled by scripts/build.mjs into
 * lib/boot.js with the player and assets inlined; every exit removes the overlay.
 */
import { playSplash } from './splash/index.js';
import defaults from '../assets/config.json';
import signature from '../assets/signature.svg';
import whale from '../assets/whale.svg';
import { decide } from './decision.js';

const SESSION_KEY = 'dsh-signature-startup-animation.played';
const DATE_KEY = 'dsh-signature-startup-animation.lastPlayedDate';
const WORKSPACE_WAIT_MS = 2400;
/** Backstop including the workspace wait, the 8.4 s timeline and the render guard. */
const WATCHDOG_MS = 12000;

function read(storage, key) {
  try {
    return storage.getItem(key);
  } catch {
    // Storage can be unavailable; an unreadable value only means "not recorded".
    return null;
  }
}

function write(storage, key, value) {
  try {
    storage.setItem(key, value);
  } catch {
    // Recording is best effort: the next launch decides again without it.
  }
}

function localDate(date) {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${String(date.getFullYear()).padStart(4, '0')}-${month}-${day}`;
}

function waitForWorkspace(root, signal) {
  const window = root.ownerDocument.defaultView;
  return new Promise(resolve => {
    let frame;
    const finish = () => {
      observer.disconnect();
      window.clearTimeout(timer);
      window.cancelAnimationFrame(frame);
      signal.removeEventListener('abort', finish);
      resolve();
    };
    const check = () => {
      if (!root.querySelector(':scope > :not([data-dsh-boot])')) return;
      observer.disconnect();
      // Give the mounted workspace a rendering opportunity before issuing Canvas commands.
      frame = window.requestAnimationFrame(() => {
        frame = window.requestAnimationFrame(finish);
      });
    };
    const observer = new window.MutationObserver(check);
    const timer = window.setTimeout(finish, WORKSPACE_WAIT_MS);
    signal.addEventListener('abort', finish, { once: true });
    observer.observe(root, { childList: true });
    check();
  });
}

function start() {
  const mode = globalThis.__DSH_SPLASH_MODE__;
  delete globalThis.__DSH_SPLASH_MODE__;
  const decision = decide(mode, {
    playedThisSession: read(sessionStorage, SESSION_KEY) === '1',
    lastPlayedDate: read(localStorage, DATE_KEY),
  }, localDate(new Date()));
  if (!decision.play) return;
  // A Host recovery reloads this document without a new application launch.
  write(sessionStorage, SESSION_KEY, '1');

  const lifetime = new AbortController();
  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  Object.assign(host.style, {
    position: 'fixed', inset: '0', zIndex: '2147483647',
  });
  (document.body ?? document.documentElement).append(host);
  let cleaned = false;
  let watchdog;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    clearTimeout(watchdog);
    host.remove();
  };
  watchdog = setTimeout(() => {
    cleanup();
    lifetime.abort();
  }, WATCHDOG_MS);
  try {
    const workspace = document.getElementById('root');
    playSplash(host, {
      assets: { defaults, signature, whale },
      signal: lifetime.signal,
      waitForStart: workspace ? signal => waitForWorkspace(workspace, signal) : undefined,
      onStart() {
        // Saved on the first frame so a play that crosses midnight keeps that date.
        if (decision.recordDate) write(localStorage, DATE_KEY, localDate(new Date()));
      },
    }).then(cleanup, (error) => {
      console.warn('Startup animation skipped', error);
      cleanup();
    });
  } catch (error) {
    console.warn('Startup animation skipped', error);
    cleanup();
  }
}

try {
  start();
} catch (error) {
  console.warn('Startup animation skipped', error);
}
