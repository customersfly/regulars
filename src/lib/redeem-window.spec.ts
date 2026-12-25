import { expect, it } from 'vitest';
import { countdown, isLive, REDEEM_WINDOW_MS, remainingMs } from './redeem-window.ts';

const t0 = 1_700_000_000_000;

it('closes at the window’s edge, counting the age the server sent', () => {
  // Latency between the stamp and the page shortens the window, never extends it.
  const anchor = { clientMs: t0, ageMs: 4_000 };
  expect(isLive(anchor, t0 + REDEEM_WINDOW_MS - 4_001)).toBe(true);
  expect(isLive(anchor, t0 + REDEEM_WINDOW_MS - 4_000)).toBe(false);
  // A reload nine minutes in is live for the minute left, not a fresh ten.
  expect(isLive({ clientMs: t0, ageMs: 540_000 }, t0 + 60_000)).toBe(false);
  expect(isLive(null, t0)).toBe(false);
  // A clock moved back mid-view clamps rather than going past the full window.
  expect(remainingMs({ clientMs: t0, ageMs: 10_000 }, t0 - 60_000)).toBe(REDEEM_WINDOW_MS);
});

it('counts down as m:ss, rounding up and stopping at zero', () => {
  const rows: [number, string][] = [
    [REDEEM_WINDOW_MS, '10:00'],
    [599_000, '9:59'],
    [1, '0:01'],
    [-5_000, '0:00'],
  ];
  expect(rows.map(([ms]) => countdown(ms))).toEqual(rows.map(([, shown]) => shown));
});
