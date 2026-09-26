import { HISTORY_DAYS, addDays, parseDay, type DayPoint } from '$lib/dashboard/series';
import type { DashboardHistory, DashboardStats } from '$lib/dashboard/stats';
import type { Redemption } from '$lib/redemption';
import { useRate } from './use-rule';

/**
 * The demo restaurant's dashboard: its own counted figures with a generated
 * baseline laid over them, so a visitor's signup and taps land on the demo as
 * they would on a real restaurant, on the day they happened. Serves
 * `/demo/dashboard` and the demo's own `/dashboard/{slug}`. The purge keeps
 * everything live at most a week old.
 */

// Code constants, not rows, so the purge cannot eat them. Self-consistent: 131
// of 214 links clicked, 27 redeemed at the counter, 9 did both, so 149 used.
export const DEMO_BASELINE = {
  totalSignups: 214,
  signupsThisWeek: 9,
  offersClicked: 131,
  offersRedeemed: 27,
  offersUsed: 149,
  googleReviewsStart: 87,
  googleReviewsCurrent: 114,
  googleRating: 4.6
};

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
    rate: useRate({ used, issued }),
    // Fictional, so no place ID; the review figures come from the baseline.
    hasPlaceId: false,
    reviews: {
      start: b.googleReviewsStart,
      current: b.googleReviewsCurrent,
      rating: b.googleRating,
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

/**
 * The demo dashboard's history, in the same shape as a real restaurant's.
 * Generated rather than seeded: the purge would sweep backdated rows. Every
 * value derives from its own date, never `Math.random()`, so the chart is
 * stable across requests and viewers.
 */
export function demoHistory(today: string): DashboardHistory {
  // `HISTORY_DAYS + 1`: the series must cover `today - HISTORY_DAYS` inclusive,
  // or a tile loses its percentage on the longest range.
  const span = HISTORY_DAYS + 1;
  const days = Array.from({ length: span }, (_, i) => addDays(today, -(span - 1 - i)));
  const last = days.length - 1;

  const signups: DayPoint[] = [];
  const clicks: DayPoint[] = [];
  const redemptions: DayPoint[] = [];
  const reviews: DayPoint[] = [];

  const reviewsGained = DEMO_BASELINE.googleReviewsCurrent - DEMO_BASELINE.googleReviewsStart;

  days.forEach((day, i) => {
    const progress = i / last;
    const growth = 0.65 + 0.7 * progress;
    // Friday and Saturday carry a restaurant's week.
    const weekday = parseDay(day).getUTCDay();
    const busy = weekday === 5 || weekday === 6 ? 1.5 : weekday === 0 ? 1.1 : 0.8;

    const joined = Math.round(growth * busy * (0.6 + 1.4 * hashDay(day, 1)));
    signups.push({ day, value: joined });

    // Derived from the day's own signups so the two charts tell one story.
    clicks.push({ day, value: Math.round(joined * (0.5 + 0.2 * hashDay(day, 2))) });

    // Saturday always has at least one: every 7-day comparison window holds a
    // Saturday, and a window summing to zero leaves the tile with no percentage.
    const walkedIn = Math.round(joined * (0.2 + 0.3 * hashDay(day, 3)));
    redemptions.push({ day, value: weekday === 6 ? Math.max(1, walkedIn) : walkedIn });

    // Monotonic by construction: `round` of a rising line.
    reviews.push({
      day,
      value: DEMO_BASELINE.googleReviewsStart + Math.round(reviewsGained * progress)
    });
  });

  // Null on purpose: the window's own first day is the opening level.
  return { signups, clicks, redemptions, reviews, reviewBaseline: null };
}

/**
 * A stable number in [0, 1) for a day and a purpose. FNV-1a finished with
 * mulberry32's avalanche, so neighbouring days do not produce neighbouring values.
 */
function hashDay(key: string, salt: number): number {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 15;
  h = Math.imul(h, 2246822507);
  h ^= h >>> 13;
  h = Math.imul(h, 3266489909);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
