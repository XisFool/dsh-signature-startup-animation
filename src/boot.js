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
/** Backstop above the player's own limits (8.4 s timeline, +0.9 s render guard). */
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

  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  Object.assign(host.style, {
    position: 'fixed', inset: '0', zIndex: '2147483647', background: defaults.colors.background,
  });
  (document.body ?? document.documentElement).append(host);
  const watchdog = setTimeout(() => host.remove(), WATCHDOG_MS);
  const cleanup = () => {
    clearTimeout(watchdog);
    host.remove();
  };
  try {
    playSplash(host, {
      assets: { defaults, signature, whale },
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
