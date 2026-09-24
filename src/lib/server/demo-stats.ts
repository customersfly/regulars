import { DEMO_BASELINE, demoHistory } from './demo';
import { HISTORY_DAYS, addDays, parseDay, type DayPoint } from '$lib/dashboard/series';
import type { DashboardStats } from '$lib/dashboard/stats';
import type { Redemption } from '$lib/redemption';

/**
 * The demo restaurant's dashboard: its own counted figures (the owner's, from
 * `ownerStats`) with the generated baseline laid over them, so a visitor's
 * signup and taps land on the demo as they would on a real restaurant, on the
 * day they happened. Serves `/demo/dashboard` and the demo's own
 * `/dashboard/{slug}`. The purge keeps everything live at most a week old.
 */

/** The baseline's uses in a mode's terms, by the same rule the live count uses. */
function baselineUsed(mode: Redemption): number {
  if (mode === 'online') return DEMO_BASELINE.offersClicked;
  if (mode === 'in-store') return DEMO_BASELINE.offersRedeemed;
  return DEMO_BASELINE.offersUsed;
}

/** A generated series with the live one added day by day. */
function plus(generated: DayPoint[], live: DayPoint[]): DayPoint[] {
  const byDay = new Map(live.map((p) => [p.day, p.value]));
  return generated.map((p) => ({ ...p, value: p.value + (byDay.get(p.day) ?? 0) }));
}

export function withDemoBaseline(live: DashboardStats): DashboardStats {
  const b = DEMO_BASELINE;
  const issued = b.totalSignups + live.issued;
  const used = baselineUsed(live.redemption) + live.used;
  const generated = demoHistory(live.today);

  return {
    ...live,
    signups: b.totalSignups + live.signups,
    signupsThisWeek: b.signupsThisWeek + live.signupsThisWeek,
    issued,
    clicked: b.offersClicked + live.clicked,
    redeemed: b.offersRedeemed + live.redeemed,
    used,
    rate: issued > 0 ? used / issued : null,
    // Fictional, so no place ID; the review figures come from the baseline.
    hasPlaceId: false,
    reviews: {
      start: b.googleReviewsStart,
      current: b.googleReviewsCurrent,
      rating: 4.6,
      // The first day `demoHistory` generates, which is `HISTORY_DAYS` back.
      since: parseDay(addDays(live.today, -HISTORY_DAYS)).toISOString(),
      updatedAt: new Date().toISOString()
    },
    history: {
      ...generated,
      signups: plus(generated.signups, live.history.signups),
      clicks: plus(generated.clicks, live.history.clicks),
      redemptions: plus(generated.redemptions, live.history.redemptions)
    },
    // No partner codes, so no source table.
    sources: []
  };
}
