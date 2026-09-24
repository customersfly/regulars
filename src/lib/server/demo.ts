import { and, eq, inArray, isNull, lt, sql } from 'drizzle-orm';
import { db } from './db';
import { customer, demoLead, offer, rateLimit, restaurant } from './db/schema';
import { platformNotifyRecipients } from './email/recipients';
import { sendEmail } from './email/resend';
import { leadNotificationEmail } from './email/templates/lead-notification';
import { toE164 } from './sms/phone';
import { offerItemsJson, parseItems } from './offer-items';
import { upsertSeedOffer, upsertAutomation } from './automations';
import { addDays, HISTORY_DAYS, parseDay, type DayPoint } from '$lib/dashboard/series';
import type { DashboardHistory } from '$lib/dashboard/stats';

export const DEMO_SLUG = 'trattoria-sole';

// httpOnly cookie holding the visitor's demo offer token; lifetime matches DEMO_PURGE_DAYS.
export const DEMO_OFFER_COOKIE = 'cf_demo_offer';

// The retention window the purge and the cookie run on.
export const DEMO_OFFER_DAYS = 7;
const DEMO_PURGE_DAYS = DEMO_OFFER_DAYS + 1;
export const DEMO_COOKIE_MAX_AGE = DEMO_PURGE_DAYS * 86_400;

const DEMO_RESTAURANT = {
  name: 'Trattoria Sole',
  slug: DEMO_SLUG,
  timezone: 'America/New_York',
  // Fictional; only has to look plausible in the review-request preview.
  googleReviewUrl: 'https://maps.google.com/?q=Trattoria+Sole+reviews',
  // Relative on purpose: it must work on previews and localhost alike.
  orderingUrl: '/demo/ordering',
  // Both doors, so a prospect can try the in-store redemption too.
  redemption: 'both',
  // A demo visitor who replies is a prospect, so replies reach us.
  contactEmail: 'will@customersfly.com',
  isDemo: true
};

// On both channels: the demo really does text the offer it emails.
const DEMO_WELCOME = {
  description: 'A free tiramisù on your next visit',
  promoCode: 'TIRAMISU',
  channels: 'both'
};

// A second welcome offer, so the walkthrough shows a real choice. Written under
// a derived id, so a reworded deploy reaches the demo on its next self-heal.
const DEMO_WELCOME_SECOND = {
  name: 'Welcome offer 2',
  description: 'A glass of prosecco with your first order',
  promoCode: 'PROSECCO'
};

// No `channels` here: `upsertAutomation` rewrites neither status nor channels on
// an existing row, and passing it would half-migrate the existing demo.
const DEMO_BIRTHDAY = {
  description: 'A complimentary dessert to celebrate your birthday'
};

export type Restaurant = typeof restaurant.$inferSelect;

let ensured: Promise<Restaurant> | undefined;

/**
 * Idempotently upserts the demo restaurant and its campaigns (config lives in
 * code; edits propagate on deploy), cached per worker isolate. Self-heals on a
 * fresh database, so an empty preview branch needs no seed step.
 */
export function ensureDemoRestaurant(): Promise<Restaurant> {
  ensured ??= db
    .insert(restaurant)
    .values(DEMO_RESTAURANT)
    .onConflictDoUpdate({ target: restaurant.slug, set: DEMO_RESTAURANT })
    .returning()
    .then(async (rows) => {
      const row = rows[0];
      // Chained inside the memoized promise so a caller that awaits the
      // restaurant can already issue offers.
      await upsertAutomation(row.id, 'welcome', DEMO_WELCOME);
      await upsertSeedOffer(row.id, 'welcome', 2, DEMO_WELCOME_SECOND);
      await upsertAutomation(row.id, 'birthday', DEMO_BIRTHDAY);
      return row;
    })
    .catch((e) => {
      ensured = undefined;
      throw e;
    });
  return ensured;
}

/**
 * The visitor's own demo offer, from the `cf_demo_offer` cookie. Scoped to the
 * demo restaurant: the cookie is the visitor's to edit, and a real guest's
 * token must resolve to nothing here. Columns are explicit because
 * `unsubscribeToken` is a credential (see customers.ts).
 */
export async function demoVisitor(restaurantId: string, token: string | undefined) {
  if (!token) return null;
  const [row] = await db
    .select({
      token: offer.token,
      clickedAt: offer.clickedAt,
      redeemedAt: offer.redeemedAt,
      chosenItemId: offer.chosenItemId,
      items: offerItemsJson(),
      name: customer.name,
      unsubscribeToken: customer.unsubscribeToken
    })
    .from(offer)
    .innerJoin(customer, eq(offer.customerId, customer.id))
    .where(and(eq(offer.token, token), eq(offer.restaurantId, restaurantId)))
    .limit(1);
  return row ? { ...row, items: parseItems(row.items) } : null;
}

/**
 * Opportunistic purge, called from demo request handlers in place of a cron.
 * Demo leads are never purged. Failures are swallowed: a purge hiccup must
 * never break the demo itself.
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

// Baseline sample numbers for the demo dashboard. Code constants, not rows, so
// the purge cannot eat them. Self-consistent: 131 of 214 links clicked, 27
// redeemed at the counter, 9 did both, so 149 used.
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

/**
 * Records a demo visitor who asked to be contacted about CustomersFly, and
 * tells us. A request about our product, a different relationship from the
 * demo list, so it is captured even for an address that left that list. Never
 * throws, so it can run on any signup path. The alert is keyed on `notifiedAt`,
 * not row existence, so a lead whose first alert failed is retried.
 */
export async function captureDemoLead(name: string, email: string, phone: string): Promise<void> {
  try {
    // Insert-or-skip on the email unique index; a conflict never backfills the phone.
    const inserted = await db
      .insert(demoLead)
      .values({ name, email, phone: toE164(phone) })
      .onConflictDoNothing({ target: demoLead.email })
      .returning();
    const [row] = inserted.length
      ? inserted
      : await db.select().from(demoLead).where(eq(demoLead.email, email)).limit(1);
    if (!row || row.notifiedAt) return;

    const recipients = platformNotifyRecipients();
    if (recipients.length > 0) {
      const notified = await sendEmail(
        recipients,
        // The stored row's phone, not the form value: on the retry path the row may have none.
        leadNotificationEmail({ name: row.name, email, phone: row.phone, createdAt: row.createdAt })
      );
      if (notified.ok) {
        // Guarded on isNull so a concurrent retry doesn't clobber the stamp.
        await db
          .update(demoLead)
          .set({ notifiedAt: new Date() })
          .where(and(eq(demoLead.id, row.id), isNull(demoLead.notifiedAt)));
      }
    }
  } catch (e) {
    console.error('demo lead capture failed', e);
  }
}
