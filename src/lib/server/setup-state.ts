import { count, gte, eq, sql } from 'drizzle-orm';
import { db } from './db';
import { customer, offer, restaurant } from './db/schema';
import { BY_DAY, localDay, localToday } from './dashboard-history';
import { formatAge } from './time';
import { addDays } from '$lib/dashboard/series';
import { redeemsOnline, modeOf } from '$lib/redemption';
import { DAY_MS } from '$lib/wall-clock';

/**
 * What is still missing from a restaurant's setup. No `pausedAt` check (a state
 * the admin chose) and no "missing welcome campaign" check: the create route
 * deletes the restaurant if `provisionAutomations` throws, and
 * `repairAutomations` restores a welcome left with every offer retired.
 */

export type SetupCheckKey = 'ordering-url' | 'address' | 'review-link' | 'contact-email' | 'owner';

export interface SetupCheck {
  key: SetupCheckKey;
  /** The check named as the gap: a chip, and the checklist's missing lines. */
  label: string;
  /** The check named as the thing, for surfaces that list settled checks under a tick. */
  have: string;
  /** What silently stops working, for the detail page. */
  consequence: string;
}

export interface SetupInput {
  isDemo: boolean;
  /** The column as stored; an unparseable value is treated as online, the strict reading. */
  redemption: string;
  orderingUrl: string | null;
  address: string | null;
  googleReviewUrl: string | null;
  contactEmail: string | null;
  hasOwner: boolean;
}

/** Every check, with its copy, in the order they are shown. */
export const SETUP_CHECKS: readonly SetupCheck[] = [
  {
    key: 'ordering-url',
    have: 'Ordering site',
    label: 'No ordering site',
    consequence:
      'The online door of every offer link has nowhere to send guests. An online-only restaurant answers 404, and one with both doors shows only "Redeem in store". Welcome messages are still going out.'
  },
  {
    key: 'address',
    have: 'Postal address',
    label: 'No postal address',
    consequence:
      "Guest emails carry CustomersFly's address instead of the restaurant's. CAN-SPAM wants the advertiser's, and for a restaurant's offer that is the restaurant."
  },
  {
    key: 'review-link',
    have: 'Review link',
    label: 'No review link',
    consequence:
      'No review request will ever be sent. The sequence skips the stage silently: no failed row, nothing to retry.'
  },
  {
    key: 'contact-email',
    have: 'Reply-to address',
    label: 'No reply-to address',
    consequence:
      'A guest who replies to an offer reaches nobody. Our sending address does not receive mail.'
  },
  {
    key: 'owner',
    have: 'Owner invited',
    label: 'No owner invited',
    consequence: 'Nobody at the restaurant can see their results.'
  }
];

export type SetupState =
  { kind: 'demo' } | { kind: 'ready' } | { kind: 'gaps'; gaps: SetupCheck[] };

/**
 * The demo gets its own verdict: it deliberately has no owner and no address,
 * so neither "ready" nor a gap list would be true of it.
 */
export function setupGaps(input: SetupInput): SetupState {
  if (input.isDemo) return { kind: 'demo' };

  const missing: Record<SetupCheckKey, boolean> = {
    'ordering-url': redeemsOnline(modeOf(input.redemption)) && !input.orderingUrl,
    address: !input.address,
    'review-link': !input.googleReviewUrl,
    'contact-email': !input.contactEmail,
    owner: !input.hasOwner
  };

  const gaps = SETUP_CHECKS.filter((check) => missing[check.key]);
  return gaps.length === 0 ? { kind: 'ready' } : { kind: 'gaps', gaps };
}

/** Days in the admin list's signup sparkline, today included. */
export const SPARK_DAYS = 7;

// Eight UTC days, not seven: the window is seven local days, and a zone up to
// fourteen hours ahead of UTC opens it more than seven days behind `now()`.
const SPARK_FETCH_DAYS = SPARK_DAYS + 1;

const ZERO_WEEK: readonly number[] = Object.freeze(Array<number>(SPARK_DAYS).fill(0));

export interface RestaurantActivity {
  vips: number;
  /** Offers whose tracked ordering link was clicked at least once. */
  clicks: number;
  /** Seconds since the most recent signup, or null if nobody has ever signed up. Derived in SQL. */
  lastSignupAgeSeconds: number | null;
  /**
   * The same age in words. Finished on the server because `formatAge` is
   * server-only, and the browser would re-derive an instant against its own clock.
   */
  lastSignup: string | null;
  /** Signups per local day for the last `SPARK_DAYS` days, oldest first, zero-filled. */
  signupDays: readonly number[];
}

export const EMPTY_ACTIVITY: RestaurantActivity = {
  vips: 0,
  clicks: 0,
  lastSignupAgeSeconds: null,
  lastSignup: null,
  signupDays: ZERO_WEEK
};

/**
 * Signups and link clicks for every restaurant, keyed by id; a restaurant with
 * no guests is absent (callers fall back to `EMPTY_ACTIVITY`). Two grouped
 * scans rather than a join, which would fan out per offer. `now` is both the
 * sparkline's cutoff and its local "today", so the two cannot disagree.
 */
export async function restaurantActivity(
  now = new Date()
): Promise<Map<string, RestaurantActivity>> {
  const [signups, offers, spark] = await Promise.all([
    db
      .select({
        restaurantId: customer.restaurantId,
        vips: count(),
        lastSignupAgeSeconds: sql<number>`extract(epoch from (now() - max(${customer.createdAt})))::int`
      })
      .from(customer)
      .groupBy(customer.restaurantId),
    db
      .select({ restaurantId: offer.restaurantId, clicks: count(offer.clickedAt) })
      .from(offer)
      .groupBy(offer.restaurantId),

    // Signups per local day, in each restaurant's own zone. The day is selected
    // first because `BY_DAY` groups by ordinal. The cutoff comes from `now`, not
    // SQL's `now()`: the series is anchored app-side by `localToday`, and two
    // clocks on one window would drop or duplicate an end day.
    db
      .select({
        day: localDay(customer.createdAt, restaurant.timezone),
        restaurantId: restaurant.id,
        timezone: restaurant.timezone,
        value: sql<number>`count(*)::int`
      })
      .from(customer)
      .innerJoin(restaurant, eq(restaurant.id, customer.restaurantId))
      .where(gte(customer.createdAt, new Date(now.getTime() - SPARK_FETCH_DAYS * DAY_MS)))
      .groupBy(BY_DAY, restaurant.id, restaurant.timezone)
  ]);

  const clicksBy = new Map(offers.map((row) => [row.restaurantId, row.clicks]));
  const sparkBy = sparklines(spark, now);

  return new Map(
    signups.map((row) => [
      row.restaurantId,
      {
        vips: row.vips,
        clicks: clicksBy.get(row.restaurantId) ?? 0,
        lastSignupAgeSeconds: row.lastSignupAgeSeconds,
        lastSignup: formatAge(row.lastSignupAgeSeconds),
        signupDays: sparkBy.get(row.restaurantId) ?? ZERO_WEEK
      }
    ])
  );
}

/**
 * The grouped day counts, folded into one fixed-length series per restaurant.
 * Days are walked with `addDays` through UTC midnights: a `Date` built from a
 * local zone could land on a 23-hour day and skip one.
 */
function sparklines(
  rows: readonly { day: string; restaurantId: string; timezone: string; value: number }[],
  now: Date
): Map<string, number[]> {
  const byRestaurant = new Map<string, { timezone: string; days: Map<string, number> }>();
  for (const row of rows) {
    let entry = byRestaurant.get(row.restaurantId);
    if (!entry) {
      entry = { timezone: row.timezone, days: new Map() };
      byRestaurant.set(row.restaurantId, entry);
    }
    entry.days.set(row.day, row.value);
  }

  const series = new Map<string, number[]>();
  for (const [restaurantId, entry] of byRestaurant) {
    const today = localToday(entry.timezone, now);
    series.set(
      restaurantId,
      Array.from(
        { length: SPARK_DAYS },
        (_, i) => entry.days.get(addDays(today, i - (SPARK_DAYS - 1))) ?? 0
      )
    );
  }
  return series;
}
