import { describe, expect, it } from 'vitest';
import { LIVE_WINDOW_MS, ago, isLive, liveElapsedMs } from './offer-live';

/**
 * The live window's boundary, exercised with explicit timestamps rather than
 * fake timers: the component has no test harness (the suite runs server-side
 * only), so the crossing itself is pinned here and the component contributes
 * nothing but wiring — a `$derived` over these functions and an interval that
 * stops when `isLive` goes false.
 */
describe('the live confirmation window', () => {
  const t0 = 1_700_000_000_000; // any fixed instant; only differences matter

  it('is live through the whole window on the action path (age zero-ish)', () => {
    // The action returns the server-computed age at response time, so provider
    // latency on the awaited review-request send shortens the remaining
    // window instead of extending it past two minutes.
    const anchor = { clientMs: t0, ageMs: 4_000 };

    expect(isLive(anchor, t0)).toBe(true);
    expect(isLive(anchor, t0 + LIVE_WINDOW_MS - 4_001)).toBe(true);
    expect(isLive(anchor, t0 + LIVE_WINDOW_MS - 4_000)).toBe(false);
  });

  it('crosses the 120-second boundary exactly, on the reload path', () => {
    // A reload 90 seconds after redemption: live for exactly the 30 seconds
    // the redemption has left, not for a fresh two minutes.
    const anchor = { clientMs: t0, ageMs: 90_000 };

    expect(isLive(anchor, t0 + 29_999)).toBe(true);
    expect(isLive(anchor, t0 + 30_000)).toBe(false);
    expect(isLive(anchor, t0 + 3_600_000)).toBe(false);
  });

  it('never shows for a redemption already outside the window', () => {
    expect(isLive({ clientMs: t0, ageMs: LIVE_WINDOW_MS }, t0)).toBe(false);
    expect(isLive(null, t0)).toBe(false);
  });

  it('computes elapsed time in device time alone, clamped at zero', () => {
    const anchor = { clientMs: t0, ageMs: 10_000 };

    expect(liveElapsedMs(anchor, t0)).toBe(10_000);
    expect(liveElapsedMs(anchor, t0 + 25_000)).toBe(35_000);
    // A now earlier than the anchor (clock adjusted mid-view) clamps rather
    // than going negative.
    expect(liveElapsedMs(anchor, t0 - 60_000)).toBe(0);
  });

  it('captions the tick from seconds through hours', () => {
    expect(ago(0)).toBe('just now');
    expect(ago(4_999)).toBe('just now');
    expect(ago(5_000)).toBe('5 seconds ago');
    expect(ago(59_999)).toBe('59 seconds ago');
    expect(ago(60_000)).toBe('a minute ago');
    expect(ago(120_000)).toBe('2 minutes ago');
    expect(ago(3_600_000)).toBe('an hour ago');
    expect(ago(7_200_000)).toBe('2 hours ago');
  });
});
