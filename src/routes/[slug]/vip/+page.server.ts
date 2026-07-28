import { error, fail } from '@sveltejs/kit';
import { and, desc, eq, gt, isNull } from 'drizzle-orm';
import { env } from '$env/dynamic/private';
import { db } from '$lib/server/db';
import { customer, demoLead, offer, restaurant } from '$lib/server/db/schema';
import { generateOfferCode, generateOfferToken } from '$lib/server/codes';
import {
  DEMO_COOKIE_MAX_AGE,
  DEMO_OFFER_COOKIE,
  DEMO_SLUG,
  ensureDemoRestaurant,
  purgeDemoData,
  type Restaurant
} from '$lib/server/demo';
import { sendEmail } from '$lib/server/email/resend';
import { leadNotificationEmail } from '$lib/server/email/templates/lead-notification';
import { welcomeOfferEmail } from '$lib/server/email/templates/welcome-offer';
import { toE164 } from '$lib/server/sms/phone';
import { welcomeOfferSms } from '$lib/server/sms/templates/welcome-offer';
import { SMS_ERROR_OPTED_OUT, isSmsConfigured, sendSms } from '$lib/server/sms/twilio';
import { findWelcomeCampaign, offerExpiry, recordMessage } from '$lib/server/offers';
import { canEmail, canSms, isPaused } from '$lib/server/sending';
import { consumeRateLimit } from '$lib/server/rate-limit';
import { EMAIL_RE, uniqueViolationConstraint } from '$lib/server/validation';
import type { Actions, PageServerLoad } from './$types';

// Max day per month with no year, so Feb allows 29 (mirrors the DB CHECK).
const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

async function findRestaurant(slug: string): Promise<Restaurant | undefined> {
  const [found] = await db.select().from(restaurant).where(eq(restaurant.slug, slug)).limit(1);
  if (found) return found;
  // Self-heals on a fresh database
  if (slug === DEMO_SLUG) return ensureDemoRestaurant();
  return undefined;
}

// Sales-lead capture — stored separately from demo customer data and never
// purged. Idempotent per email (one row) and never throws, so it can run on
// any signup path without blocking or duplicating. The notification is keyed
// on notifiedAt, not row existence, so a lead whose first notification failed
// is retried on a later capture instead of being lost.
async function captureDemoLead(firstName: string, email: string): Promise<void> {
  try {
    // Atomic insert-or-skip on the demo_lead.email unique index (race-safe).
    // On a fresh insert we get the new row; on conflict we read the existing
    // one, so either way we can inspect its notification state.
    const inserted = await db
      .insert(demoLead)
      .values({ name: firstName, email })
      .onConflictDoNothing({ target: demoLead.email })
      .returning();
    const [row] = inserted.length
      ? inserted
      : await db.select().from(demoLead).where(eq(demoLead.email, email)).limit(1);
    if (!row || row.notifiedAt) return; // already notified — nothing to do

    // LEAD_NOTIFY_EMAIL is a comma-separated list; one send reaches them all.
    const recipients = (env.LEAD_NOTIFY_EMAIL ?? '')
      .split(',')
      .map((address) => address.trim())
      .filter(Boolean);
    if (recipients.length > 0) {
      const notified = await sendEmail(
        recipients,
        leadNotificationEmail({ name: row.name, email, createdAt: row.createdAt })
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

// The welcome text — same offer, same code, same link as the welcome email.
// Demo-only for now, so a real restaurant's public, unauthenticated signup POST
// can't become a metered spend surface before consent handling is proven.
//
// Never throws. It runs after the offer exists and the email has gone out, so a
// throw here would 500 a request that already succeeded. That matters more than
// it looks: consumeRateLimit deliberately throws on a database error, which the
// email path can absorb because it runs before any writes, and this cannot.
//
// `attempted` separates "we called Twilio and it failed" (worth recording on
// the offer) from "not eligible" (nothing happened, nothing to record).
async function sendWelcomeSms(args: {
  restaurant: Restaurant;
  customer: typeof customer.$inferSelect;
  offer: typeof offer.$inferSelect;
  isNewCustomer: boolean;
  origin: string;
  clientAddress: string;
}): Promise<{
  ok: boolean;
  attempted: boolean;
  sid?: string;
  error?: string;
  optedOut?: boolean;
  /** The E.164 number Twilio was given — set whenever `attempted`. */
  recipient?: string;
}> {
  const { restaurant: rest, customer: cust, offer: off, isNewCustomer, origin, clientAddress } =
    args;
  try {
    if (!rest.isDemo) return { ok: false, attempted: false };
    // First signup only. For an email that already exists we can't prove the
    // submitter owns it, so a re-send goes to the inbox and nowhere else — the
    // same rule that withholds the offer token from the response. Texting the
    // number on file would hand the offer code to whoever posted the form.
    if (!isNewCustomer) return { ok: false, attempted: false };
    // Deliberately does NOT check emailOptedOutAt: the channels opt out
    // independently, each through its own native mechanism. STOP stops texts
    // and is enforced by Twilio itself; the unsubscribe link stops emails and
    // says as much on the page.
    if (!canSms(rest, cust)) return { ok: false, attempted: false };
    const to = toE164(cust.phone);
    if (!to) return { ok: false, attempted: false };
    // Before the rate limits, not after: the SMS quota caps real spend, so an
    // unconfigured environment must not burn it on sends that can't happen.
    if (!isSmsConfigured()) return { ok: false, attempted: false };

    // A separate `sms:` namespace, consumed here rather than in the pre-flight
    // chain above, so an exhausted SMS budget can never block or 429 the email
    // send. The daily global is a hard spend cap — the only thing standing
    // between a bot and a Twilio bill.
    const allowed =
      (await consumeRateLimit(`sms:demo:phone:${to}`, 3, 3600)) &&
      (await consumeRateLimit(`sms:demo:ip:${clientAddress}`, 5, 3600)) &&
      (await consumeRateLimit('sms:demo:global', 100, 86_400));
    if (!allowed) return { ok: false, attempted: false };

    const result = await sendSms(
      to,
      welcomeOfferSms({
        restaurantName: rest.name,
        offerDescription: off.description,
        code: off.code,
        offerUrl: `${origin}/offer/${off.token}`
      })
    );
    if (result.ok) return { ok: true, attempted: true, sid: result.sid, recipient: to };
    // Twilio was never called — nothing failed, so nothing to record.
    if (result.skipped) return { ok: false, attempted: false };

    const optedOut = result.code === SMS_ERROR_OPTED_OUT;
    if (optedOut) {
      // Guarded on isNull so a concurrent send can't clobber the first stamp,
      // matching how /unsubscribe records an email opt-out.
      await db
        .update(customer)
        .set({ smsOptedOutAt: new Date() })
        .where(and(eq(customer.id, cust.id), isNull(customer.smsOptedOutAt)));
    }
    return {
      ok: false,
      attempted: true,
      // Reported separately from the error text so callers can tell "this guest
      // has opted out" from "this send failed" without parsing a message.
      optedOut,
      recipient: to,
      error: (result.code ? `${result.code}: ${result.error}` : result.error).slice(0, 200)
    };
  } catch (e) {
    console.error('welcome sms failed', e);
    return { ok: false, attempted: false };
  }
}

/**
 * The welcome campaign and its text. Every restaurant has one — the migration
 * backfilled existing restaurants, provisioning creates it, and the demo
 * self-heals — so its absence means the data is broken, not that this is a
 * case to handle gracefully.
 */
async function requireWelcome(restaurantId: string, slug: string) {
  const welcome = await findWelcomeCampaign(restaurantId);
  if (!welcome) {
    console.error(`vip: restaurant ${slug} (${restaurantId}) has no welcome campaign`);
    error(500, 'This signup page is not fully set up yet.');
  }
  return welcome;
}

export const load: PageServerLoad = async ({ params }) => {
  const found = await findRestaurant(params.slug);
  if (!found) error(404, 'Restaurant not found');
  const welcome = await requireWelcome(found.id, found.slug);
  return {
    restaurant: {
      name: found.name,
      slug: found.slug,
      offerDescription: welcome.description,
      logoKey: found.logoKey,
      isDemo: found.isDemo
    }
  };
};

export const actions: Actions = {
  default: async (event) => {
    const rest = await findRestaurant(event.params.slug);
    if (!rest) error(404, 'Restaurant not found');

    const formData = await event.request.formData();
    const firstName = (formData.get('firstName')?.toString() ?? '').trim();
    const email = (formData.get('email')?.toString() ?? '').trim().toLowerCase();
    const phone = (formData.get('phone')?.toString() ?? '').trim();
    const monthRaw = formData.get('birthdayMonth')?.toString() ?? '';
    const dayRaw = formData.get('birthdayDay')?.toString() ?? '';
    // One tick covers both channels — the label says "by email and text", so it
    // records consent for both. Only the *sending* of SMS is demo-gated (see
    // sendWelcomeSms), so real restaurants build an SMS-ready list meanwhile.
    const consent = formData.get('consent') === 'on';
    const lead = formData.get('lead') === 'on';

    const values = { firstName, email, phone, birthdayMonth: monthRaw, birthdayDay: dayRaw, lead };

    if (!firstName) return fail(400, { values, message: 'Please enter your first name.' });
    if (!EMAIL_RE.test(email)) {
      return fail(400, { values, message: 'Please enter a valid email address.' });
    }
    if (!phone) {
      return fail(400, { values, message: 'Please enter your phone number.' });
    }
    // Validated, not just present: an unusable number would silently cost the
    // guest the text half of a signup that now asks for it. The parser is
    // US-first, so an international guest has to include their country code —
    // a deliberate trade for a US restaurant product.
    if (!toE164(phone)) {
      return fail(400, {
        values,
        message:
          "Please enter a valid phone number — include the country code if you're outside the US."
      });
    }
    const birthdayMonth = monthRaw ? Number(monthRaw) : null;
    const birthdayDay = dayRaw ? Number(dayRaw) : null;
    // Both empty, or a real calendar month/day. Integer checks are required:
    // Number('abc') is NaN and every NaN comparison is false, so without them
    // non-numeric input slips past the ranges into an integer column and 500s.
    const birthdayValid =
      (birthdayMonth === null && birthdayDay === null) ||
      (Number.isInteger(birthdayMonth) &&
        Number.isInteger(birthdayDay) &&
        birthdayMonth! >= 1 &&
        birthdayMonth! <= 12 &&
        birthdayDay! >= 1 &&
        birthdayDay! <= DAYS_IN_MONTH[birthdayMonth! - 1]);
    if (!birthdayValid) {
      return fail(400, {
        values,
        message: 'Please pick a valid birthday month and day, or leave both empty.'
      });
    }
    if (!consent) {
      return fail(400, { values, message: 'Please tick the box so we can send you your gift.' });
    }

    if (rest.isDemo) await purgeDemoData();

    const welcome = await requireWelcome(rest.id, rest.slug);

    const [existing] = await db
      .select()
      .from(customer)
      .where(and(eq(customer.restaurantId, rest.id), eq(customer.email, email)))
      .limit(1);

    let latestOffer;
    if (existing) {
      // Scoped to the welcome campaign: a broadcast or birthday offer the guest
      // is holding is a different offer, and must not stand in for — or be
      // re-sent as — their welcome one.
      [latestOffer] = await db
        .select()
        .from(offer)
        .where(and(eq(offer.customerId, existing.id), eq(offer.campaignId, welcome.campaignId)))
        .orderBy(desc(offer.issuedAt))
        .limit(1);
    }
    const existingActive =
      latestOffer && !latestOffer.redeemedAt && latestOffer.expiresAt > new Date();

    // Existing customer whose offer was already redeemed or expired: update
    // their details, but no new offer and no email (functional spec §1)
    if (existing && latestOffer && !existingActive) {
      await db
        .update(customer)
        .set({
          firstName,
          // `phone` is deliberately NOT updated. It is a messaging destination
          // now, and this submission is unverified — anyone who knows an
          // existing customer's email could otherwise point their texts at a
          // number they control. Changing a number needs Phase 2 verification.
          birthdayMonth: birthdayMonth ?? existing.birthdayMonth,
          birthdayDay: birthdayDay ?? existing.birthdayDay,
          // The required consent tick is a fresh opt-in on both channels, so it
          // re-subscribes both and both consent stamps move together. The
          // original opt-in is still on record as customer.createdAt, which
          // only exists because the box was ticked in the first place.
          // Recording consent while leaving a stale smsOptedOutAt would store
          // consent we then refuse to act on.
          // Safe because our column only caches: a guest who actually replied
          // STOP is blocked by Twilio's own list regardless, so the next send
          // comes back 21610 (a 400 — no message, no charge) and re-caches it.
          // Clearing this can only undo the softer opt-out from /unsubscribe,
          // which is the same strength of signal as an email unsubscribe click.
          emailOptedOutAt: null,
          emailConsentAt: new Date(),
          smsConsentAt: new Date(),
          smsOptedOutAt: null
        })
        .where(eq(customer.id, existing.id));
      // A returning prospect ticking the box on this path is the canonical
      // demo lead — capture it here too, not only on the new-signup path.
      if (rest.isDemo && lead) await captureDemoLead(firstName, email);
      return { status: 'already' as const };
    }

    // Every remaining path sends an email, so rate-limit before doing any work
    // to protect the Resend quota (functional spec §8). This must apply to
    // every restaurant, not just the demo, or a real restaurant's public
    // signup POST becomes an uncapped mail cannon; the demo just runs tighter.
    const [emailMax, ipMax, globalMax] = rest.isDemo ? [3, 10, 300] : [5, 30, 5000];
    const scope = rest.isDemo ? 'demo' : rest.id;
    const allowed =
      (await consumeRateLimit(`send:${scope}:email:${email}`, emailMax, 3600)) &&
      (await consumeRateLimit(`send:${scope}:ip:${event.getClientAddress()}`, ipMax, 3600)) &&
      (await consumeRateLimit(`send:${scope}:global`, globalMax, 86_400));
    if (!allowed) {
      return fail(429, {
        values,
        message: rest.isDemo
          ? "You've reached the demo's email limit — please try again in an hour."
          : "You've made too many requests — please try again in an hour."
      });
    }

    // Whether this request is the one that first creates this email's row.
    // Only a genuinely new signup may see its offer token on-screen; for an
    // email that already exists we can't prove the submitter owns it, so the
    // offer only goes to the inbox (prevents offer-takeover by email guess).
    const isNewCustomer = !existing;

    let cust = existing;
    if (existing) {
      // Re-fetch via .returning() so the send guard below sees the cleared
      // emailOptedOutAt (the required consent tick re-subscribes them).
      [cust] = await db
        .update(customer)
        .set({
          firstName,
          // Not `phone` — see the note on the other update branch above.
          birthdayMonth: birthdayMonth ?? existing.birthdayMonth,
          birthdayDay: birthdayDay ?? existing.birthdayDay,
          emailOptedOutAt: null,
          emailConsentAt: new Date(),
          smsConsentAt: new Date(),
          smsOptedOutAt: null
        })
        .where(eq(customer.id, existing.id))
        .returning();
    } else {
      try {
        [cust] = await db
          .insert(customer)
          .values({
            restaurantId: rest.id,
            firstName,
            email,
            phone,
            birthdayMonth,
            birthdayDay,
            emailConsentAt: new Date(),
            smsConsentAt: new Date(),
            unsubscribeToken: generateOfferToken()
          })
          .returning();
      } catch (e) {
        // Double submit race on the (restaurant, email) unique index
        if (uniqueViolationConstraint(e) !== null) {
          return fail(409, {
            values,
            message: 'Looks like you just signed up — check your email.'
          });
        }
        throw e;
      }
    }

    // Issue an offer unless the customer already holds an active one. An
    // existing customer with no offer at all (partial earlier failure) is
    // treated as new and gets one.
    let activeOffer = existingActive ? latestOffer : undefined;
    let status = activeOffer ? ('resent' as const) : ('new' as const);
    for (let attempt = 1; !activeOffer; attempt++) {
      try {
        [activeOffer] = await db
          .insert(offer)
          .values({
            token: generateOfferToken(),
            restaurantId: rest.id,
            customerId: cust!.id,
            campaignId: welcome.campaignId,
            code: generateOfferCode(rest.codePrefix),
            description: welcome.description,
            // End of day in the restaurant's zone, so the displayed date is
            // honest and the email and offer page agree.
            expiresAt: offerExpiry(welcome.expiryDays, rest)
          })
          .returning();
      } catch (e) {
        const constraint = uniqueViolationConstraint(e);
        if (constraint === null) throw e;
        // Matched by name, which is why offer_customer_active_uq keeps that
        // name across schema changes (see the index comment in db/schema.ts).
        if (constraint.includes('offer_customer_active')) {
          // A concurrent request already issued this customer's one live
          // offer — adopt it rather than creating a duplicate.
          [activeOffer] = await db
            .select()
            .from(offer)
            .where(
              and(
                eq(offer.customerId, cust!.id),
                eq(offer.campaignId, welcome.campaignId),
                isNull(offer.redeemedAt),
                gt(offer.expiresAt, new Date())
              )
            )
            .orderBy(desc(offer.issuedAt))
            .limit(1);
          if (!activeOffer) throw e;
          status = 'resent';
          break;
        }
        // Code/token collision — retry with fresh values a few times.
        if (attempt >= 3) throw e;
      }
    }

    // A paused restaurant records the signup, the consent and the offer as
    // normal but sends nothing at all — that is what pausing is for, and the
    // guest still reaches their offer on screen. Checked here rather than
    // inside each sender so there is one place that decides.
    const paused = isPaused(rest);

    // Decided once and read twice — once to send, once to record. The SMS side
    // gets that guarantee from sendWelcomeSms's `attempted` flag; spelling the
    // condition out at both call sites instead is how a later suppression rule
    // ends up in the send but not in the ledger.
    const emailAllowed = canEmail(rest, cust!);

    // The real "inbox moment". A failed send on either channel is non-fatal:
    // the on-screen flow continues regardless, and email is the reliable one.
    // Both helpers are non-throwing, so they run together rather than in
    // series — the guest is waiting on this response. Email is skipped
    // entirely for an opt-out; no automated send reaches one.
    const [sent, smsSent] = await Promise.all([
      emailAllowed
        ? sendEmail(
            email,
            welcomeOfferEmail({
              restaurantName: rest.name,
              firstName,
              offerDescription: activeOffer.description,
              code: activeOffer.code,
              offerUrl: `${event.url.origin}/offer/${activeOffer.token}`,
              expiresAt: activeOffer.expiresAt,
              timeZone: rest.timezone,
              unsubscribeUrl: `${event.url.origin}/unsubscribe?token=${cust!.unsubscribeToken}`,
              contactEmail: rest.contactEmail ?? undefined,
              postalAddress: rest.address ?? undefined
            })
          )
        : Promise.resolve<Awaited<ReturnType<typeof sendEmail>>>({ ok: false }),
      paused
        ? Promise.resolve({ ok: false, attempted: false } as Awaited<
            ReturnType<typeof sendWelcomeSms>
          >)
        : sendWelcomeSms({
            restaurant: rest,
            customer: cust!,
            offer: activeOffer,
            isNewCustomer,
            origin: event.url.origin,
            clientAddress: event.getClientAddress()
          })
    ]);

    // Record what was actually attempted. A re-send is a new row, not an edit
    // of the first one — "we emailed this offer twice" is the history.
    const ledger = { restaurantId: rest.id, customerId: cust!.id, offerId: activeOffer.id, campaignId: welcome.campaignId } as const;
    const records: Promise<void>[] = [];
    if (emailAllowed) {
      records.push(
        recordMessage({
          ...ledger,
          channel: 'email',
          kind: 'initial',
          recipient: email,
          status: sent.ok ? 'sent' : 'failed',
          providerId: sent.ok ? (sent.id ?? null) : null,
          error: sent.ok ? null : (sent.error ?? null)
        })
      );
    }
    // Only a real attempt is worth a row. A 21610 is Twilio telling us the
    // guest replied STOP — an opt-out already cached on the customer, not a
    // delivery failure, and putting it in a retryable ledger would be a
    // compliance bug rather than a bookkeeping one.
    if (smsSent.attempted && !smsSent.optedOut) {
      records.push(
        recordMessage({
          ...ledger,
          channel: 'sms',
          kind: 'initial',
          // The E.164 number as dialled, not the raw string the guest typed —
          // this is the value that matches Twilio's console and its webhooks.
          recipient: smsSent.recipient ?? cust!.phone,
          status: smsSent.ok ? 'sent' : 'failed',
          providerId: smsSent.sid ?? null,
          error: smsSent.ok ? null : (smsSent.error ?? null)
        })
      );
    }
    await Promise.all(records);

    if (rest.isDemo && lead) await captureDemoLead(firstName, email);

    // Hand the offer token to the browser (cookie + response) only for a
    // genuinely new signup. For an email that already existed, the offer is
    // re-sent to the inbox and the on-screen flow stops at "check your email".
    if (rest.isDemo && isNewCustomer) {
      event.cookies.set(DEMO_OFFER_COOKIE, activeOffer.token, {
        path: '/',
        httpOnly: true,
        sameSite: 'lax',
        maxAge: DEMO_COOKIE_MAX_AGE
      });
    }

    return isNewCustomer
      ? { status, token: activeOffer.token, emailSent: sent.ok, smsSent: smsSent.ok }
      : { status, emailSent: sent.ok, smsSent: smsSent.ok };
  }
};
