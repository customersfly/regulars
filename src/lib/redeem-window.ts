/**
 * The offer page's staff-facing window, shared and framework-free like
 * `sms.ts` and `wall-clock.ts` — pure functions of numbers so the boundary is
 * unit-testable, since the component itself has no test harness.
 *
 * After the guest taps "Redeem in store" the page shows a screen for staff:
 * the gift, and a countdown from `REDEEM_WINDOW_MS`. It exists so staff can
 * tell a redemption that just happened from a screenshot of an old one — a
 * screenshot shows a frozen number, the live page counts down (decisions.md
 * §50). It shows only while the redemption is younger than the window, on
 * both entry *and* exit: a tab left open past it settles to the plain
 * "Redeemed on" badge, so the privileged screen itself always means "recent",
 * not merely its caption.
 *
 * An anchor maps the redemption instant onto the viewing device's clock:
 * `clientMs` is when this device learned of the redemption, `ageMs` how old
 * the server said it was at that moment. All elapsed time is then computed in
 * device time alone, so a phone clock minutes off the server still counts from
 * the true age instead of opening stale or freezing at ten minutes.
 *
 * Ten minutes rather than the two the old live panel used: this screen is
 * shown at a counter, and a guest who taps at the table before walking up
 * needs longer than a scan-and-confirm did.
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

/**
 * The countdown, `m:ss`. Rounded *up* to the next whole second so the screen
 * opens on "10:00" rather than "9:59" and reaches "0:00" only as the window
 * closes — a display that reads 0:00 while `isLive` is still true would be
 * telling staff the gift had lapsed a tick early.
 */
export function countdown(ms: number): string {
  const s = Math.ceil(Math.max(0, ms) / 1000);
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}
