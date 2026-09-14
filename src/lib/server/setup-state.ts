import { count, gte, eq, sql } from 'drizzle-orm';
import { db } from './db';
import { customer, offer, restaurant } from './db/schema';
import { BY_DAY, localDay, localToday } from './dashboard-history';
import { addDays } from '$lib/dashboard/series';
import { parseRedemption, redeemsOnline } from '$lib/redemption';

/**
 * What is still missing from a restaurant's setup, computed rather than
 * documented.
 *
 * Provisioning is a manual, multi-step process, and three of its fields
 * silently disable a feature when left empty — no error, no failed row,
 * nothing in the admin's way. A written runbook describes the process in
 * general; this says what is outstanding for *this* restaurant, and cannot go
 * stale because nothing about it is written down twice. The rationale for each
 * step lives in docs/provisioning.md.
 *
 * `pausedAt` is deliberately absent: a paused restaurant is in a state the
 * admin chose, already carries its own badge, and is not something to fix.
 *
 * There is deliberately **no "missing welcome campaign" check**, though it
 * looks like the most severe gap of all — a restaurant without one has a
 * broken signup page. It is unreachable: the create route deletes the
 * restaurant row if `ensureWelcomeCampaign` throws, and a welcome left with
 * every offer retired is restored by the settings save (`healEmptyAutomation`).
 * A query for a state the code prevents is noise.
 */

export type SetupCheckKey = 'ordering-url' | 'address' | 'review-link' | 'contact-email' | 'owner';

export interface SetupCheck {
  key: SetupCheckKey;
  /** Terse enough for a table cell. Names the check as the gap it is. */
  label: string;
  /**
   * The same check named as the thing, for the surfaces that list what is
   * settled alongside what is not — "No review link" reads as a failure under
   * a tick. Its own string rather than the label with its "No" trimmed off:
   * these are two sentences about one rule, and trimming one to make the other
   * is how a rule gets a name nobody wrote.
   */
  have: string;
  /** What silently stops working, for the detail page. */
  consequence: string;
}

export interface SetupInput {
  isDemo: boolean;
  /**
   * Decides whether the ordering site is a gap at all: an in-store-only
   * restaurant has no door that lands there. Typed as the column (`string`)
   * rather than `Redemption` so a raw row spreads straight in, as every
   * caller does; an unparseable value is treated as online, the strict
   * reading, since a restaurant with a broken mode should not look ready.
   */
  redemption: string;
  orderingUrl: string | null;
  address: string | null;
  googleReviewUrl: string | null;
  contactEmail: string | null;
  hasOwner: boolean;
}

/**
 * Every check, with its copy, in the order they are shown.
 *
 * Configuration first, provisioning second, because a half-provisioned
 * restaurant is obviously unfinished while a fully-provisioned one with no
 * review link looks complete and quietly isn't. `address` leads: it is the
 * only gap with a legal consequence rather than a functional one.
 *
 * The copy lives here rather than in the template so a rule and the sentence
 * explaining it cannot drift apart.
 */
export const SETUP_CHECKS: readonly SetupCheck[] = [
  {
    key: 'ordering-url',
    have: 'Ordering site',
    label: 'No ordering site',
    consequence:
      'The online door of every offer link has nowhere to send guests — an online-only restaurant answers 404, and one with both doors shows only "Redeem in store". Welcome messages are still going out.'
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
      'No review request will ever be sent. The sequence skips the stage silently — no failed row, nothing to retry.'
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
 * Structurally typed rather than taking the `restaurant` row, following
 * `sending.ts` — the predicate stays importable from anywhere without dragging
 * the schema behind it.
 *
 * The demo restaurant gets its own verdict rather than an empty gap list. The
 * owner check genuinely does not apply to it — it deliberately has none — and
 * its null address is *correct*, since CustomersFly really is the advertiser
 * for a fictional restaurant. But `DEMO_RESTAURANT` sets a review link, an
 * ordering URL and a contact email in code, so "every check is bypassed" would
 * be wrong. Returning `[]` would render as "Ready" and assert the demo is
 * fully provisioned when it has no owner — a confident falsehood, which is
 * worse than the staleness this module exists to avoid.
 */
export function setupGaps(input: SetupInput): SetupState {
  if (input.isDemo) return { kind: 'demo' };

  const missing: Record<SetupCheckKey, boolean> = {
    'ordering-url':
      redeemsOnline(parseRedemption(input.redemption) ?? 'online') && !input.orderingUrl,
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

/**
 * How far back the sparkline's query reaches, in UTC days.
 *
 * Eight, not seven: the window is seven *local* days, and the earliest instant
 * in it — midnight seven days ago in a zone up to fourteen hours ahead of
 * UTC — sits a little over seven and a half days behind `now()`. A seven-day
 * bound would clip the opening day of every restaurant east of Greenwich, and
 * only theirs, which is the kind of wrong that never reproduces where it is
 * looked for.
 */
const SPARK_FETCH_DAYS = SPARK_DAYS + 1;

const ZERO_WEEK: readonly number[] = Object.freeze(Array<number>(SPARK_DAYS).fill(0));

export interface RestaurantActivity {
  vips: number;
  /** Offers whose tracked ordering link was clicked at least once. */
  clicks: number;
  /**
   * Seconds since the most recent signup, or null if nobody has ever signed
   * up. Derived in SQL rather than by comparing a fetched timestamp against
   * the app's clock, for the same reason `jobHealth` does it — the number the
   * page shows and the number the database holds can then never disagree.
   */
  lastSignupAgeSeconds: number | null;
  /**
   * Signups per local day for the last `SPARK_DAYS` days, oldest first and
   * zero-filled, so every restaurant's series is the same length and index `n`
   * means the same distance from today on every card.
   */
  signupDays: readonly number[];
}

export const EMPTY_ACTIVITY: RestaurantActivity = {
  vips: 0,
  clicks: 0,
  lastSignupAgeSeconds: null,
  signupDays: ZERO_WEEK
};

/**
 * Signups and link clicks for every restaurant, keyed by id.
 *
 * Two grouped scans rather than one join: `customer` joined to `offer` fans
 * out per offer, so a guest holding three would be counted three times and the
 * signup total would need `count(distinct)` — slower, and easy to get subtly
 * wrong. Each query hits the leftmost prefix of an index it already has
 * (`customer_restaurant_created_idx`, `offer_restaurant_issued_idx`).
 *
 * Unbounded whole-table scans, deliberately unlike the `inArray`-bounded
 * `offerStats` in customers.ts: that one pages through a single restaurant's
 * guests, this one summarises every restaurant CustomersFly has, which is a
 * number that stays small enough to count in full.
 *
 * A restaurant with no guests is absent from the map rather than present with
 * zeroes — callers fall back to `EMPTY_ACTIVITY`.
 *
 * Walking the signup rows alone is complete, and does not need a pass to pick
 * up restaurants that hold offers but no guests: `offer.customerId` is NOT NULL
 * and cascades on delete, so an offer cannot outlive the guest who holds it.
 * Even the demo purge, which deletes guests wholesale, takes their offers with
 * them. A reconciling second loop would be unreachable.
 */
/**
 * `now` is the clock the sparkline's window is cut from — both its cutoff and
 * the local "today" it ends on, so the two cannot disagree. Defaulted rather
 * than required: no caller has a reason to pass one except a test pinning a
 * timezone boundary, which is a thing no clock-free assertion can reach.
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
      .select({
        restaurantId: offer.restaurantId,
        clicks: sql<number>`count(*) filter (where ${offer.clickedAt} is not null)`
      })
      .from(offer)
      .groupBy(offer.restaurantId),

    // Signups per local day for the sparkline on each card. Joined to
    // `restaurant` for one thing only: the zone each day is counted in. A
    // single `to_char(… at time zone …)` for the whole list — the same
    // expression one restaurant's history buckets by — rather than a query per
    // restaurant or, worse, a UTC day that would split every restaurant's
    // Friday night in half.
    //
    // The day is selected first because `BY_DAY` groups by ordinal; see its
    // doc comment for why the expression cannot simply be repeated. The other
    // two are named explicitly rather than leaning on functional dependency,
    // which Postgres only infers from a grouped primary key.
    //
    // The cutoff is computed from `now` rather than from SQL's own `now()`,
    // and this is the one place in this module that prefers the app's clock:
    // the series is *anchored* app-side, by `localToday(zone, now)` deciding
    // which day is the last slot. A bound taken from the database's clock and
    // an anchor taken from the app's would be two clocks describing one
    // window, and any skew between them would drop or duplicate an end day.
    // `lastSignupAgeSeconds` above stays with SQL for the opposite reason —
    // it *reports* a duration, so it must agree with the row it came from.
    //
    // This is the one scan here with a bound on it, and it keeps company with
    // two that have none: an eight-day slice of `customer` is the cheapest
    // query in this function, not an addition to its cost.
    db
      .select({
        day: localDay(customer.createdAt, restaurant.timezone),
        restaurantId: restaurant.id,
        timezone: restaurant.timezone,
        value: sql<number>`count(*)::int`
      })
      .from(customer)
      .innerJoin(restaurant, eq(restaurant.id, customer.restaurantId))
      .where(gte(customer.createdAt, new Date(now.getTime() - SPARK_FETCH_DAYS * 86_400_000)))
      .groupBy(BY_DAY, restaurant.id, restaurant.timezone)
  ]);

  const clicksBy = new Map(offers.map((row) => [row.restaurantId, Number(row.clicks)]));
  const sparkBy = sparklines(spark, now);

  return new Map(
    signups.map((row) => [
      row.restaurantId,
      {
        vips: Number(row.vips),
        clicks: clicksBy.get(row.restaurantId) ?? 0,
        lastSignupAgeSeconds: Number(row.lastSignupAgeSeconds),
        // A restaurant absent from the sparkline query has had no signup this
        // week, which is a week of zeroes rather than a missing series — the
        // card draws that flat along the floor and says so in words.
        signupDays: sparkBy.get(row.restaurantId) ?? ZERO_WEEK
      }
    ])
  );
}

/**
 * The grouped day counts, folded into one fixed-length series per restaurant.
 *
 * Zero-filling happens here rather than in SQL — a `generate_series` per
 * restaurant zone would be a second place that decides what "the last seven
 * days" means, and this one is already the place that decides it, since
 * `localToday` answers "what day is it there" for the query's own zone column.
 *
 * Days come back as `'YYYY-MM-DD'` strings and are walked with `addDays`, which
 * steps through UTC midnights: a `Date` built from a local zone could land on a
 * 23-hour day and skip one.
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
    entry.days.set(row.day, Number(row.value));
  }

  const series = new Map<string, number[]>();
  for (const [restaurantId, entry] of byRestaurant) {
    const today = localToday(entry.timezone, now);
    series.set(
      restaurantId,
      // Oldest first, today last — the direction every chart in the app reads.
      Array.from(
        { length: SPARK_DAYS },
        (_, i) => entry.days.get(addDays(today, i - (SPARK_DAYS - 1))) ?? 0
      )
    );
  }
  return series;
}
