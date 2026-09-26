import { onTestFinished, vi } from 'vitest';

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
