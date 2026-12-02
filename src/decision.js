/** Playback decision shared by the Host half (validation) and the page script (skip rules). */

/** Every accepted `config.mode` value. */
export const MODES = ['every', 'daily', 'off'];

/**
 * Decide whether one page load plays.
 * @param mode - `config.mode` as the Host forwarded it; an unknown value plays every time.
 * @param state - `playedThisSession` is the per-window guard, `lastPlayedDate` the saved local date.
 * @param today - Local calendar date as `YYYY-MM-DD`.
 * @returns `play` and whether the first frame should `recordDate`.
 */
export function decide(mode, state, today) {
  const resolved = mode === 'daily' || mode === 'off' ? mode : 'every';
  const skip = { play: false, recordDate: false };
  if (resolved === 'off' || state.playedThisSession) return skip;
  if (resolved === 'daily' && state.lastPlayedDate === today) return skip;
  return { play: true, recordDate: resolved === 'daily' };
}
