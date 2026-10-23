import { onTestFinished, vi } from 'vitest';
import { Pacer } from '#lib/server/pacer.js';

/**
 * The sequence's pacing, taking no real time but still moving the clock: each
 * send after the first starts one gap later. Only `Date` is faked, since
 * PGlite's own timers must not move; the pacer's sleep (already instant, see
 * setup.ts) advances the faked clock by the gap it would have waited.
 */
export function virtuallyPaced(): void {
  let clock = Date.now();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(clock);
  const instant = Pacer.sleep;
  Pacer.sleep = async (ms) => {
    clock += ms;
    vi.setSystemTime(clock);
  };
  onTestFinished(() => {
    Pacer.sleep = instant;
    vi.useRealTimers();
  });
}
