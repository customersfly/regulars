import { and, asc, count, desc, eq, isNotNull, sql, type AnyColumn } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { addDays, HISTORY_DAYS, type DayPoint } from '#lib/dashboard/series.js';
import {
  ACTIVITY_LIMIT,
  type ActivityItem,
  type DashboardHistory,
  type DashboardStats,
  type SourceStats,
} from '#lib/dashboard/stats.js';
import type { SessionUser } from '#lib/server/auth.js';
import { db } from '#lib/server/db/index.js';
import {
  campaign,
  customer,
  offer,
  offerItem,
  partner,
  restaurant,
  restaurantMember,
  user,
  reviewCountEntry,
  type Restaurant,
} from '#lib/server/db/schema.js';
import { listPartners } from '#lib/server/partners.js';
import { formatAge, todayInZone } from '#lib/server/time.js';
import { countUsed, useRate } from '#lib/server/use-rule.js';

/**
 * The owner's Results: one restaurant's all-time figures, its daily history and its recent
 * activity, all counted from rows. A day is the restaurant's own: grouped by UTC, a late
 * Friday click in New York would land on Saturday. The demo's sample figures are laid over
 * this shape elsewhere.
 */

export type {
  ActivityItem,
  DashboardHistory,
  DashboardStats,
  ReviewSummary,
  SourceStats,
} from '#lib/dashboard/stats.js';

export type StatsRestaurant = Pick<Restaurant, 'id' | 'timezone' | 'redemption' | 'googlePlaceId'>;

/**
 * A column as a `YYYY-MM-DD` day in `zone`. Each use binds the zone as a new parameter, which
 * Postgres cannot match between the select list and `group by`, so queries group by position.
 */
const localDay = (column: AnyColumn, zone: string) =>
  sql<string>`to_char(${column} at time zone ${zone}, 'YYYY-MM-DD')`;

// A margin of two days, so no zone clips either end of the history.
const historyStart = () => sql`now() - make_interval(days => ${HISTORY_DAYS + 2})`;

const welcomeOnly = () => and(eq(campaign.id, offer.campaignId), eq(campaign.type, 'welcome'));

/** Everything the Results page draws for one restaurant, its queries started together. */
export async function dashboardStats(r: StatsRestaurant): Promise<DashboardStats> {
  const today = todayInZone(new Date(), r.timezone).date;
  const [[funnel], [signups], flows, readings, sources] = await Promise.all([
    db()
      .select({
        issued: count(offer.id),
        clicked: count(offer.clickedAt),
        called: count(offer.calledAt),
        redeemed: count(offer.redeemedAt),
        used: countUsed(r.redemption),
      })
      .from(offer)
      .innerJoin(campaign, welcomeOnly())
      .where(eq(offer.restaurantId, r.id)),
    db().select({ total: count() }).from(customer).where(eq(customer.restaurantId, r.id)),
    dailyFlows(r),
    db()
      .select({
        day: localDay(reviewCountEntry.createdAt, r.timezone),
        count: reviewCountEntry.count,
        rating: reviewCountEntry.rating,
        at: reviewCountEntry.createdAt,
      })
      .from(reviewCountEntry)
      .where(eq(reviewCountEntry.restaurantId, r.id))
      .orderBy(asc(reviewCountEntry.createdAt)),
    signupSources(r),
  ]);

  // Readings are append-only and few (one a day): the first is the baseline, the last is now.
  const opens = addDays(today, -HISTORY_DAYS);
  const lastPerDay = new Map<string, number>();
  let reviewBaseline: number | null = null;
  for (const reading of readings) {
    if (reading.day < opens) reviewBaseline = reading.count;
    else lastPerDay.set(reading.day, reading.count);
  }
  const [first, latest] = [readings[0], readings.at(-1)];

  return {
    today,
    timezone: r.timezone,
    redemption: r.redemption,
    signups: signups.total,
    ...funnel,
    rate: useRate(funnel),
    reviews:
      first && latest
        ? {
            start: first.count,
            current: latest.count,
            rating: latest.rating,
            since: first.at,
            updatedAt: latest.at,
          }
        : null,
    hasPlaceId: Boolean(r.googlePlaceId),
    history: {
      ...flows,
      reviews: [...lastPerDay].map(([day, value]) => ({ day, value })),
      reviewBaseline,
    },
    sources,
  };
}

/** Signups, first clicks and in-store redemptions of the welcome offer, per local day. */
async function dailyFlows(
  r: StatsRestaurant,
): Promise<Pick<DashboardHistory, 'signups' | 'clicks' | 'redemptions'>> {
  const since = historyStart();
  const rows = await db().execute<{ series: string; day: string; value: number }>(
    sql`select 'signups' as series, ${localDay(customer.createdAt, r.timezone)} as day, count(*)::int as value
      from ${customer}
      where ${customer.restaurantId} = ${r.id} and ${customer.createdAt} >= ${since}
      group by 2
    union all
    select 'clicks', ${localDay(offer.clickedAt, r.timezone)}, count(*)::int
      from ${offer} join ${campaign} on ${welcomeOnly()}
      where ${offer.restaurantId} = ${r.id} and ${offer.clickedAt} >= ${since}
      group by 2
    union all
    select 'redemptions', ${localDay(offer.redeemedAt, r.timezone)}, count(*)::int
      from ${offer} join ${campaign} on ${welcomeOnly()}
      where ${offer.restaurantId} = ${r.id} and ${offer.redeemedAt} >= ${since}
      group by 2
    order by 2`,
    'objects',
  );
  const series = {
    signups: [] as DayPoint[],
    clicks: [] as DayPoint[],
    redemptions: [] as DayPoint[],
  };
  for (const row of rows) {
    series[row.series as keyof typeof series].push({ day: row.day, value: Number(row.value) });
  }
  return series;
}

/**
 * Signups and welcome uses per source and local signup day. Empty unless the restaurant has a
 * partner code or a referred signup: one source is not a breakdown. Which rows the selected
 * range shows is `sourceRows`' call (`#lib/dashboard/sources`).
 */
async function signupSources(r: StatsRestaurant): Promise<SourceStats[]> {
  // A referral beats a partner code, so at most one of the two is set.
  const kind = sql<SourceStats['kind']>`case
    when ${customer.referredByCustomerId} is not null then 'referral'
    when ${customer.partnerId} is not null then 'partner'
    else 'direct' end`;
  const [partners, rows] = await Promise.all([
    listPartners(r.id),
    db()
      .select({
        day: localDay(customer.createdAt, r.timezone),
        kind,
        partnerId: customer.partnerId,
        signups: sql<number>`count(distinct ${customer.id})::int`,
        used: countUsed(r.redemption),
      })
      .from(customer)
      .leftJoin(
        campaign,
        and(eq(campaign.restaurantId, customer.restaurantId), eq(campaign.type, 'welcome')),
      )
      .leftJoin(offer, and(eq(offer.customerId, customer.id), eq(offer.campaignId, campaign.id)))
      .where(and(eq(customer.restaurantId, r.id), sql`${customer.createdAt} >= ${historyStart()}`))
      .groupBy(sql`1, 2, 3`)
      .orderBy(sql`1`),
  ]);

  const series = new Map<string, Pick<SourceStats, 'signups' | 'used'>>();
  for (const row of rows) {
    const key = row.kind === 'partner' ? row.partnerId! : row.kind;
    const entry = series.get(key) ?? { signups: [], used: [] };
    entry.signups.push({ day: row.day, value: row.signups });
    entry.used.push({ day: row.day, value: row.used });
    series.set(key, entry);
  }
  const of = (key: string) => series.get(key) ?? { signups: [], used: [] };
  if (partners.length === 0 && !series.has('referral')) return [];
  return [
    { id: null, kind: 'direct', name: 'Your own code', retired: false, ...of('direct') },
    ...(series.has('referral')
      ? [
          {
            id: 'referral',
            kind: 'referral',
            name: 'Friends’ links',
            retired: false,
            ...of('referral'),
          } as const,
        ]
      : []),
    ...partners.map((p) => ({
      id: p.id,
      kind: 'partner' as const,
      name: p.name,
      retired: p.retiredAt !== null,
      ...of(p.id),
    })),
  ];
}

const DOOR_TITLES = {
  click: 'Offer link tapped',
  call: 'Called to order',
  redemption: 'Gift shown in store',
} as const;

/**
 * The last six real events, whatever the range: signups with their source, offer links tapped
 * (or a call, when the first tap was one), gifts shown in store, and review counts that moved.
 * The newest six of each kind hold the newest six overall.
 */
export async function recentActivity(
  restaurantId: string,
  now = new Date(),
): Promise<ActivityItem[]> {
  const referrer = alias(customer, 'referrer');
  const doors = (stamp: typeof offer.clickedAt | typeof offer.redeemedAt) =>
    db()
      .select({
        id: offer.id,
        at: stamp,
        clickedAt: offer.clickedAt,
        calledAt: offer.calledAt,
        name: customer.name,
        gift: offerItem.description,
      })
      .from(offer)
      .innerJoin(customer, eq(customer.id, offer.customerId))
      .leftJoin(offerItem, eq(offerItem.id, offer.chosenItemId))
      .where(and(eq(offer.restaurantId, restaurantId), isNotNull(stamp)))
      .orderBy(desc(stamp))
      .limit(ACTIVITY_LIMIT);

  const [signups, clicks, redemptions, readings] = await Promise.all([
    db()
      .select({
        id: customer.id,
        at: customer.createdAt,
        name: customer.name,
        partner: partner.name,
        referrer: referrer.name,
      })
      .from(customer)
      .leftJoin(partner, eq(partner.id, customer.partnerId))
      .leftJoin(referrer, eq(referrer.id, customer.referredByCustomerId))
      .where(eq(customer.restaurantId, restaurantId))
      .orderBy(desc(customer.createdAt))
      .limit(ACTIVITY_LIMIT),
    doors(offer.clickedAt),
    doors(offer.redeemedAt),
    // One extra: a reading is news only against the one before it.
    db()
      .select({
        id: reviewCountEntry.id,
        at: reviewCountEntry.createdAt,
        count: reviewCountEntry.count,
      })
      .from(reviewCountEntry)
      .where(eq(reviewCountEntry.restaurantId, restaurantId))
      .orderBy(desc(reviewCountEntry.createdAt))
      .limit(ACTIVITY_LIMIT + 1),
  ]);

  const events: (Omit<ActivityItem, 'age'> & { at: Date })[] = [];
  for (const s of signups) {
    const from = s.referrer ? `referred by ${s.referrer}` : `from ${s.partner ?? 'the table card'}`;
    events.push({
      id: `signup-${s.id}`,
      kind: 'signup',
      title: 'New VIP signup',
      detail: `${s.name}, ${from}`,
      at: s.at,
    });
  }
  for (const [door, rows] of [
    ['click', clicks],
    ['redemption', redemptions],
  ] as const) {
    for (const row of rows) {
      // A call writes the click too; when it was the first tap the row is the call.
      const kind =
        door === 'click' && row.calledAt?.getTime() === row.clickedAt?.getTime() ? 'call' : door;
      const detail = row.gift ? `${row.gift} · ${row.name}` : row.name;
      events.push({ id: `${door}-${row.id}`, kind, title: DOOR_TITLES[kind], detail, at: row.at! });
    }
  }
  for (const [i, reading] of readings.slice(0, -1).entries()) {
    const before = readings[i + 1].count;
    if (reading.count <= before) continue;
    const gained = reading.count - before;
    events.push({
      id: `review-${reading.id}`,
      kind: 'review',
      title: gained === 1 ? 'New Google review' : `${gained} new Google reviews`,
      detail: `Count ${reading.count}, up from ${before}`,
      at: reading.at,
    });
  }

  return events
    .sort((a, b) => b.at.getTime() - a.at.getTime())
    .slice(0, ACTIVITY_LIMIT)
    .map(({ at, ...item }) => ({
      ...item,
      age: formatAge(Math.max(0, Math.round((now.getTime() - at.getTime()) / 1000))),
    }));
}

/** The restaurants a user reaches, by name: an admin's every one, an owner's memberships. */
export async function reachableRestaurants(
  user: SessionUser,
): Promise<Pick<Restaurant, 'id' | 'name' | 'slug'>[]> {
  const columns = { id: restaurant.id, name: restaurant.name, slug: restaurant.slug };
  if (user.role === 'admin') {
    return db().select(columns).from(restaurant).orderBy(asc(restaurant.name));
  }
  return db()
    .select(columns)
    .from(restaurantMember)
    .innerJoin(restaurant, eq(restaurant.id, restaurantMember.restaurantId))
    .where(eq(restaurantMember.userId, user.id))
    .orderBy(asc(restaurant.name));
}

/**
 * Where an account lands after signing in with nowhere else asked for: an admin's console, an
 * owner's dashboards. By address, since the session it just started is not on this request.
 */
export async function homeFor(email: string): Promise<'/admin' | '/dashboard'> {
  const [row] = await db()
    .select({ role: user.role })
    .from(user)
    .where(eq(user.email, email.toLowerCase()))
    .limit(1);
  return row?.role === 'admin' ? '/admin' : '/dashboard';
}

/** Whether anyone has signed up yet: before then, Results is the first-run block. */
export async function hasSignups(restaurantId: string): Promise<boolean> {
  const [row] = await db()
    .select({ id: customer.id })
    .from(customer)
    .where(eq(customer.restaurantId, restaurantId))
    .limit(1);
  return row !== undefined;
}
