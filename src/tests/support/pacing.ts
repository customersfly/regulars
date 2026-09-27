import { onTestFinished, vi } from 'vitest';
import { SEQUENCE_GAP_MS } from '$lib/server/delivery';

/**
 * Collapses the send loops' pacing sleeps to zero for the rest of the test.
 * Not fake timers: PGlite resolves its own async work on real timers, and
 * freezing them deadlocks it.
 */
export function unpaced(): void {
  const realSetTimeout = globalThis.setTimeout;
  vi.stubGlobal('setTimeout', ((fn: () => void) => realSetTimeout(fn, 0)) as typeof setTimeout);
  onTestFinished(() => {
    vi.unstubAllGlobals();
  });
}

/**
 * The sequence's pacing, taking no real time but still moving the clock: each
 * send after the first starts one `SEQUENCE_GAP_MS` later. Only `Date` is
 * faked, and only sleeps of exactly that gap advance it, since PGlite's own
 * timers must not move the clock.
 */
export function virtuallyPaced(): void {
  const realSetTimeout = globalThis.setTimeout;
  let clock = Date.now();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(clock);
  vi.stubGlobal('setTimeout', ((fn: () => void, ms?: number) => {
    if (ms === SEQUENCE_GAP_MS) {
      clock += ms;
      vi.setSystemTime(clock);
    }
    return realSetTimeout(fn, 0);
  }) as typeof setTimeout);
  onTestFinished(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });
}
