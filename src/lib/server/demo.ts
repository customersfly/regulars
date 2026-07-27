import { and, eq, inArray, lt, sql } from 'drizzle-orm';
import { db } from './db';
import { customer, rateLimit, restaurant } from './db/schema';
import { ensureWelcomeCampaign } from './offers';

export const DEMO_SLUG = 'trattoria-sole';

// httpOnly cookie holding the visitor's demo offer token; personalizes the
// /demo hub and dashboard. Lifetime matches DEMO_PURGE_DAYS.
export const DEMO_OFFER_COOKIE = 'cf_demo_offer';

// RESERVED_SLUGS moved to $lib/server/validation, next to the slug rules that
// enforce it.

// Demo offer validity. End-of-day expiry can push an offer up to ~24h past
// createdAt + DEMO_OFFER_DAYS, so the purge (and cookie) run one day later to
// avoid deleting an offer before its stated expiry.
export const DEMO_OFFER_DAYS = 7;
const DEMO_PURGE_DAYS = DEMO_OFFER_DAYS + 1;
export const DEMO_COOKIE_MAX_AGE = DEMO_PURGE_DAYS * 86_400;

const DEMO_RESTAURANT = {
  name: 'Trattoria Sole',
  slug: DEMO_SLUG,
  // Matches the landing-page vignette: Trattoria Sole, SOL-XXXXXX, free tiramisù
  codePrefix: 'SOL',
  offerExpiryDays: DEMO_OFFER_DAYS,
  avgCheckCents: 6200,
  // Fictional restaurant; Eastern is a plausible US default.
  timezone: 'America/New_York',
  // Fictional, so there is nothing real to review — this only has to look
  // plausible in the review-request preview at /demo/messages.
  googleReviewUrl: 'https://maps.google.com/?q=Trattoria+Sole+reviews',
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
  expiryDays: DEMO_OFFER_DAYS,
  channels: 'both'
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
      // restaurant is guaranteed it can already issue offers.
      await ensureWelcomeCampaign(row.id, DEMO_WELCOME);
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
// activity on top. Values are self-consistent: 118 of 214 signups redeemed
// (55%), 56 of those with a recorded check.
export const DEMO_BASELINE = {
  totalSignups: 214,
  signupsThisWeek: 9,
  welcomeEmailsSent: 209,
  offersRedeemed: 118,
  checksRecorded: 56,
  recordedRevenueCents: 348_700,
  reviewRequestsSent: 112,
  reviewLinkClicks: 41,
  googleReviewsStart: 87,
  googleReviewsCurrent: 114
};
