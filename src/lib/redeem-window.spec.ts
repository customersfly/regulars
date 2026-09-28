import { describe, expect, it } from 'vitest';
import { REDEEM_WINDOW_MS, countdown, isLive, liveElapsedMs, remainingMs } from './redeem-window';

/**
 * The window's boundary, with explicit timestamps rather than fake timers:
 * the component has no test harness, so the crossing is pinned here.
 */
describe('redeem-window', () => {
  const t0 = 1_700_000_000_000; // any fixed instant; only differences matter

  it('closes at the window’s edge on the action path and the reload path alike', () => {
    // Regression for bc5e9986: the window bounds the staff screen on exit, not only on entry.
    // Action path: latency between the stamp and the response shortens the window, never extends it.
    const action = { clientMs: t0, ageMs: 4_000 };
    expect(isLive(action, t0)).toBe(true);
    expect(isLive(action, t0 + REDEEM_WINDOW_MS - 4_001)).toBe(true);
    expect(isLive(action, t0 + REDEEM_WINDOW_MS - 4_000)).toBe(false);

    // Reload path: a reload nine minutes in is live for the minute left, not a fresh ten.
    const reload = { clientMs: t0, ageMs: 540_000 };
    expect(isLive(reload, t0 + 59_999)).toBe(true);
    expect(isLive(reload, t0 + 60_000)).toBe(false);
  });

  it('never shows for a redemption already outside the window, or for none', () => {
    expect(isLive({ clientMs: t0, ageMs: REDEEM_WINDOW_MS }, t0)).toBe(false);
    expect(isLive(null, t0)).toBe(false);
  });

  it('measures elapsed and remaining time in device time, clamped at zero both ways', () => {
    const anchor = { clientMs: t0, ageMs: 10_000 };
    // A clock adjusted mid-view clamps rather than going negative.
    expect([t0, t0 + 25_000, t0 - 60_000].map((now) => liveElapsedMs(anchor, now))).toEqual([
      10_000, 35_000, 0
    ]);
    expect(
      [t0, t0 + 140_000, t0 + REDEEM_WINDOW_MS].map((now) => remainingMs(anchor, now))
    ).toEqual([590_000, 450_000, 0]);
  });

  it('formats the countdown as m:ss, rounding up to the next second and stopping at zero', () => {
    const rows: [ms: number, shown: string][] = [
      [REDEEM_WINDOW_MS, '10:00'],
      [599_001, '10:00'],
      [599_000, '9:59'],
      [61_000, '1:01'],
      [7_000, '0:07'],
      [1, '0:01'],
      [0, '0:00'],
      [-5_000, '0:00']
    ];
    expect(rows.map(([ms]) => countdown(ms))).toEqual(rows.map((row) => row[1]));
  });
});
