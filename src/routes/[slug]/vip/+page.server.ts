import { error, fail } from '@sveltejs/kit';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { customer, demoLead, offer, restaurant } from '$lib/server/db/schema';
import { generateOfferToken } from '$lib/server/codes';
import {
  DEMO_COOKIE_MAX_AGE,
  DEMO_OFFER_COOKIE,
  DEMO_SLUG,
  ensureDemoRestaurant,
  purgeDemoData,
  type Restaurant
} from '$lib/server/demo';
import { platformNotifyRecipients } from '$lib/server/email/recipients';
import { sendEmail } from '$lib/server/email/resend';
import { confirmResubscribeEmail } from '$lib/server/email/templates/confirm-resubscribe';
import { leadNotificationEmail } from '$lib/server/email/templates/lead-notification';
import { welcomeOfferEmail } from '$lib/server/email/templates/welcome-offer';
import { logoUrl } from '$lib/server/logos';
import { consumeSignupSmsBudget, refundSendSmsBudget } from '$lib/server/sms/limits';
import { toE164 } from '$lib/server/sms/phone';
import { welcomeOfferSms } from '$lib/server/sms/templates/welcome-offer';
import { SMS_ERROR_OPTED_OUT, isSmsConfigured, sendSms } from '$lib/server/sms/twilio';
import { findWelcomeCampaign, plannedItemsFor, recordMessage } from '$lib/server/offers';
import {
  giftsToShow,
  ensureOfferItems,
  issueOffer,
  listOfferItems,
  type OfferItemSnapshot
} from '$lib/server/offer-items';
import { smsOfferText } from '$lib/offer-text';
import {
  cacheSmsOptOut,
  canEmail,
  canSms,
  isPaused,
  sendsEmail,
  sendsSms
} from '$lib/server/sending';
import { consumeRateLimit } from '$lib/server/rate-limit';
import { findPartner, VIA_PARAM } from '$lib/server/partners';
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
async function captureDemoLead(name: string, email: string, phone: string): Promise<void> {
  try {
    // Atomic insert-or-skip on the demo_lead.email unique index (race-safe).
    // On a fresh insert we get the new row; on conflict we read the existing
    // one, so either way we can inspect its notification state. A conflict
    // never backfills the phone — rows predating collection stay null.
    const inserted = await db
      .insert(demoLead)
      .values({ name: name, email, phone: toE164(phone) })
      .onConflictDoNothing({ target: demoLead.email })
      .returning();
    const [row] = inserted.length
      ? inserted
      : await db.select().from(demoLead).where(eq(demoLead.email, email)).limit(1);
    if (!row || row.notifiedAt) return; // already notified — nothing to do

    const recipients = platformNotifyRecipients();
    if (recipients.length > 0) {
      const notified = await sendEmail(
        recipients,
        // The stored row's phone, not the form value: on the retry path the
        // row predates this capture and may have none.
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

// The welcome text — same offer, same code, same link as the welcome email.
// Sends for any restaurant whose welcome campaign is on 'both' (or 'sms'),
// which since migration 0019 is all of them. It was demo-only until Twilio
// toll-free verification came through; what stands between a public,
// unauthenticated signup POST and a metered bill now is the consent check, the
// new-customer rule, and three separate rate limits — not the restaurant's
// identity.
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
  /** The offer's tracked link, and the gifts the message names. */
  offer: { token: string; items: OfferItemSnapshot[] };
  /** The welcome campaign's `channels` — the one answer to "does this text?". */
  channels: string;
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
  const {
    restaurant: rest,
    customer: cust,
    offer: off,
    channels,
    isNewCustomer,
    origin,
    clientAddress
  } = args;
  try {
    if (!sendsSms(channels)) return { ok: false, attempted: false };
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
    // send. The per-restaurant and global day caps are hard spend limits — the
    // only thing standing between a bot and a Twilio bill — and the demo runs
    // its own, far tighter cap, because its form is the one public surface
    // that texts strangers on demand.
    const budget = await consumeSignupSmsBudget(to, clientAddress, rest.id, {
      demo: rest.isDemo
    });
    if (!budget.ok) {
      // The two refusals demand opposite records. An abuse cap (per-phone,
      // per-IP) refused a request that should never have happened: nothing is
      // written. A spent day budget refused a real guest the only welcome
      // text they will ever be owed — the one non-retryable send in the
      // system, since `isNewCustomer` forbids a second attempt — so it is
      // reported as a real attempt and ledgered `failed`, which is what puts
      // it on the admin retry worklist for when the window resets.
      if (budget.reason === 'abuse') return { ok: false, attempted: false };
      return {
        ok: false,
        attempted: true,
        recipient: to,
        error: 'daily SMS budget exhausted before this text'
      };
    }

    const result = await sendSms(
      to,
      welcomeOfferSms({
        restaurantName: rest.name,
        // One gift's own description and code; several are joined and the codes
        // left to the page, because they cannot fit in a segment — see
        // `smsOfferText`.
        ...smsOfferText(off.items),
        offerUrl: `${origin}/go/${off.token}`
      })
    );
    if (result.ok) return { ok: true, attempted: true, sid: result.sid, recipient: to };
    // Twilio was never called — nothing failed and nothing was billed, so
    // nothing to record and the spend tokens go back.
    if (result.skipped) {
      await refundSendSmsBudget(rest.id);
      return { ok: false, attempted: false };
    }

    if (result.rateLimited) {
      // Twilio declined the request itself: nothing was billed, so the spend
      // tokens go back — repeated throttles would otherwise drain the day's
      // restaurant and global capacity having sent nothing. The abuse caps
      // stay charged, deliberately: they meter requests, and this was one.
      // The send still falls through to the `failed` return below, because
      // the welcome text has no "still owed" state — the ledgered row and the
      // admin worklist are its only retry.
      await refundSendSmsBudget(rest.id);
    }

    const optedOut = result.code === SMS_ERROR_OPTED_OUT;
    // The same guarded stamp every send path writes — see `cacheSmsOptOut`.
    if (optedOut) await cacheSmsOptOut(cust.id);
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
 * What a re-submitted signup form is allowed to change about a guest who
 * already exists.
 *
 * The form is public, unauthenticated, and keyed on an email address anyone
 * might know, so the answer is "as little as possible". Both existing-customer
 * branches share this, because a rule that lives in two `.set()` calls is a
 * rule that will eventually only be true in one of them.
 *
 * Not here, deliberately:
 *
 * - **`phone`.** It is a messaging destination, so accepting a new one would
 *   let anyone who knows an existing customer's email point their texts at a
 *   number they control. Changing a number needs Phase 2 verification.
 * - **`emailOptedOutAt`.** Restoring it needs proof the submitter owns the
 *   address; that is what /resubscribe is for, and this action diverts an
 *   opted-out address there instead of reaching this function at all.
 * - **A birthday that is already set.** See below.
 *
 * `smsOptedOutAt` *is* cleared, and that asymmetry is the point of
 * decisions.md §2: it caches Twilio's block list rather than owning the state.
 * A guest who really replied STOP stays blocked by Twilio whatever we store —
 * the next send comes back 21610 (a 400, no message, no charge) and re-caches
 * it — so the column can be wrong in either direction without consequence.
 * `emailOptedOutAt` has no such authority behind it: it *is* the state every
 * send filters on.
 */
function resubmittedFields(
  existing: typeof customer.$inferSelect,
  name: string,
  birthdayMonth: number | null,
  birthdayDay: number | null
) {
  return {
    name,
    // Fill-once: a guest who skipped their birthday at signup can add it, but
    // no submission may re-date one that is already on record. A movable
    // birthday is a repeatable birthday offer, claimable by anyone who knows
    // the address. Both columns key off the month alone — the DB CHECK holds
    // them null together, and pairing a stored month with a submitted day
    // would be a date neither party entered.
    birthdayMonth: existing.birthdayMonth ?? birthdayMonth,
    birthdayDay: existing.birthdayMonth === null ? birthdayDay : existing.birthdayDay,
    // The required consent tick is a fresh opt-in, and the original is still on
    // record as customer.createdAt — that row only exists because the box was
    // ticked in the first place. Recording SMS consent while leaving a stale
    // smsOptedOutAt would store consent we then refuse to act on.
    emailConsentAt: new Date(),
    smsConsentAt: new Date(),
    smsOptedOutAt: null
  };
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

export const load: PageServerLoad = async ({ params, url }) => {
  const found = await findRestaurant(params.slug);
  if (!found) error(404, 'Restaurant not found');
  // A partner code's key, resolved inside this restaurant. An unknown or
  // mistyped key is not an error: the guest in front of a printed code must
  // still be able to join, so it simply signs them up as direct
  // (decisions.md §53). The demo has no partners.
  const via = url.searchParams.get(VIA_PARAM) ?? '';
  const [welcome, partner] = await Promise.all([
    requireWelcome(found.id, found.slug),
    via && !found.isDemo ? findPartner(found.id, via) : Promise.resolve(undefined)
  ]);
  return {
    /**
     * The key to carry into the form, and only when it names a partner. It is
     * a key, never an id, and the action resolves it again rather than
     * trusting the hidden field.
     */
    via: partner?.key ?? null,
    restaurant: {
      name: found.name,
      slug: found.slug,
      // Every gift the pitch line offers a choice of, in the set's order. The
      // page joins them with "or"; it never writes the conjunction itself
      // (`joinOffers`).
      offerDescriptions: welcome.offers.map((o) => o.description),
      logoKey: found.logoKey,
      /** The restaurant's ink for the guest paper (`$lib/guest-accent`). */
      accent: found.accent,
      isDemo: found.isDemo
    }
  };
};

export const actions: Actions = {
  default: async (event) => {
    const rest = await findRestaurant(event.params.slug);
    if (!rest) error(404, 'Restaurant not found');

    const formData = await event.request.formData();
    const name = (formData.get('name')?.toString() ?? '').trim();
    const email = (formData.get('email')?.toString() ?? '').trim().toLowerCase();
    const phone = (formData.get('phone')?.toString() ?? '').trim();
    const monthRaw = formData.get('birthdayMonth')?.toString() ?? '';
    const dayRaw = formData.get('birthdayDay')?.toString() ?? '';
    // One tick covers both channels — the label says "by email and text", so it
    // records consent for both, and both are now acted on: the welcome campaign
    // decides whether a text goes out (see sendWelcomeSms), and every
    // restaurant's says yes.
    const consent = formData.get('consent') === 'on';
    const lead = formData.get('lead') === 'on';
    // The partner code the page carried over, if any — re-resolved below, on
    // the one path that credits it.
    const via = formData.get(VIA_PARAM)?.toString() ?? '';

    const values = { name, email, phone, birthdayMonth: monthRaw, birthdayDay: dayRaw, lead };

    // `field` names the input a message is about, so the page can show it under
    // that input and move focus there; a message with no field is about the
    // whole signup and stays above the button.
    if (!name) return fail(400, { values, field: 'name', message: 'Please enter your name.' });
    if (!EMAIL_RE.test(email)) {
      return fail(400, { values, field: 'email', message: 'Please enter a valid email address.' });
    }
    if (!phone) {
      return fail(400, { values, field: 'phone', message: 'Please enter your phone number.' });
    }
    // Validated, not just present: an unusable number would silently cost the
    // guest the text half of a signup that now asks for it. The parser is
    // US-first, so an international guest has to include their country code —
    // a deliberate trade for a US restaurant product.
    // Kept as the E.164 the parser produced: it is what the row stores (so
    // two spellings of one number are one guest to the unique index) and what
    // the phone lookup below compares against.
    const e164 = toE164(phone);
    if (!e164) {
      return fail(400, {
        values,
        field: 'phone',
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
        field: 'birthday',
        message: 'Please pick a valid birthday month and day, or leave both empty.'
      });
    }
    if (!consent) {
      return fail(400, {
        values,
        field: 'consent',
        message: 'Please tick the box so we can send you your gift.'
      });
    }

    if (rest.isDemo) await purgeDemoData();

    const welcome = await requireWelcome(rest.id, rest.slug);

    // The guest this submission is about, if they already exist: by email
    // first, then by number. The number is the second half of "one welcome
    // offer per person" (decisions.md §50) — keyed on email alone, anyone
    // could rejoin on a fresh address with the phone they already gave, and
    // the welcome text landing on that phone is the one thing that proves the
    // number is theirs. A phone match is an existing guest in every respect
    // below, with one difference: nothing about them is updated, since the
    // submitter supplied neither the address on the row nor proof of the
    // number.
    const [byEmail] = await db
      .select()
      .from(customer)
      .where(and(eq(customer.restaurantId, rest.id), eq(customer.email, email)))
      .limit(1);
    //
    // Never for the demo. Its one list is shared by every prospect who ever
    // tried it, so a number matching there is as likely a colleague's second
    // run — or the same prospect with a second address — as a returning
    // guest; merging them would mail the *first* prospect's inbox, hand the
    // second no offer cookie, and dead-end the walkthrough at its first beat.
    // Nothing on that list is a real guest, so a returning number starts
    // over instead: the earlier run's row goes (its offer cascades with it,
    // and the purge would have taken it within the week regardless), and the
    // unique index then lets this one in as a new guest.
    const [byPhone] =
      byEmail || rest.isDemo
        ? [undefined]
        : await db
            .select()
            .from(customer)
            .where(and(eq(customer.restaurantId, rest.id), eq(customer.phone, e164)))
            .limit(1);
    if (rest.isDemo && !byEmail) {
      await db
        .delete(customer)
        .where(and(eq(customer.restaurantId, rest.id), eq(customer.phone, e164)));
    }
    const existing = byEmail ?? byPhone;

    // Where anything this request sends goes: the address on file, never the
    // one typed. Identical for an email match; for a phone match it is what
    // keeps this from being an oracle — the screen says "already a VIP" as it
    // does for a re-submitted address, and reveals neither which detail
    // matched nor the address it mailed.
    const inbox = existing?.email ?? email;

    // Every path from here that puts mail in an inbox passes through these, so
    // they are declared once and consumed at each such path (functional spec
    // §8). This must apply to every restaurant, not just the demo, or a real
    // restaurant's public signup POST becomes an uncapped mail cannon; the demo
    // just runs tighter. Keyed on the inbox actually mailed, so rotating typed
    // addresses against one phone cannot fan re-sends at its owner.
    const [emailMax, ipMax, globalMax] = rest.isDemo ? [3, 10, 300] : [5, 30, 5000];
    const scope = rest.isDemo ? 'demo' : rest.id;
    const sendAllowed = async () =>
      (await consumeRateLimit(`send:${scope}:email:${inbox}`, emailMax, 3600)) &&
      (await consumeRateLimit(`send:${scope}:ip:${event.getClientAddress()}`, ipMax, 3600)) &&
      (await consumeRateLimit(`send:${scope}:global`, globalMax, 86_400));
    const tooManyRequests = () =>
      fail(429, {
        values,
        message: rest.isDemo
          ? "You've reached the demo's email limit — please try again in an hour."
          : "You've made too many requests — please try again in an hour."
      });

    // An address that unsubscribed cannot be put back on the list by this form.
    // The form is public and proves nothing about who submitted it, while the
    // opt-out was recorded from a link carrying `unsubscribeToken` — a secret
    // that only ever reached the guest's own inbox. Restoring on the weaker
    // signal would let anyone who knows an address re-enrol it in every
    // automated send, which is the CAN-SPAM problem in one sentence.
    //
    // So nothing is written here at all — no profile fields, no consent stamps,
    // no offer. The guest is sent one confirmation whose link is the only thing
    // that can clear the opt-out (see /resubscribe).
    if (existing?.emailOptedOutAt) {
      if (!(await sendAllowed())) return tooManyRequests();
      // Deliberately not gated on `canEmail`: that is exactly the opt-out this
      // message exists to ask about. A single transactional confirmation sent
      // in direct response to the recipient's own signup attempt is the
      // standard double opt-in, and it carries no marketing and no offer.
      // `isPaused` still applies — a paused restaurant sends nothing at all.
      if (!isPaused(rest)) {
        const confirmation = await sendEmail(
          inbox,
          confirmResubscribeEmail({
            restaurantName: rest.name,
            resubscribeUrl: `${event.url.origin}/resubscribe?token=${existing.unsubscribeToken}`,
            contactEmail: rest.contactEmail ?? undefined,
            postalAddress: rest.address ?? undefined,
            logoUrl: logoUrl(event.url.origin, rest)
          })
        );
        // Deliberately not written to the `message` ledger: that table is
        // campaign mail, kept so by `campaign_id NOT NULL`, and this send
        // belongs to no campaign (decisions.md §19). This line is therefore the
        // only trace a failed confirmation leaves, and the guest's recovery is
        // to submit the form again — which is why it is logged, not fatal. The
        // customer id rather than the address: the logs need no PII to be
        // useful, and this one is an address whose owner asked us to stop.
        if (!confirmation.ok) {
          console.error(
            `vip: resubscribe confirmation failed for customer ${existing.id}`,
            confirmation.error
          );
        }
      }
      // Still captured here. "I run a restaurant — tell me about CustomersFly"
      // is a request to be contacted about *our* product, which is a different
      // relationship from the restaurant's marketing list the guest left, and
      // the resulting mail goes to our own staff rather than to them. Demo
      // customers survive the purge window, so this path is genuinely
      // reachable and dropping the tick would lose a real sales lead.
      if (rest.isDemo && lead) await captureDemoLead(name, email, phone);
      // The on-screen copy says "check your email", never "you unsubscribed" —
      // the reason belongs in the inbox, which is the one place only the owner
      // of the address can read. (This status still tells a submitter that the
      // address is in *some* non-new state, exactly as `resent` and `already`
      // do; what it withholds is which one, and any profile data.)
      return { status: 'confirm' as const };
    }

    let latestOffer;
    if (existing) {
      // Scoped to the welcome campaign: a broadcast or birthday offer the guest
      // is holding is a different offer, and must not stand in for — or be
      // re-sent as — their welcome one. An offer is a tracked ordering link
      // that never lapses, so whatever this row's state, it is the one the
      // guest is re-sent — a guest who already used their link is simply sent
      // the same working link again.
      [latestOffer] = await db
        .select()
        .from(offer)
        .where(and(eq(offer.customerId, existing.id), eq(offer.campaignId, welcome.campaignId)))
        .orderBy(desc(offer.issuedAt))
        .limit(1);
    }

    // Every remaining path sends an email, so rate-limit before doing any work
    // to protect the Resend quota (functional spec §8).
    if (!(await sendAllowed())) return tooManyRequests();

    // Whether this request is the one that first creates this guest's row.
    // Only a genuinely new *demo* signup sees its offer token on-screen; a
    // real restaurant's never does, and an existing guest's goes only to the
    // inbox (decisions.md §50, and §32 before it).
    const isNewCustomer = !existing;

    let cust = existing;
    if (byPhone) {
      // Matched on the number alone: nothing is updated. The address on the
      // row is not the one submitted, and a stranger who knows a guest's
      // number must not be able to rename them or fill in a birthday.
      cust = byPhone;
    } else if (existing) {
      // Re-fetch via .returning() so the send guards below read the row as it
      // now stands rather than as it was selected.
      [cust] = await db
        .update(customer)
        .set(resubmittedFields(existing, name, birthdayMonth, birthdayDay))
        .where(eq(customer.id, existing.id))
        .returning();
    } else {
      // Credited here, when the guest row is created, and nowhere else: a guest
      // already on the list who scans a partner's code is not that partner's
      // guest, so the re-submit paths above never touch it (decisions.md §53).
      const partner = via && !rest.isDemo ? await findPartner(rest.id, via) : undefined;
      try {
        [cust] = await db
          .insert(customer)
          .values({
            restaurantId: rest.id,
            name,
            email,
            phone: e164,
            birthdayMonth,
            birthdayDay,
            emailConsentAt: new Date(),
            smsConsentAt: new Date(),
            unsubscribeToken: generateOfferToken(),
            partnerId: partner?.id ?? null
          })
          .returning();
      } catch (e) {
        // Double submit race on either customer unique index — the address
        // or the number; both carry the `customer_restaurant_` prefix.
        if (uniqueViolationConstraint(e) !== null) {
          return fail(409, {
            values,
            message: 'Looks like you just signed up — check your email.'
          });
        }
        throw e;
      }
    }

    // Every gift a guest signing up now may pick from: one per active welcome
    // offer, in the set's own order, snapshotted like the description always
    // was — so a later template edit never changes the code a guest was
    // already promised, nor where their link lands.
    const planned = plannedItemsFor(welcome.offers);

    // Issue an offer unless the customer already holds their welcome one — an
    // existing guest always adopts their existing offer and gets a re-send. An
    // existing customer with no offer at all (partial earlier failure) is
    // treated as new and gets one.
    let activeOffer: { id: string; token: string } | undefined = latestOffer;
    let status = activeOffer ? ('resent' as const) : ('new' as const);
    // Set only on the path that minted the offer, which returns its gifts with
    // it; every other path reads them back below.
    let minted: OfferItemSnapshot[] | null = null;
    for (let attempt = 1; !activeOffer; attempt++) {
      try {
        const created = await issueOffer(
          {
            token: generateOfferToken(),
            restaurantId: rest.id,
            customerId: cust!.id,
            campaignId: welcome.campaignId
          },
          planned
        );
        activeOffer = { id: created.id, token: created.token };
        minted = created.items;
      } catch (e) {
        const constraint = uniqueViolationConstraint(e);
        if (constraint === null) throw e;
        // Matched by name, which is why offer_customer_active_uq keeps that
        // name across schema changes (see the index comment in db/schema.ts).
        if (constraint.includes('offer_customer_active')) {
          // A concurrent request already issued this customer's one welcome
          // offer — adopt it rather than creating a duplicate. The index is a
          // full unique on (customer, send), so this select names exactly it.
          [activeOffer] = await db
            .select({ id: offer.id, token: offer.token })
            .from(offer)
            .where(and(eq(offer.customerId, cust!.id), eq(offer.campaignId, welcome.campaignId)))
            .orderBy(desc(offer.issuedAt))
            .limit(1);
          if (!activeOffer) throw e;
          status = 'resent';
          break;
        }
        // Token collision — retry with fresh values a few times.
        if (attempt >= 3) throw e;
      }
    }

    // An adopted offer still being chosen from is topped up with any gift it
    // does not already hold, so a guest who signs up again after the owner adds
    // a fourth welcome offer finds the fourth among their options — the one
    // thing `offer_customer_active_uq` would otherwise make impossible, since
    // they may never hold a second offer. Then read the gifts back: what goes in
    // the message is what the guest can actually take, not what a template says
    // today — and a guest who has already picked is re-sent their pick alone.
    let items = minted;
    if (!items) {
      await ensureOfferItems(activeOffer.id, planned);
      const [held, [picked]] = await Promise.all([
        listOfferItems(activeOffer.id),
        db
          .select({ chosenItemId: offer.chosenItemId })
          .from(offer)
          .where(eq(offer.id, activeOffer.id))
          .limit(1)
      ]);
      items = giftsToShow(held, picked?.chosenItemId ?? null);
    }

    // A paused restaurant records the signup, the consent and the offer as
    // normal but sends nothing at all — that is what pausing is for, and the
    // guest still reaches their offer on screen. Checked here rather than
    // inside each sender so there is one place that decides.
    const paused = isPaused(rest);

    // Decided once and read twice — once to send, once to record. The SMS side
    // gets that guarantee from sendWelcomeSms's `attempted` flag; spelling the
    // condition out at both call sites instead is how a later suppression rule
    // ends up in the send but not in the ledger. The campaign's channels are
    // consulted for email exactly as they are for SMS: 'sms' is a legal value
    // of the column, and a welcome campaign somebody sets text-only must not
    // keep emailing just because no current UI writes that value.
    const emailAllowed = sendsEmail(welcome.channels) && canEmail(rest, cust!);

    // The real "inbox moment". A failed send on either channel is non-fatal:
    // the on-screen flow continues regardless, and email is the reliable one.
    // Both helpers are non-throwing, so they run together rather than in
    // series — the guest is waiting on this response. Email is skipped
    // entirely for an opt-out; no automated send reaches one.
    const [sent, smsSent] = await Promise.all([
      emailAllowed
        ? sendEmail(
            inbox,
            welcomeOfferEmail({
              restaurantName: rest.name,
              name: cust!.name,
              // The gifts the guest can pick from, each with its own code — or
              // their pick alone, once made. The page the link opens draws the
              // same list.
              offers: items,
              offerUrl: `${event.url.origin}/go/${activeOffer.token}`,
              redemption: rest.redemption,
              unsubscribeUrl: `${event.url.origin}/unsubscribe?token=${cust!.unsubscribeToken}`,
              contactEmail: rest.contactEmail ?? undefined,
              postalAddress: rest.address ?? undefined,
              logoUrl: logoUrl(event.url.origin, rest)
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
            offer: { token: activeOffer.token, items },
            channels: welcome.channels,
            isNewCustomer,
            origin: event.url.origin,
            clientAddress: event.getClientAddress()
          })
    ]);

    // Record what was actually attempted. A re-send is a new row, not an edit
    // of the first one — "we emailed this offer twice" is the history.
    const ledger = {
      restaurantId: rest.id,
      customerId: cust!.id,
      offerId: activeOffer.id,
      campaignId: welcome.campaignId
    } as const;
    const records: Promise<void>[] = [];
    if (emailAllowed) {
      records.push(
        recordMessage({
          ...ledger,
          channel: 'email',
          kind: 'initial',
          recipient: inbox,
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

    if (rest.isDemo && lead) await captureDemoLead(name, email, phone);

    // Hand the offer token to the browser (cookie + response) only for a
    // genuinely new signup **of the demo restaurant**, whose walkthrough hands
    // the link over directly. A real restaurant's never reaches the screen:
    // the token is the whole credential for the in-store door, and a public
    // form that handed it to whoever typed in some details would let anyone
    // mint and redeem a gift without ever controlling the inbox or the phone
    // it went to (decisions.md §50; §32 called this the accepted hole). For an
    // existing guest the offer is re-sent to the inbox and the on-screen flow
    // stops at "check your email".
    if (rest.isDemo && isNewCustomer) {
      event.cookies.set(DEMO_OFFER_COOKIE, activeOffer.token, {
        path: '/',
        httpOnly: true,
        sameSite: 'lax',
        maxAge: DEMO_COOKIE_MAX_AGE
      });
      return { status, token: activeOffer.token, emailSent: sent.ok, smsSent: smsSent.ok };
    }

    return { status, emailSent: sent.ok, smsSent: smsSent.ok };
  }
};
