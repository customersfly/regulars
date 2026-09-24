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
import { toE164 } from '$lib/server/sms/phone';
import { welcomeOfferSms } from '$lib/server/sms/templates/welcome-offer';
import { isSmsConfigured } from '$lib/server/sms/twilio';
import { deliver, recordLedger, signupBudget, type LegOutcome } from '$lib/server/delivery';
import { findWelcomeCampaign, plannedItemsFor } from '$lib/server/offers';
import {
  giftsToShow,
  ensureOfferItems,
  issueOffer,
  listOfferItems,
  type OfferItemSnapshot
} from '$lib/server/offer-items';
import { smsOfferText } from '$lib/offer-text';
import { canEmail, canSms, isPaused, sendsEmail, sendsSms } from '$lib/server/sending';
import { consumeRateLimit } from '$lib/server/rate-limit';
import { findPartner, VIA_PARAM } from '$lib/server/partners';
import { findReferrer, REF_PARAM } from '$lib/server/referrals';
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

// Never throws, so it can run on any signup path. The notification is keyed on
// notifiedAt, not row existence, so a lead whose first alert failed is retried.
async function captureDemoLead(name: string, email: string, phone: string): Promise<void> {
  try {
    // Insert-or-skip on the email unique index; a conflict never backfills the phone.
    const inserted = await db
      .insert(demoLead)
      .values({ name: name, email, phone: toE164(phone) })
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

/** Runs one welcome leg, turning a throw into a logged non-send. */
async function safely(send: () => Promise<LegOutcome>): Promise<LegOutcome | null> {
  try {
    return await send();
  } catch (e) {
    console.error('vip: welcome send failed', e);
    return null;
  }
}

/**
 * What a re-submitted signup form may change about an existing guest. The form
 * is public and keyed on an address anyone might know, so: no `phone` (a
 * messaging destination), no `emailOptedOutAt` (that needs /resubscribe's proof
 * of inbox ownership), no re-dating a birthday already set. `smsOptedOutAt` is
 * cleared because it only caches Twilio's block list, which re-caches on the next 21610.
 */
function resubmittedFields(
  existing: typeof customer.$inferSelect,
  name: string,
  birthdayMonth: number | null,
  birthdayDay: number | null
) {
  return {
    name,
    // Fill-once: a movable birthday is a repeatable birthday offer. Both columns
    // key off the month alone, since the CHECK holds them null together.
    birthdayMonth: existing.birthdayMonth ?? birthdayMonth,
    birthdayDay: existing.birthdayMonth === null ? birthdayDay : existing.birthdayDay,
    // A fresh opt-in on both channels; a stale smsOptedOutAt beside it would be
    // consent we then refuse to act on.
    emailConsentAt: new Date(),
    smsConsentAt: new Date(),
    smsOptedOutAt: null
  };
}

/** Every restaurant has a welcome campaign; its absence is broken data, not a case to handle. */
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
  // An unknown or mistyped partner key or referral code signs the guest up as
  // direct, never an error. The demo has no partners and no referrals.
  const via = url.searchParams.get(VIA_PARAM) ?? '';
  const ref = url.searchParams.get(REF_PARAM) ?? '';
  const [welcome, partner, referrer] = await Promise.all([
    requireWelcome(found.id, found.slug),
    via && !found.isDemo ? findPartner(found.id, via) : Promise.resolve(undefined),
    ref && !found.isDemo ? findReferrer(found.id, ref) : Promise.resolve(undefined)
  ]);
  return {
    /** A key, never an id; the action resolves it again rather than trusting the hidden field. */
    via: partner?.key ?? null,
    /** A friend's code, on the same terms as `via`. It wins when a link carries both. */
    ref: referrer?.referralCode ?? null,
    /** The friend's first name, for the page's greeting. Never more of them than that. */
    invitedBy: referrer?.firstName || null,
    restaurant: {
      name: found.name,
      slug: found.slug,
      // In the set's order; the page joins them with "or" (`joinOffers`).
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
    // One tick records consent for both channels; the welcome campaign's
    // `channels` decides whether a text goes out.
    const consent = formData.get('consent') === 'on';
    const lead = formData.get('lead') === 'on';
    // Re-resolved below, on the one path that credits them.
    const via = formData.get(VIA_PARAM)?.toString() ?? '';
    const ref = formData.get(REF_PARAM)?.toString() ?? '';

    const values = { name, email, phone, birthdayMonth: monthRaw, birthdayDay: dayRaw, lead };

    // `field` names the input a message is about; a message with no field is
    // about the whole signup.
    if (!name) return fail(400, { values, field: 'name', message: 'Please enter your name.' });
    if (!EMAIL_RE.test(email)) {
      return fail(400, { values, field: 'email', message: 'Please enter a valid email address.' });
    }
    if (!phone) {
      return fail(400, { values, field: 'phone', message: 'Please enter your phone number.' });
    }
    // Validated, not just present, and kept as the E.164 the parser produced: it
    // is what the row stores and what the phone lookup below compares against.
    // The parser is US-first.
    const e164 = toE164(phone);
    if (!e164) {
      return fail(400, {
        values,
        field: 'phone',
        message:
          "Please enter a valid phone number. Include the country code if you're outside the US."
      });
    }
    const birthdayMonth = monthRaw ? Number(monthRaw) : null;
    const birthdayDay = dayRaw ? Number(dayRaw) : null;
    // Integer checks are required: Number('abc') is NaN and every NaN comparison
    // is false, so non-numeric input would slip past the ranges and 500.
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

    // By email first, then by number. A phone match is an existing guest in
    // every respect below, but nothing about them is updated: the submitter
    // supplied neither the address on the row nor proof of the number.
    const [byEmail] = await db
      .select()
      .from(customer)
      .where(and(eq(customer.restaurantId, rest.id), eq(customer.email, email)))
      .limit(1);
    // Never by phone for the demo: its list is shared by every prospect, so a
    // returning number starts over rather than mailing the first prospect's inbox.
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

    // The address on file, never the one typed: for a phone match this is what
    // keeps the form from being an oracle.
    const inbox = existing?.email ?? email;

    // Every restaurant, not just the demo, or a public signup POST is an uncapped
    // mail cannon. Keyed on the inbox actually mailed, so rotating typed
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
          ? "You've reached the demo's email limit. Please try again in an hour."
          : "You've made too many requests. Please try again in an hour."
      });

    // An unsubscribed address cannot be put back on the list by a public form:
    // nothing is written here, and only the confirmation's link (see
    // /resubscribe) can clear the opt-out.
    if (existing?.emailOptedOutAt) {
      if (!(await sendAllowed())) return tooManyRequests();
      // Deliberately not gated on `canEmail`: that is the opt-out this message
      // asks about. `isPaused` still applies.
      if (!isPaused(rest)) {
        const confirmation = await sendEmail(
          inbox,
          confirmResubscribeEmail({
            restaurantName: rest.name,
            resubscribeUrl: `${event.url.origin}/resubscribe?token=${existing.unsubscribeToken}`,
            contactEmail: rest.contactEmail ?? undefined,
            postalAddress: rest.address ?? undefined,
            logoUrl: logoUrl(event.url.origin, rest),
            accent: rest.accent
          })
        );
        // Not written to the `message` ledger (campaign mail only), so this log
        // line is the only trace a failed confirmation leaves. Customer id
        // rather than address: no PII in logs.
        if (!confirmation.ok) {
          console.error(
            `vip: resubscribe confirmation failed for customer ${existing.id}`,
            confirmation.error
          );
        }
      }
      // Still captured: the lead is a request to be contacted about our product,
      // a different relationship from the list the guest left.
      if (rest.isDemo && lead) await captureDemoLead(name, email, phone);
      // The copy says "check your email", never "you unsubscribed": the reason
      // belongs in the inbox.
      return { status: 'confirm' as const };
    }

    let latestOffer;
    if (existing) {
      // Scoped to the welcome campaign: a broadcast or birthday offer must not
      // stand in for the welcome one. Whatever its state, this is the offer re-sent.
      [latestOffer] = await db
        .select()
        .from(offer)
        .where(and(eq(offer.customerId, existing.id), eq(offer.campaignId, welcome.campaignId)))
        .orderBy(desc(offer.issuedAt))
        .limit(1);
    }

    // Every remaining path sends an email, so rate-limit before doing any work.
    if (!(await sendAllowed())) return tooManyRequests();

    // Only a genuinely new demo signup sees its offer token on-screen.
    const isNewCustomer = !existing;

    let cust = existing;
    if (byPhone) {
      // Matched on the number alone: nothing is updated, or a stranger who knows
      // a guest's number could rename them or fill in a birthday.
      cust = byPhone;
    } else if (existing) {
      // Re-fetch via .returning() so the send guards below read the row as it now stands.
      [cust] = await db
        .update(customer)
        .set(resubmittedFields(existing, name, birthdayMonth, birthdayDay))
        .where(eq(customer.id, existing.id))
        .returning();
    } else {
      // Credited on the insert only: a guest already on the list who scans a
      // partner's code, or opens a friend's link, is nobody's new guest. A guest
      // who joins again under new details is a new guest; the reward limit is
      // what bounds that, not this.
      const referrer = ref && !rest.isDemo ? await findReferrer(rest.id, ref) : undefined;
      // A friend's link beats a partner's code: it is the more specific cause, and
      // it leaves the friend a direct guest, who is invited to refer in turn.
      const partner =
        !referrer && via && !rest.isDemo ? await findPartner(rest.id, via) : undefined;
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
            partnerId: partner?.id ?? null,
            referredByCustomerId: referrer?.id ?? null
          })
          .returning();
      } catch (e) {
        // Double submit race on the email or phone index. A referral-code
        // collision (48 random bits) lands here too, and reads as the same
        // thing: the guest resubmits and draws a fresh code.
        if (uniqueViolationConstraint(e) !== null) {
          return fail(409, {
            values,
            message: 'Looks like you just signed up. Check your email.'
          });
        }
        throw e;
      }
    }

    // Snapshotted, so a later template edit never changes the code a guest was
    // already promised.
    const planned = plannedItemsFor(welcome.offers);

    // An existing guest adopts their existing offer and gets a re-send; one
    // with no offer at all (partial earlier failure) gets one.
    let activeOffer: { id: string; token: string } | undefined = latestOffer;
    let status = activeOffer ? ('resent' as const) : ('new' as const);
    // Set only on the path that minted the offer; every other path reads them back below.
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
        // name across schema changes.
        if (constraint.includes('offer_customer_active')) {
          // A concurrent request already issued this customer's welcome offer: adopt it.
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

    // An adopted offer still being chosen from is topped up with any gift it does
    // not hold yet, then the gifts are read back: the message carries what the
    // guest can actually take, and a guest who has picked is re-sent their pick alone.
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

    // 'sms' is a legal `channels` value, so email is gated on the column too.
    const emailAllowed = sendsEmail(welcome.channels) && canEmail(rest, cust!);
    // First signup only: for an existing email we cannot prove the submitter
    // owns it, so texting the number on file would hand the code to whoever
    // posted the form. Not gated on the email opt-out: the channels opt out
    // independently. Configuration is asked before the signup budget, so an
    // environment without Twilio cannot burn the SMS quota.
    const textAllowed =
      isNewCustomer && sendsSms(welcome.channels) && canSms(rest, cust!) && isSmsConfigured();

    // Each leg writes its own ledger row once the provider has answered. A
    // re-send is a new row, not an edit of the first one.
    const ledger = {
      kind: 'initial',
      restaurantId: rest.id,
      customerId: cust!.id,
      offerId: activeOffer.id,
      campaignId: welcome.campaignId
    } as const;
    const origin = event.url.origin;
    const offerUrl = `${origin}/go/${activeOffer.token}`;

    // A failed send on either channel is non-fatal: the offer exists, and a
    // throw here would 500 a signup that already succeeded. The guest is waiting
    // on this response, so the legs run together.
    const [emailed, texted] = await Promise.all([
      emailAllowed
        ? safely(() =>
            deliver({
              channel: 'email',
              to: inbox,
              render: () =>
                welcomeOfferEmail({
                  restaurantName: rest.name,
                  name: cust!.name,
                  offers: items,
                  offerUrl,
                  redemption: rest.redemption,
                  unsubscribeUrl: `${origin}/unsubscribe?token=${cust!.unsubscribeToken}`,
                  contactEmail: rest.contactEmail ?? undefined,
                  postalAddress: rest.address ?? undefined,
                  logoUrl: logoUrl(origin, rest),
                  accent: rest.accent
                }),
              ledger: recordLedger({ ...ledger, channel: 'email' })
            })
          )
        : null,
      textAllowed
        ? safely(() =>
            deliver({
              channel: 'sms',
              phone: cust!.phone,
              customerId: cust!.id,
              // The abuse caps first, then the spend: an exhausted SMS budget can
              // never block or 429 the email.
              budget: signupBudget(event.getClientAddress(), rest.id, { demo: rest.isDemo }),
              render: () =>
                welcomeOfferSms({
                  restaurantName: rest.name,
                  // Several gifts carry no code in the text; see `smsOfferText`.
                  ...smsOfferText(items),
                  offerUrl
                }),
              ledger: recordLedger({ ...ledger, channel: 'sms' })
            })
          )
        : null
    ]);
    const emailSent = emailed?.status === 'sent';
    const smsSent = texted?.status === 'sent';

    if (rest.isDemo && lead) await captureDemoLead(name, email, phone);

    // The token reaches the browser only for a new demo signup: for a real
    // restaurant it is the whole credential for the in-store door, and a public
    // form that handed it over would let anyone redeem a gift without
    // controlling the inbox it went to.
    if (rest.isDemo && isNewCustomer) {
      event.cookies.set(DEMO_OFFER_COOKIE, activeOffer.token, {
        path: '/',
        httpOnly: true,
        sameSite: 'lax',
        maxAge: DEMO_COOKIE_MAX_AGE
      });
      return { status, token: activeOffer.token, emailSent, smsSent };
    }

    return { status, emailSent, smsSent };
  }
};
