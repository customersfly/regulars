import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  lt,
  sql,
  type AnyColumn,
  type SQL
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { db } from './db';
import { customer, offer, offerItem, partner, restaurant, reviewCountEntry } from './db/schema';
import { automationRow } from './automations';
import { signupSources } from './partners';
import { formatAge, todayInZone } from './time';
import { callWasFirstClick, countUsed, useRate } from './use-rule';
import { HISTORY_DAYS, addDays, parseDay, type DayPoint } from '#lib/dashboard/series.js';
import type { DashboardHistory, DashboardStats } from '#lib/dashboard/stats.js';
import { ACTIVITY_LIMIT, type ActivityItem } from '#lib/dashboard/activity.js';
import type { Redemption } from '#lib/redemption.js';
import { DAY_MS } from '#lib/wall-clock.js';

// Owner results: one restaurant's figures and daily history, its recent
// activity, the demo's sample overlay, and the summary of many restaurants the
// chooser and the admin list show. A day is always a day in the restaurant's
// own zone: grouped by UTC, a late Friday click in New York lands on Saturday.

/** Today in the restaurant's zone, as the `'YYYY-MM-DD'` the series work in. */
export function localToday(timezone: string, now = new Date()): string {
  return todayInZone(now, timezone).date;
}

/** `column` as a local day. The zone may be a column: the summary joins `restaurant.timezone`. */
export const localDay = (column: AnyColumn, timezone: AnyColumn | string) =>
  sql<string>`to_char(${column} at time zone ${timezone}, 'YYYY-MM-DD')`;

/** Where every history fetch begins: `HISTORY_DAYS` with a margin, so no zone clips either end. */
export const historyStart = () => sql`now() - make_interval(days => ${HISTORY_DAYS + 2})`;

// Group and order by the first selected column, the local day. A repeated
// `localDay` binds its zone as a new parameter, which Postgres cannot match.
const BY_DAY = sql`1`;

/** Offers in `scope` stamped at `stamp` since `since`, one point per local day. */
export function offersByDay(
  stamp: typeof offer.clickedAt | typeof offer.redeemedAt,
  timezone: string,
  since: SQL,
  scope: SQL | undefined
) {
  return (
    db
      .select({ day: localDay(stamp, timezone), value: sql<number>`count(*)::int` })
      .from(offer)
      // `isNotNull` is implied by the window; spelled out so the partial index matches.
      .where(and(scope, isNotNull(stamp), gte(stamp, since)))
      .groupBy(BY_DAY)
      .orderBy(BY_DAY)
  );
}

export type StatsRestaurant = Pick<
  typeof restaurant.$inferSelect,
  'id' | 'timezone' | 'googlePlaceId' | 'redemption' | 'isDemo'
>;

/** What the results page shows: counted, or for the demo, counted with its sample baseline laid over. */
export async function dashboardStats(rest: StatsRestaurant): Promise<DashboardStats> {
  const counted = await countedStats(rest);
  return rest.isDemo ? withDemoBaseline(counted) : counted;
}

async function countedStats(rest: StatsRestaurant): Promise<DashboardStats> {
  // The welcome funnel, even with every offer retired. Without a welcome campaign every offer counts.
  const welcomeId = (await automationRow(rest.id, 'welcome'))?.campaignId;
  const offers = and(
    eq(offer.restaurantId, rest.id),
    welcomeId ? eq(offer.campaignId, welcomeId) : undefined
  );
  const readings = eq(reviewCountEntry.restaurantId, rest.id);

  const [[signups], [funnel], [first], [latest], history, sources] = await Promise.all([
    db.select({ total: count() }).from(customer).where(eq(customer.restaurantId, rest.id)),
    db
      .select({
        issued: count(),
        clicked: count(offer.clickedAt),
        called: count(offer.calledAt),
        redeemed: count(offer.redeemedAt),
        used: countUsed(rest.redemption)
      })
      .from(offer)
      .where(offers),
    // Readings are append-only: the oldest is the baseline, the newest the current count.
    db
      .select({ count: reviewCountEntry.count, createdAt: reviewCountEntry.createdAt })
      .from(reviewCountEntry)
      .where(readings)
      .orderBy(asc(reviewCountEntry.createdAt))
      .limit(1),
    db
      .select({
        count: reviewCountEntry.count,
        rating: reviewCountEntry.rating,
        createdAt: reviewCountEntry.createdAt
      })
      .from(reviewCountEntry)
      .where(readings)
      .orderBy(desc(reviewCountEntry.createdAt))
      .limit(1),
    dashboardHistory(rest.id, rest.timezone, offers),
    signupSources({
      restaurantId: rest.id,
      timezone: rest.timezone,
      welcomeCampaignId: welcomeId,
      redemption: rest.redemption
    })
  ]);

  return {
    today: localToday(rest.timezone),
    timezone: rest.timezone,
    redemption: rest.redemption,
    signups: signups.total,
    ...funnel,
    rate: useRate(funnel),
    hasPlaceId: Boolean(rest.googlePlaceId),
    reviews: latest
      ? {
          start: first.count,
          current: latest.count,
          rating: latest.rating,
          since: first.createdAt.toISOString(),
          updatedAt: latest.createdAt.toISOString()
        }
      : null,
    history,
    sources
  };
}

/** One point per local day per measure since `historyStart`; `offers` scopes the charts like the tiles. */
async function dashboardHistory(
  restaurantId: string,
  timezone: string,
  offers: SQL | undefined
): Promise<DashboardHistory> {
  const since = historyStart();
  const readings = eq(reviewCountEntry.restaurantId, restaurantId);

  const [signups, clicks, redemptions, dayReadings, [baseline]] = await Promise.all([
    db
      .select({ day: localDay(customer.createdAt, timezone), value: sql<number>`count(*)::int` })
      .from(customer)
      .where(and(eq(customer.restaurantId, restaurantId), gte(customer.createdAt, since)))
      .groupBy(BY_DAY)
      .orderBy(BY_DAY),
    // `clicked_at` is the first tap only.
    offersByDay(offer.clickedAt, timezone, since, offers),
    offersByDay(offer.redeemedAt, timezone, since, offers),
    // Reduced to the last reading per day below, not `max`: a deleted review lowers the total.
    db
      .select({
        day: localDay(reviewCountEntry.createdAt, timezone),
        value: reviewCountEntry.count
      })
      .from(reviewCountEntry)
      .where(and(readings, gte(reviewCountEntry.createdAt, since)))
      .orderBy(asc(reviewCountEntry.createdAt)),
    db
      .select({ value: reviewCountEntry.count })
      .from(reviewCountEntry)
      .where(and(readings, lt(reviewCountEntry.createdAt, since)))
      .orderBy(desc(reviewCountEntry.createdAt))
      .limit(1)
  ]);

  const lastPerDay = new Map(dayReadings.map((p) => [p.day, p.value]));
  return {
    signups,
    clicks,
    redemptions,
    reviews: [...lastPerDay].map(([day, value]) => ({ day, value })),
    reviewBaseline: baseline?.value ?? null
  };
}

// ---------------------------------------------------------------------------
// Recent activity

const DOOR_TITLES = {
  click: 'Offer link tapped',
  call: 'Called to order',
  redemption: 'Gift shown in store'
} as const;

type Dated = { at: Date; item: ActivityItem };

function dated(at: Date, item: Omit<ActivityItem, 'age'>, now: number): Dated {
  const seconds = Math.max(0, Math.round((now - at.getTime()) / 1000));
  return { at, item: { ...item, age: formatAge(seconds) } };
}

const newestFirst = (items: Dated[]) =>
  items.sort((a, b) => b.at.getTime() - a.at.getTime()).map((entry) => entry.item);

/**
 * The last six real events of one restaurant, whatever the range: signups,
 * first taps, calls, in-store redemptions and review counts that moved. The
 * newest six of the newest six of each kind is the newest six overall.
 */
export async function recentActivity(restaurantId: string): Promise<ActivityItem[]> {
  const referrer = alias(customer, 'referrer');

  const stamped = (
    stamp: typeof offer.clickedAt | typeof offer.calledAt | typeof offer.redeemedAt,
    only?: SQL
  ) =>
    db
      .select({ id: offer.id, at: stamp, name: customer.name, gift: offerItem.description })
      .from(offer)
      .innerJoin(customer, eq(customer.id, offer.customerId))
      .leftJoin(offerItem, eq(offerItem.id, offer.chosenItemId))
      .where(and(eq(offer.restaurantId, restaurantId), isNotNull(stamp), only))
      .orderBy(desc(stamp))
      .limit(ACTIVITY_LIMIT);

  const [signups, clicks, calls, redemptions, readings] = await Promise.all([
    db
      .select({
        id: customer.id,
        name: customer.name,
        at: customer.createdAt,
        partnerName: partner.name,
        referrerName: referrer.name
      })
      .from(customer)
      .leftJoin(partner, eq(partner.id, customer.partnerId))
      .leftJoin(referrer, eq(referrer.id, customer.referredByCustomerId))
      .where(eq(customer.restaurantId, restaurantId))
      .orderBy(desc(customer.createdAt))
      .limit(ACTIVITY_LIMIT),
    // One tap, one row: a call that was the first click is the call's row alone.
    stamped(offer.clickedAt, sql`not ${callWasFirstClick}`),
    stamped(offer.calledAt),
    stamped(offer.redeemedAt),
    // One extra: a reading is news only against the one before it.
    db
      .select({
        id: reviewCountEntry.id,
        at: reviewCountEntry.createdAt,
        count: reviewCountEntry.count
      })
      .from(reviewCountEntry)
      .where(eq(reviewCountEntry.restaurantId, restaurantId))
      .orderBy(desc(reviewCountEntry.createdAt))
      .limit(ACTIVITY_LIMIT + 1)
  ]);

  const now = Date.now();
  const items: Dated[] = [];

  for (const row of signups) {
    // A friend's link, a partner's code or the table card: the only three ways in.
    const detail = row.referrerName
      ? `${row.name}, referred by ${row.referrerName}`
      : `${row.name}, from ${row.partnerName ?? 'the table card'}`;
    const item = {
      id: `signup-${row.id}`,
      kind: 'signup',
      title: 'New VIP signup',
      detail
    } as const;
    items.push(dated(row.at, item, now));
  }

  for (const [kind, rows] of [
    ['click', clicks],
    ['call', calls],
    ['redemption', redemptions]
  ] as const) {
    for (const row of rows) {
      if (!row.at) continue;
      const detail = row.gift ? `${row.gift} · ${row.name}` : row.name;
      items.push(
        dated(row.at, { id: `${kind}-${row.id}`, kind, title: DOOR_TITLES[kind], detail }, now)
      );
    }
  }

  // Only a reading that moved: a scheduled read that found the same number is not news.
  for (let i = 0; i < readings.length - 1; i++) {
    const current = readings[i];
    const before = readings[i + 1];
    if (current.count <= before.count) continue;
    const gained = current.count - before.count;
    const title = gained === 1 ? 'New Google review' : `${gained} new Google reviews`;
    const detail = `Count ${current.count}, up from ${before.count}`;
    items.push(
      dated(current.at, { id: `review-${current.id}`, kind: 'review', title, detail }, now)
    );
  }

  return newestFirst(items).slice(0, ACTIVITY_LIMIT);
}

// ---------------------------------------------------------------------------
// The demo: its counted figures with a generated baseline laid over them, so a
// visitor's signup and taps land on the day they happened. The purge keeps
// everything counted at most a week old.

// Constants, not rows, so the purge cannot eat them. These are the counts from
// before the generated history begins; all time adds every generated day, so no
// range can show more than all time. Chosen so the use rate sits near 70%.
export const DEMO_BASELINE = {
  signupsBefore: 150,
  clickedBefore: 73,
  redeemedBefore: 30,
  googleReviewsStart: 87,
  googleReviewsCurrent: 114,
  googleRating: 4.6
};

const sum = (points: readonly DayPoint[]) => points.reduce((n, p) => n + p.value, 0);

/** The baseline's uses by the same door rule the live count uses. */
function baselineUsed(mode: Redemption, clicked: number, redeemed: number): number {
  if (mode === 'online') return clicked;
  if (mode === 'in-store') return redeemed;
  // A third of the guests at the counter had tapped their link first.
  return clicked + redeemed - Math.round(redeemed / 3);
}

function plus(generated: DayPoint[], live: DayPoint[]): DayPoint[] {
  const byDay = new Map(live.map((p) => [p.day, p.value]));
  return generated.map((p) => ({ ...p, value: p.value + (byDay.get(p.day) ?? 0) }));
}

function withDemoBaseline(live: DashboardStats): DashboardStats {
  const b = DEMO_BASELINE;
  const generated = demoHistory(live.today);
  const signups = b.signupsBefore + sum(generated.signups);
  const clicked = b.clickedBefore + sum(generated.clicks);
  const redeemed = b.redeemedBefore + sum(generated.redemptions);
  const issued = signups + live.issued;
  const used = baselineUsed(live.redemption, clicked, redeemed) + live.used;

  return {
    ...live,
    signups: signups + live.signups,
    issued,
    clicked: clicked + live.clicked,
    redeemed: redeemed + live.redeemed,
    used,
    rate: useRate({ used, issued }),
    hasPlaceId: false,
    reviews: {
      start: b.googleReviewsStart,
      current: b.googleReviewsCurrent,
      rating: b.googleRating,
      since: parseDay(generated.signups[0].day).toISOString(),
      updatedAt: new Date().toISOString()
    },
    history: {
      ...generated,
      signups: plus(generated.signups, live.history.signups),
      clicks: plus(generated.clicks, live.history.clicks),
      redemptions: plus(generated.redemptions, live.history.redemptions)
    },
    sources: []
  };
}

/**
 * `HISTORY_DAYS + 1` generated days, as every history provider owes. Each value
 * derives from its own date, never `Math.random()`, so the charts are stable
 * across requests and viewers. Each day's wobble is its own draw less the day
 * before's, so over a range it cancels and the totals follow the growth: the
 * 30- and 90-day figures always read up, as a growing restaurant's would.
 */
export function demoHistory(today: string): DashboardHistory {
  const last = HISTORY_DAYS;
  const reviewsGained = DEMO_BASELINE.googleReviewsCurrent - DEMO_BASELINE.googleReviewsStart;
  // Null: the window's own first day is the opening level.
  const history: DashboardHistory = {
    signups: [],
    clicks: [],
    redemptions: [],
    reviews: [],
    reviewBaseline: null
  };
  const joinedOf = carried();
  const clicksOf = carried();
  const walkInsOf = carried();

  for (let i = 0; i <= last; i++) {
    const day = addDays(today, i - last);
    const progress = i / last;
    const growth = 0.55 + 0.9 * progress;
    // Friday and Saturday carry a restaurant's week.
    const weekday = parseDay(day).getUTCDay();
    const busy = weekday === 5 || weekday === 6 ? 1.5 : weekday === 0 ? 1.1 : 0.8;

    const expected = 1.3 * growth * busy;
    const wobble = (salt: number) => hashDay(day, salt) - hashDay(addDays(day, -1), salt);

    const joined = joinedOf(expected + 1.2 * wobble(1));
    history.signups.push({ day, value: joined });
    history.clicks.push({ day, value: clicksOf(0.55 * expected + 0.3 * wobble(2), joined) });
    history.redemptions.push({ day, value: walkInsOf(0.3 * expected + 0.2 * wobble(3), joined) });
    history.reviews.push({
      day,
      value: DEMO_BASELINE.googleReviewsStart + Math.round(reviewsGained * progress)
    });
  }
  return history;
}

/**
 * Whole counts for a series of expected ones, each day's rounding carried into
 * the next, so any range's sum stays within one of what was expected. A day
 * never passes `max`; what it could not take moves to the next.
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

const DEMO_SAMPLE_ACTIVITY: ActivityItem[] = [
  {
    id: 'sample-click',
    kind: 'click',
    title: DOOR_TITLES.click,
    detail: 'A free tiramisù on your next visit · Marco',
    age: '2 hours ago'
  },
  {
    id: 'sample-signup-elena',
    kind: 'signup',
    title: 'New VIP signup',
    detail: 'Elena, from the table card',
    age: '5 hours ago'
  },
  {
    id: 'sample-redemption',
    kind: 'redemption',
    title: DOOR_TITLES.redemption,
    detail: 'A glass of prosecco with your first order · Priya',
    age: '1 day ago'
  },
  {
    id: 'sample-review',
    kind: 'review',
    title: 'New Google review',
    detail: `Count ${DEMO_BASELINE.googleReviewsCurrent}, up from ${DEMO_BASELINE.googleReviewsCurrent - 1}`,
    age: '1 day ago'
  },
  {
    id: 'sample-signup-james',
    kind: 'signup',
    title: 'New VIP signup',
    detail: 'James, from the table card',
    age: '2 days ago'
  }
];

/**
 * `/demo/dashboard`'s activity: the visitor's own real events first, then
 * sample entries. Only the visitor's own offer is read: other visitors' names
 * are not theirs to see.
 */
export async function demoActivity(
  restaurantId: string,
  token: string | undefined
): Promise<ActivityItem[]> {
  const [own] = token
    ? await db
        .select({
          joinedAt: customer.createdAt,
          clickedAt: offer.clickedAt,
          calledAt: offer.calledAt,
          calledFirst: callWasFirstClick,
          redeemedAt: offer.redeemedAt,
          gift: offerItem.description
        })
        .from(offer)
        .innerJoin(customer, eq(customer.id, offer.customerId))
        .leftJoin(offerItem, eq(offerItem.id, offer.chosenItemId))
        .where(and(eq(offer.token, token), eq(offer.restaurantId, restaurantId)))
        .limit(1)
    : [];
  if (!own) return DEMO_SAMPLE_ACTIVITY;

  const now = Date.now();
  const detail = "That's you";
  const doorDetail = own.gift ? `${own.gift} · ${detail}` : detail;
  const yours = [
    dated(own.joinedAt, { id: 'you-signup', kind: 'signup', title: 'New VIP signup', detail }, now)
  ];
  for (const [kind, at] of [
    // One tap, one row: a call that was the first click is the call's row alone.
    ['click', own.calledFirst ? null : own.clickedAt],
    ['call', own.calledAt],
    ['redemption', own.redeemedAt]
  ] as const) {
    if (!at) continue;
    yours.push(
      dated(at, { id: `you-${kind}`, kind, title: DOOR_TITLES[kind], detail: doorDetail }, now)
    );
  }
  return [...newestFirst(yours), ...DEMO_SAMPLE_ACTIVITY].slice(0, ACTIVITY_LIMIT);
}

// ---------------------------------------------------------------------------
// The summary of many restaurants: the owner's chooser and the admin list

/** Days in the summary's signup sparkline, today included. */
const SPARK_DAYS = 7;

export interface RestaurantActivity {
  vips: number;
  /** Offers, from any campaign, whose tracked link was clicked at least once. */
  clicks: number;
  /** Seconds since the most recent signup, or null if nobody has signed up. */
  lastSignupAgeSeconds: number | null;
  /** The same age in words, finished here because `formatAge` is server-only. */
  lastSignup: string | null;
  /** Signups per local day for the last `SPARK_DAYS` days, oldest first, zero-filled. */
  signupDays: readonly number[];
}

const ZERO_WEEK: readonly number[] = Object.freeze(Array<number>(SPARK_DAYS).fill(0));

export const EMPTY_ACTIVITY: RestaurantActivity = {
  vips: 0,
  clicks: 0,
  lastSignupAgeSeconds: null,
  lastSignup: null,
  signupDays: ZERO_WEEK
};

/**
 * Signups and link clicks per restaurant, keyed by id: the restaurants `ids`
 * names, or all of them. A restaurant with no guests is absent (callers fall
 * back to `EMPTY_ACTIVITY`). Grouped scans rather than a join, which would fan
 * out per offer. `now` is both the sparkline's cutoff and its local today.
 */
export async function restaurantActivity({
  ids,
  now = new Date()
}: { ids?: readonly string[]; now?: Date } = {}): Promise<Map<string, RestaurantActivity>> {
  const customers = ids ? inArray(customer.restaurantId, [...ids]) : undefined;
  const offers = ids ? inArray(offer.restaurantId, [...ids]) : undefined;
  // Eight UTC days for seven local ones: a zone far ahead of UTC opens its week earlier.
  const sparkSince = new Date(now.getTime() - (SPARK_DAYS + 1) * DAY_MS);

  const [signups, clicks, spark] = await Promise.all([
    db
      .select({
        restaurantId: customer.restaurantId,
        vips: count(),
        lastSignupAgeSeconds: sql<number>`extract(epoch from (now() - max(${customer.createdAt})))::int`
      })
      .from(customer)
      .where(customers)
      .groupBy(customer.restaurantId),
    db
      .select({ restaurantId: offer.restaurantId, clicks: count(offer.clickedAt) })
      .from(offer)
      .where(offers)
      .groupBy(offer.restaurantId),
    // Cut at `now`, not SQL's `now()`: the week is anchored by `localToday(now)`.
    db
      .select({
        day: localDay(customer.createdAt, restaurant.timezone),
        restaurantId: restaurant.id,
        timezone: restaurant.timezone,
        value: sql<number>`count(*)::int`
      })
      .from(customer)
      .innerJoin(restaurant, eq(restaurant.id, customer.restaurantId))
      .where(and(customers, gte(customer.createdAt, sparkSince)))
      .groupBy(BY_DAY, restaurant.id, restaurant.timezone)
  ]);

  const clicksBy = new Map(clicks.map((row) => [row.restaurantId, row.clicks]));
  const daysBy = new Map<string, { timezone: string; days: Map<string, number> }>();
  for (const row of spark) {
    const entry = daysBy.get(row.restaurantId) ?? { timezone: row.timezone, days: new Map() };
    entry.days.set(row.day, row.value);
    daysBy.set(row.restaurantId, entry);
  }

  // Walked through UTC midnights with `addDays`, so a 23-hour local day never skips one.
  const week = (restaurantId: string): readonly number[] => {
    const entry = daysBy.get(restaurantId);
    if (!entry) return ZERO_WEEK;
    const today = localToday(entry.timezone, now);
    return Array.from(
      { length: SPARK_DAYS },
      (_, i) => entry.days.get(addDays(today, i - (SPARK_DAYS - 1))) ?? 0
    );
  };

  return new Map(
    signups.map((row) => [
      row.restaurantId,
      {
        vips: row.vips,
        clicks: clicksBy.get(row.restaurantId) ?? 0,
        lastSignupAgeSeconds: row.lastSignupAgeSeconds,
        lastSignup: formatAge(row.lastSignupAgeSeconds),
        signupDays: week(row.restaurantId)
      }
    ])
  );
}
