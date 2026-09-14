import { and, eq, inArray, lt, sql } from 'drizzle-orm';
import { db } from './db';
import { customer, rateLimit, restaurant } from './db/schema';
import { ensureSeedTemplate, ensureBirthdayCampaign, ensureWelcomeCampaign } from './offers';
import { addDays, HISTORY_DAYS, parseDay, type DayPoint } from '$lib/dashboard/series';
import type { DashboardHistory } from '$lib/dashboard/stats';

export const DEMO_SLUG = 'trattoria-sole';

// httpOnly cookie holding the visitor's demo offer token; personalizes the
// /demo hub and dashboard. Lifetime matches DEMO_PURGE_DAYS.
export const DEMO_OFFER_COOKIE = 'cf_demo_offer';

// RESERVED_SLUGS moved to $lib/server/validation, next to the slug rules that
// enforce it.

// How long a demo visitor's data lives. Offers never expire any more; this is
// purely the retention window the purge (and the cookie) run on.
export const DEMO_OFFER_DAYS = 7;
const DEMO_PURGE_DAYS = DEMO_OFFER_DAYS + 1;
export const DEMO_COOKIE_MAX_AGE = DEMO_PURGE_DAYS * 86_400;

const DEMO_RESTAURANT = {
  name: 'Trattoria Sole',
  slug: DEMO_SLUG,
  // Fictional restaurant; Eastern is a plausible US default.
  timezone: 'America/New_York',
  // Fictional, so there is nothing real to review — this only has to look
  // plausible in the review-request preview at /demo/messages.
  googleReviewUrl: 'https://maps.google.com/?q=Trattoria+Sole+reviews',
  // A fictional restaurant has no real ordering site, so the demo's tracked
  // links land on our own placeholder page — which is the walkthrough's "this
  // is where your ordering site opens" beat. Relative on purpose: it must work
  // on previews and localhost alike, and redirect() accepts a path.
  orderingUrl: '/demo/ordering',
  // Both doors, so a prospect can try the in-store redemption as well as the
  // tracked click. The upsert below migrates the existing demo row to it.
  redemption: 'both',
  // A demo visitor who replies to a guest email is a prospect, so their reply
  // should reach us rather than a fictional restaurant (functional spec §4).
  contactEmail: 'will@customersfly.com',
  isDemo: true
};

// The demo's welcome offer. Lives on a template reached through the demo's
// welcome campaign, like every other restaurant's — and on both channels,
// because the demo really does text the offer it emails.
const DEMO_WELCOME = {
  description: 'A free tiramisù on your next visit',
  // The demo shows the promo-code feature too: the message carries the tracked
  // ordering link *and* a literal code, exactly what a restaurant whose POS
  // takes codes would send.
  promoCode: 'TIRAMISU',
  channels: 'both'
};

// The demo's second welcome offer, so the walkthrough shows a guest the choice a
// restaurant with a set gives them (decisions.md §52). Code-defined like the
// first and written under a derived id, so a deploy that rewords it reaches the
// demo on its next self-heal. With two offers the welcome text names both and
// leaves the codes to the page (`smsOfferText`); the email carries each code.
const DEMO_WELCOME_SECOND = {
  name: 'Welcome offer 2',
  description: 'A glass of prosecco with your first order',
  promoCode: 'PROSECCO'
};

// The demo's birthday offer, worded distinctly rather than inheriting the
// welcome text the way a provisioned restaurant does — the demo is a restaurant
// that has been running a while, not one just set up.
//
// On a fresh database this row is created with the current defaults, sending on
// both channels. The demo restaurant that **already exists** keeps the draft on
// email it was created with: `ensureCampaign` rewrites neither status nor
// channels on an existing row, and passing `channels` here would half-migrate
// it. Nothing depends on which it is — the demo has no campaigns page, and
// `runBirthdays` skips demo restaurants the way the reminder sequence does.
const DEMO_BIRTHDAY = {
  description: 'A complimentary dessert to celebrate your birthday'
};

export type Restaurant = typeof restaurant.$inferSelect;

let ensured: Promise<Restaurant> | undefined;

/**
 * Idempotently upserts the demo restaurant and the welcome campaign that
 * issues its offers (config lives in code; edits propagate on deploy), and
 * caches the row per worker isolate. Self-heals on a fresh database — which is
 * what makes an empty preview branch work with no seed step.
 */
export function ensureDemoRestaurant(): Promise<Restaurant> {
  ensured ??= db
    .insert(restaurant)
    .values(DEMO_RESTAURANT)
    .onConflictDoUpdate({ target: restaurant.slug, set: DEMO_RESTAURANT })
    .returning()
    .then(async (rows) => {
      const row = rows[0];
      // Chained inside the memoized promise so a caller that awaits the demo
      // restaurant is guaranteed it can already issue offers. The birthday
      // campaign rides along; unlike the welcome campaign nothing depends on
      // it, so it is second and cannot delay the thing that does.
      await ensureWelcomeCampaign(row.id, DEMO_WELCOME);
      await ensureSeedTemplate(row.id, 'welcome', 2, DEMO_WELCOME_SECOND);
      await ensureBirthdayCampaign(row.id, DEMO_BIRTHDAY);
      return row;
    })
    .catch((e) => {
      ensured = undefined;
      throw e;
    });
  return ensured;
}

/**
 * Opportunistic purge, called from demo request handlers in place of a cron:
 * demo customers (and, via cascade, their offers) older than the purge window
 * are deleted. Demo leads are intentionally never purged. Failures are
 * swallowed — a purge hiccup must never break the demo itself.
 */
export async function purgeDemoData(): Promise<void> {
  try {
    await db
      .delete(customer)
      .where(
        and(
          lt(customer.createdAt, sql`now() - make_interval(days => ${DEMO_PURGE_DAYS})`),
          inArray(
            customer.restaurantId,
            db.select({ id: restaurant.id }).from(restaurant).where(eq(restaurant.isDemo, true))
          )
        )
      );
    await db.delete(rateLimit).where(lt(rateLimit.windowStart, sql`now() - interval '2 days'`));
  } catch (e) {
    console.error('demo purge failed', e);
  }
}

// Baseline sample numbers for the demo dashboard. Kept as code constants
// (not DB rows) so the purge can't eat them; the dashboard layers live demo
// activity on top. Values are self-consistent: every signup gets a welcome
// offer, 131 of 214 ordering links were clicked (≈61% — a strong but
// believable click-through for a gift the guest asked for), 27 were redeemed
// at the counter, and 9 guests did both — so 149 offers were used one way or
// the other (≈70%). The demo restaurant has both doors.
export const DEMO_BASELINE = {
  totalSignups: 214,
  signupsThisWeek: 9,
  offersClicked: 131,
  offersRedeemed: 27,
  offersUsed: 149,
  googleReviewsStart: 87,
  googleReviewsCurrent: 114
};

/**
 * The demo dashboard's history, so its charts are drawn by the same components
 * from the same shape as a real restaurant's.
 *
 * Generated rather than seeded as rows, for the reason the baseline above is:
 * the purge deletes demo customers older than a week, so any backdated history
 * in the database would be swept away — and exempting it would put a permanent
 * hole in the one job that keeps demo visitors' data from accumulating.
 *
 * **Every value is derived from its own date**, never from `Math.random()`. A
 * random series would be redrawn on each request, so a prospect watching the
 * page would see the chart reshuffle under them, and two people on a call would
 * be looking at different restaurants. Hashing the day means the series is
 * stable for as long as the day is, and slides forward by exactly one bucket
 * when it turns over.
 */
export function demoHistory(today: string): DashboardHistory {
  // `HISTORY_DAYS + 1`, not `HISTORY_DAYS`: the series must cover
  // `today - HISTORY_DAYS` *inclusive*, because that is the day the 90-day
  // range's previous window opens on. One day short and the demo's review tile
  // loses its percentage on that range while the other three keep theirs.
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
    // A club that has been growing all window: roughly two-thirds the traffic at
    // the start that it has now. This is the line the charts are meant to show.
    const growth = 0.65 + 0.7 * progress;
    // Friday and Saturday carry a restaurant's week, and a dashboard that
    // flattened them would look nothing like the trade it reports on.
    const weekday = parseDay(day).getUTCDay();
    const busy = weekday === 5 || weekday === 6 ? 1.5 : weekday === 0 ? 1.1 : 0.8;

    const joined = Math.round(growth * busy * (0.6 + 1.4 * hashDay(day, 1)));
    signups.push({ day, value: joined });

    // Roughly half to two-thirds of a day's signups use their ordering link —
    // the same click-through the baseline totals describe. Derived from the
    // day's own signups so the two charts tell one story.
    clicks.push({ day, value: Math.round(joined * (0.5 + 0.2 * hashDay(day, 2))) });

    // A smaller share walks in and shows the gift to staff — a fifth to a
    // half of a day's signups, well under the clicks, in the spirit of the
    // baseline's 27 against 131. Saturday always has at least one: every
    // 7-day comparison window holds a Saturday, and a window that sums to
    // zero would leave the redemption tile with no percentage (§16's trap
    // again). Saturday's `joined` is never below one, so this stays under
    // the day's signups.
    const walkedIn = Math.round(joined * (0.2 + 0.3 * hashDay(day, 3)));
    redemptions.push({ day, value: weekday === 6 ? Math.max(1, walkedIn) : walkedIn });

    // One reading a day, climbing from the baseline's starting count to its
    // current one. Monotonic by construction: `round` of a rising line.
    reviews.push({
      day,
      value: DEMO_BASELINE.googleReviewsStart + Math.round(reviewsGained * progress)
    });
  });

  // Null on purpose: the window's own first day is the opening level, so the
  // review chart has a floor without inventing a reading from before it.
  return { signups, clicks, redemptions, reviews, reviewBaseline: null };
}

/**
 * A stable number in [0, 1) for a day and a purpose.
 *
 * FNV-1a over the string, finished with mulberry32's avalanche so neighbouring
 * days do not produce neighbouring values — without it consecutive dates give a
 * visibly rising sawtooth rather than something that reads as trade.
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
