/**
 * The offer page's live-confirmation window, shared and framework-free like
 * `sms.ts` and `wall-clock.ts` — pure functions of numbers so the boundary is
 * unit-testable, since the component itself has no test harness.
 *
 * The live "Redeemed N seconds ago" screen exists so staff can tell a fresh
 * redemption from an old one (decisions.md §32). It shows only while the
 * redemption is younger than `LIVE_WINDOW_MS` — on both entry *and* exit: a
 * tab left open past the window drops back to the plain badge, so the
 * privileged panel itself always means "recent", not merely its caption.
 *
 * An anchor maps the redemption instant onto the viewing device's clock:
 * `clientMs` is when this device learned of the redemption, `ageMs` how old
 * the server said it was at that moment. All elapsed time is then computed in
 * device time alone, so a phone clock minutes off the server still ticks from
 * the true age instead of opening stale or freezing at "just now".
 */

export const LIVE_WINDOW_MS = 2 * 60_000;

export type LiveAnchor = { clientMs: number; ageMs: number };

/** How old the redemption is at `nowMs`, in device time. Never negative. */
export function liveElapsedMs(anchor: LiveAnchor, nowMs: number): number {
  return Math.max(0, anchor.ageMs + (nowMs - anchor.clientMs));
}

/** Whether the live confirmation screen may show at `nowMs`. */
export function isLive(anchor: LiveAnchor | null, nowMs: number): boolean {
  return anchor !== null && liveElapsedMs(anchor, nowMs) < LIVE_WINDOW_MS;
}

/** The ticking caption. Input is guaranteed non-negative by `liveElapsedMs`. */
export function ago(sinceMs: number): string {
  const s = Math.floor(sinceMs / 1000);
  if (s < 5) return 'just now';
  if (s < 60) return `${s} seconds ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return m === 1 ? 'a minute ago' : `${m} minutes ago`;
  const h = Math.floor(m / 60);
  return h === 1 ? 'an hour ago' : `${h} hours ago`;
}
