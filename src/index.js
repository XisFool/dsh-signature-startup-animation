/**
 * Host half of dsh-signature-startup-animation.
 *
 * Contributes two structured index-injection rows: a `global` row carrying the
 * configured mode and one inline `script` row that plays the animation inside
 * the page before the application mounts. Both rows are pure data, so they reach
 * the desktop window (whose shell forwards only JSON rows over IPC) as well as a
 * Host-rendered `dsh web` index. Nothing here loads over the network, so a broken
 * asset can only mean "no animation this time", never a failed boot.
 */
import { readFileSync } from 'node:fs';
import { MODES } from './decision.js';

export const name = 'dsh-signature-startup-animation';

const BOOT_SCRIPT = new URL('../lib/boot.js', import.meta.url);
const MODE_GLOBAL = '__DSH_SPLASH_MODE__';

/**
 * Register the index-injection listener.
 * @param ctx - Cordis plugin context; the listener is owned by this fiber.
 * @param config - `{ mode }`: `every`, `daily`, or `off`.
 * @throws {Error} when `config.mode` is not one of the accepted values.
 */
export function apply(ctx, config) {
  const mode = config?.mode ?? 'every';
  if (!MODES.includes(mode)) {
    throw new Error(`dsh-signature-startup-animation: config.mode must be one of ${MODES.join(', ')}, got ${JSON.stringify(config?.mode)}`);
  }
  if (mode === 'off') return;
  const text = readFileSync(BOOT_SCRIPT, 'utf8');
  ctx.on('webserver/index-inject', (table) => {
    table.push(
      { kind: 'global', name: MODE_GLOBAL, value: mode },
      { kind: 'script', placement: 'body', text },
    );
  });
}
