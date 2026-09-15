/**
 * The offer page's staff-facing window as pure functions of numbers, so the
 * boundary is unit-testable. The countdown is what tells a live redemption from
 * a screenshot of an old one; it shows only while the redemption is younger
 * than the window, on entry and exit. An anchor maps a server-sent age onto the
 * device clock, so a skewed phone clock cannot distort the countdown.
 */

export const REDEEM_WINDOW_MS = 10 * 60_000;

export type LiveAnchor = { clientMs: number; ageMs: number };

/** How old the redemption is at `nowMs`, in device time. Never negative. */
export function liveElapsedMs(anchor: LiveAnchor, nowMs: number): number {
  return Math.max(0, anchor.ageMs + (nowMs - anchor.clientMs));
}

/** Whether the staff-facing screen may show at `nowMs`. */
export function isLive(anchor: LiveAnchor | null, nowMs: number): boolean {
  return anchor !== null && liveElapsedMs(anchor, nowMs) < REDEEM_WINDOW_MS;
}

/** What is left of the window at `nowMs`. Never negative. */
export function remainingMs(anchor: LiveAnchor, nowMs: number): number {
  return Math.max(0, REDEEM_WINDOW_MS - liveElapsedMs(anchor, nowMs));
}

/** The countdown, `m:ss`. Rounded up, so it reads "0:00" only as the window closes. */
export function countdown(ms: number): string {
  const s = Math.ceil(Math.max(0, ms) / 1000);
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}
