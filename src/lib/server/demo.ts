import type { Cookies } from '@sveltejs/kit';
import { and, eq, inArray, isNull, lt, sql } from 'drizzle-orm';
import { db } from './db';
import { customer, demoLead, offer, rateLimit, restaurant, type Restaurant } from './db/schema';
import { platformNotifyRecipients } from './email/recipients';
import { sendEmail } from './email/resend';
import { leadNotificationEmail } from './email/templates/lead-notification';
import { toE164 } from './sms/phone';
import { offerItemsJson, parseItems } from './offer-items';
import { upsertSeedOffer, upsertAutomation } from './automations';
import { logError } from './log';
import { CONTACT_EMAIL } from '$lib/constants';

export const DEMO_SLUG = 'trattoria-sole';

// httpOnly cookie holding the visitor's demo offer token; it lives as long as the guest does.
export const DEMO_OFFER_COOKIE = 'cf_demo_offer';

/** How long a demo visitor's details are kept: the purge, the cookie and the copy all say this. */
export const DEMO_RETENTION_DAYS = 7;
export const DEMO_COOKIE_MAX_AGE = DEMO_RETENTION_DAYS * 86_400;

const DEMO_RESTAURANT = {
  name: 'Trattoria Sole',
  slug: DEMO_SLUG,
  timezone: 'America/New_York',
  // Fictional; only has to look plausible in the review-request preview.
  googleReviewUrl: 'https://maps.google.com/?q=Trattoria+Sole+reviews',
  // Relative on purpose: it must work on previews and localhost alike.
  orderingUrl: '/demo/ordering',
  // Both doors, so a prospect can try the in-store redemption too.
  redemption: 'both' as const,
  // A demo visitor who replies is a prospect, so replies reach us.
  contactEmail: CONTACT_EMAIL,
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

// No `channels` here: `upsertAutomation` rewrites an existing row's channels when
// given them but never its status, so passing them would half-migrate the demo.
const DEMO_BIRTHDAY = {
  description: 'A complimentary dessert to celebrate your birthday'
};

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

/** What every walkthrough page starts from: the demo restaurant, and the visitor's own offer if their cookie names one. */
export async function demoVisit(cookies: Cookies) {
  const rest = await ensureDemoRestaurant();
  return { rest, visitor: await demoVisitor(rest.id, cookies.get(DEMO_OFFER_COOKIE)) };
}

/**
 * Deletes demo guests past the retention window (their offers cascade), and the
 * rate-limit counters nothing else prunes. Runs hourly and on demo requests,
 * since previews have no cron: one round trip, the guests in a data-modifying
 * CTE. Demo leads are never purged. Failures are swallowed: a purge hiccup
 * must never break the demo itself.
 */
export async function purgeDemoData(): Promise<void> {
  const staleGuests = db.$with('stale_guests').as(
    db
      .delete(customer)
      .where(
        and(
          lt(customer.createdAt, sql`now() - make_interval(days => ${DEMO_RETENTION_DAYS})`),
          inArray(
            customer.restaurantId,
            db.select({ id: restaurant.id }).from(restaurant).where(eq(restaurant.isDemo, true))
          )
        )
      )
      .returning({ id: customer.id })
  );
  try {
    await db
      .with(staleGuests)
      .delete(rateLimit)
      .where(lt(rateLimit.windowStart, sql`now() - interval '2 days'`));
  } catch (e) {
    logError('demo: purge failed', e);
  }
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
    logError('demo: lead capture failed', e);
  }
}
