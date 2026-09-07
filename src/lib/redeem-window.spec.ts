import { describe, expect, it } from 'vitest';
import { REDEEM_WINDOW_MS, countdown, isLive, liveElapsedMs, remainingMs } from './redeem-window';

/**
 * The window's boundary, exercised with explicit timestamps rather than fake
 * timers: the component has no test harness (the suite runs server-side
 * only), so the crossing itself is pinned here and the component contributes
 * nothing but wiring — a `$derived` over these functions and an interval that
 * stops when `isLive` goes false.
 */
describe('the staff-facing window', () => {
  const t0 = 1_700_000_000_000; // any fixed instant; only differences matter

  it('is ten minutes long', () => {
    expect(REDEEM_WINDOW_MS).toBe(600_000);
  });

  it('is live through the whole window on the action path (age near zero)', () => {
    // The action returns the server-computed age at response time, so any
    // latency between the stamp and the response shortens the remaining
    // window instead of extending it past ten minutes.
    const anchor = { clientMs: t0, ageMs: 4_000 };

    expect(isLive(anchor, t0)).toBe(true);
    expect(isLive(anchor, t0 + REDEEM_WINDOW_MS - 4_001)).toBe(true);
    expect(isLive(anchor, t0 + REDEEM_WINDOW_MS - 4_000)).toBe(false);
  });

  it('crosses the boundary exactly, on the reload path', () => {
    // A reload nine minutes after redemption: live for exactly the minute the
    // redemption has left, not for a fresh ten.
    const anchor = { clientMs: t0, ageMs: 540_000 };

    expect(isLive(anchor, t0 + 59_999)).toBe(true);
    expect(isLive(anchor, t0 + 60_000)).toBe(false);
    expect(isLive(anchor, t0 + 3_600_000)).toBe(false);
  });

  it('never shows for a redemption already outside the window', () => {
    expect(isLive({ clientMs: t0, ageMs: REDEEM_WINDOW_MS }, t0)).toBe(false);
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

  it('counts what is left down to zero and no further', () => {
    const anchor = { clientMs: t0, ageMs: 0 };

    expect(remainingMs(anchor, t0)).toBe(REDEEM_WINDOW_MS);
    expect(remainingMs(anchor, t0 + 150_000)).toBe(450_000);
    expect(remainingMs(anchor, t0 + REDEEM_WINDOW_MS)).toBe(0);
    expect(remainingMs(anchor, t0 + REDEEM_WINDOW_MS + 1)).toBe(0);
  });

  it('formats the countdown as m:ss, rounding up to the next second', () => {
    expect(countdown(REDEEM_WINDOW_MS)).toBe('10:00');
    expect(countdown(599_001)).toBe('10:00');
    expect(countdown(599_000)).toBe('9:59');
    expect(countdown(61_000)).toBe('1:01');
    expect(countdown(60_000)).toBe('1:00');
    expect(countdown(7_000)).toBe('0:07');
    expect(countdown(1)).toBe('0:01');
    expect(countdown(0)).toBe('0:00');
    expect(countdown(-5_000)).toBe('0:00');
  });
});
