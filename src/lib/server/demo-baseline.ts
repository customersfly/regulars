import { addDays, HISTORY_DAYS, parseDay, type DayPoint } from '#lib/dashboard/series.js';
import type { ActivityItem, DashboardStats } from '#lib/dashboard/stats.js';
import type { Redemption } from '#lib/redemption.js';
import { useRate } from '#lib/server/use-rule.js';

/**
 * The demo dashboard's sample history: constants and arithmetic, never rows, so the purge
 * cannot eat it and every visitor sees the same months. The demo's real rows (the visitors')
 * are added on top on the day they happened, which is how a visitor's own signup and tap move
 * the figures. By construction a day's clicks never exceed its signups and its in-store
 * redemptions come only from guests who did not click, so uses never exceed offers.
 */

/** Counts from before the generated days begin. Clicks plus redemptions stay under signups. */
const BEFORE = { signups: 150, clicks: 70, redemptions: 30 };
const REVIEWS = { start: 87, current: 114, rating: 4.6 };

interface Sample {
  signups: DayPoint[];
  clicks: DayPoint[];
  redemptions: DayPoint[];
  reviews: DayPoint[];
}

/**
 * `HISTORY_DAYS + 1` days ending `today`. Each value derives from its date, never a random
 * draw, so the charts hold still across requests. Each day's wobble is its draw less the day
 * before's, so over a range it cancels and the totals follow the growth.
 */
export function sampleHistory(today: string): Sample {
  const sample: Sample = { signups: [], clicks: [], redemptions: [], reviews: [] };
  const joinedOf = carried();
  const clicksOf = carried();
  const walkInsOf = carried();
  for (let i = 0; i <= HISTORY_DAYS; i++) {
    const day = addDays(today, i - HISTORY_DAYS);
    const progress = i / HISTORY_DAYS;
    // Friday and Saturday carry a restaurant's week.
    const weekday = parseDay(day).getUTCDay();
    const busy = weekday === 5 || weekday === 6 ? 1.5 : weekday === 0 ? 1.1 : 0.8;
    const expected = 1.3 * (0.55 + 0.9 * progress) * busy;
    const wobble = (salt: number) => hashDay(day, salt) - hashDay(addDays(day, -1), salt);

    const joined = joinedOf(expected + 1.2 * wobble(1));
    const clicked = clicksOf(0.5 * expected + 0.3 * wobble(2), joined);
    const walkedIn = walkInsOf(0.25 * expected + 0.2 * wobble(3), joined - clicked);
    sample.signups.push({ day, value: joined });
    sample.clicks.push({ day, value: clicked });
    sample.redemptions.push({ day, value: walkedIn });
    sample.reviews.push({
      day,
      value: REVIEWS.start + Math.floor((REVIEWS.current - REVIEWS.start) * progress),
    });
  }
  return sample;
}

const sum = (points: readonly DayPoint[]) => points.reduce((n, p) => n + p.value, 0);

/** Uses by the restaurant's door rule; the sample's two doors never share a guest. */
function usedBy(mode: Redemption, clicks: number, redemptions: number): number {
  return mode === 'online' ? clicks : mode === 'in-store' ? redemptions : clicks + redemptions;
}

function plus(sample: DayPoint[], live: DayPoint[]): DayPoint[] {
  const byDay = new Map(live.map((p) => [p.day, p.value]));
  return sample.map((p) => ({ ...p, value: p.value + (byDay.get(p.day) ?? 0) }));
}

/** The demo restaurant's counted figures with the sample laid under them. */
export function withSample(live: DashboardStats): DashboardStats {
  const sample = sampleHistory(live.today);
  const signups = BEFORE.signups + sum(sample.signups);
  const clicked = BEFORE.clicks + sum(sample.clicks);
  const redeemed = BEFORE.redemptions + sum(sample.redemptions);
  // Every sample guest was issued a welcome offer when they joined.
  const issued = signups + live.issued;
  const used = usedBy(live.redemption, clicked, redeemed) + live.used;
  const since = parseDay(sample.signups[0].day);
  return {
    ...live,
    signups: signups + live.signups,
    issued,
    clicked: clicked + live.clicked,
    redeemed: redeemed + live.redeemed,
    used,
    rate: useRate({ used, issued }),
    reviews: {
      start: REVIEWS.start,
      current: REVIEWS.current,
      rating: REVIEWS.rating,
      since,
      updatedAt: parseDay(live.today),
    },
    hasPlaceId: true,
    history: {
      signups: plus(sample.signups, live.history.signups),
      clicks: plus(sample.clicks, live.history.clicks),
      redemptions: plus(sample.redemptions, live.history.redemptions),
      reviews: sample.reviews,
      reviewBaseline: REVIEWS.start,
    },
    sources: [],
  };
}

/** What the activity list shows under the visitor's own events: other visitors are not theirs to see. */
export const SAMPLE_ACTIVITY: readonly ActivityItem[] = [
  {
    id: 'sample-click',
    kind: 'click',
    title: 'Offer link tapped',
    detail: 'A free tiramisù on your next visit · Marco',
    age: '2 hours ago',
  },
  {
    id: 'sample-signup-elena',
    kind: 'signup',
    title: 'New VIP signup',
    detail: 'Elena, from the table card',
    age: '5 hours ago',
  },
  {
    id: 'sample-redemption',
    kind: 'redemption',
    title: 'Gift shown in store',
    detail: 'A glass of prosecco with your first order · Priya',
    age: '1 day ago',
  },
  {
    id: 'sample-review',
    kind: 'review',
    title: 'New Google review',
    detail: `Count ${REVIEWS.current}, up from ${REVIEWS.current - 1}`,
    age: '1 day ago',
  },
  {
    id: 'sample-signup-james',
    kind: 'signup',
    title: 'New VIP signup',
    detail: 'James, from the table card',
    age: '2 days ago',
  },
];

/**
 * Whole counts for a series of expected ones, each day's rounding carried into the next, so a
 * range's sum stays within one of what was expected. A day never passes `max`.
 */
function carried() {
  let owed = 0;
  return (expected: number, max = Infinity) => {
    owed += expected;
    const count = Math.min(max, Math.max(0, Math.round(owed)));
    owed -= count;
    return count;
  };
}

/** A stable number in [0, 1) for a day and a purpose: FNV-1a with mulberry32's avalanche. */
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
