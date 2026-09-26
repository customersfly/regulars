import { and, desc, eq } from 'drizzle-orm';
import { db } from './db';
import { customer, offer, type Restaurant } from './db/schema';
import { findAutomation, plannedItemsFor, type AutomationCampaign } from './automations';
import { generateToken } from './codes';
import { deliver, recordLedger, signupBudget, type LegOutcome } from './delivery';
import { purgeDemoData } from './demo';
import { sendEmail } from './email/resend';
import { confirmResubscribeEmail } from './email/templates/confirm-resubscribe';
import { logError } from './log';
import { logoUrl } from './logos';
import { compose } from './messages';
import {
  ensureOfferItems,
  giftsToShow,
  issueOffer,
  listOfferItems,
  type OfferItemSnapshot
} from './offer-items';
import { findPartner, type Partner } from './partners';
import { consumeRateLimit } from './rate-limit';
import { findReferrer, type Referrer } from './referrals';
import { canEmail, canSms, isPaused, sendsEmail, sendsSms } from './sending';
import { toE164 } from './sms/phone';
import { isSmsConfigured } from './sms/twilio';
import { EMAIL_RE, uniqueViolationConstraint } from './validation';
import { resubscribeUrl } from '$lib/guest-links';

/**
 * A guest joining a restaurant's list: the rules for who they are, what may
 * change about a guest already on the list, who gets the credit, which offer
 * they hold and what they are sent. The signup route parses the form and turns
 * the outcome into a response; everything between is here. See docs/decisions.md,
 * "Re-subscribing needs proof of inbox ownership".
 */

/** A validated signup form. */
export interface SignupInput {
  name: string;
  /** Lowercased. */
  email: string;
  /** E.164, as the parser produced it: what the row stores and the phone match compares. */
  phone: string;
  birthdayMonth: number | null;
  birthdayDay: number | null;
  /** A partner key and a friend's code, as posted: resolved again, never trusted. */
  via: string;
  ref: string;
}

/** Why a form was refused, naming the input it is about, or none for the whole form. */
export interface SignupProblem {
  field?: 'name' | 'email' | 'phone' | 'birthday' | 'consent';
  message: string;
}

// Max day per month with no year, so Feb allows 29 (mirrors the DB CHECK).
const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** The signup form as a `SignupInput`, or the first thing wrong with it. */
export function parseSignup(form: {
  name: string;
  email: string;
  phone: string;
  birthdayMonth: string;
  birthdayDay: string;
  consent: boolean;
  via: string;
  ref: string;
}): { input: SignupInput } | { problem: SignupProblem } {
  const name = form.name.trim();
  const email = form.email.trim().toLowerCase();
  const phone = form.phone.trim();

  if (!name) return { problem: { field: 'name', message: 'Please enter your name.' } };
  if (!EMAIL_RE.test(email)) {
    return { problem: { field: 'email', message: 'Please enter a valid email address.' } };
  }
  if (!phone) return { problem: { field: 'phone', message: 'Please enter your phone number.' } };
  // Validated, not just present. The parser is US-first.
  const e164 = toE164(phone);
  if (!e164) {
    return {
      problem: {
        field: 'phone',
        message:
          "Please enter a valid phone number. Include the country code if you're outside the US."
      }
    };
  }

  const birthdayMonth = form.birthdayMonth ? Number(form.birthdayMonth) : null;
  const birthdayDay = form.birthdayDay ? Number(form.birthdayDay) : null;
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
    return {
      problem: {
        field: 'birthday',
        message: 'Please pick a valid birthday month and day, or leave both empty.'
      }
    };
  }
  // One tick records consent for both channels; the welcome campaign's
  // `channels` decides whether a text goes out.
  if (!form.consent) {
    return {
      problem: { field: 'consent', message: 'Please tick the box so we can send you your gift.' }
    };
  }

  return {
    input: { name, email, phone: e164, birthdayMonth, birthdayDay, via: form.via, ref: form.ref }
  };
}

/**
 * Where the demo's public list differs from a restaurant's. Two adapters: the
 * demo's list is shared by every prospect and purged after a week.
 */
export interface SignupPolicy {
  /** Called before the guest is looked up. */
  prepare(): Promise<void>;
  /**
   * Whether a returning number is the guest who holds it. The demo instead
   * starts that number over, so a returning prospect never mails the first
   * prospect's inbox.
   */
  matchesPhone: boolean;
  /** Whether partner codes and friends' links credit a signup. */
  attributes: boolean;
  /** Send caps: per inbox mailed per hour, per client address per hour, and per day overall. */
  caps: { scope: string; perInbox: number; perAddress: number; perDay: number };
  /** Whether a new guest's offer token may be handed back to the browser. */
  showsToken: boolean;
  /** The SMS spend's demo ceiling applies. */
  demo: boolean;
}

export function signupPolicy(rest: Restaurant): SignupPolicy {
  if (rest.isDemo) {
    return {
      prepare: purgeDemoData,
      matchesPhone: false,
      attributes: false,
      caps: { scope: 'demo', perInbox: 3, perAddress: 10, perDay: 300 },
      showsToken: true,
      demo: true
    };
  }
  return {
    prepare: async () => {},
    matchesPhone: true,
    attributes: true,
    caps: { scope: rest.id, perInbox: 5, perAddress: 30, perDay: 5000 },
    // For a real restaurant the token is the whole credential for the in-store
    // door, and a public form that handed it over would let anyone redeem a
    // gift without controlling the inbox it went to.
    showsToken: false,
    demo: false
  };
}

/** Who a signup link credits. A friend's link beats a partner's code. */
export interface Attribution {
  referrer: Referrer | undefined;
  partner: Partner | undefined;
}

/**
 * The partner key and friend's code a link carries, resolved. An unknown or
 * mistyped one signs the guest up as direct, never an error. A friend's link
 * beats a partner's code: it is the more specific cause, and it leaves the
 * friend a direct guest, who is invited to refer in turn.
 */
export async function attributionFor(
  rest: Restaurant,
  link: { via: string; ref: string }
): Promise<Attribution> {
  if (!signupPolicy(rest).attributes) return { referrer: undefined, partner: undefined };
  const referrer = link.ref ? await findReferrer(rest.id, link.ref) : undefined;
  const partner = !referrer && link.via ? await findPartner(rest.id, link.via) : undefined;
  return { referrer, partner };
}

/** The welcome a signup page is for. Absent only on broken data, which the caller reports. */
export async function welcomeFor(rest: Restaurant): Promise<AutomationCampaign | undefined> {
  const welcome = await findAutomation(rest.id, 'welcome');
  if (!welcome) {
    console.error(`enrollment: restaurant ${rest.slug} (${rest.id}) has no welcome campaign`);
  }
  return welcome;
}

export type EnrollOutcome =
  /** The address had unsubscribed: a resubscribe confirmation went to it, nothing else changed. */
  | { status: 'confirm' }
  /** A new guest, or one already on the list who is re-sent their welcome offer. */
  | {
      status: 'new' | 'resent';
      /** The offer token, when the policy lets the browser see it. */
      token: string | null;
      emailSent: boolean;
      smsSent: boolean;
    }
  /** A send cap refused: try again in an hour. */
  | { status: 'limited' }
  /** A double submit lost the race to create the guest. */
  | { status: 'conflict' }
  /** The restaurant has no welcome to give. */
  | { status: 'unavailable' };

/** The request facts enrollment needs: the public origin its links use, and who is asking. */
export interface SignupContext {
  origin: string;
  clientAddress: string;
}

/**
 * Enrolls a guest: matches them against the list (by email, then by number),
 * applies what a public form may change about a guest already on it, credits a
 * new guest to whoever brought them, issues or adopts their welcome offer, and
 * sends it. A paused restaurant records everything and sends nothing.
 */
export async function enroll(
  rest: Restaurant,
  input: SignupInput,
  ctx: SignupContext
): Promise<EnrollOutcome> {
  const policy = signupPolicy(rest);
  await policy.prepare();

  const welcome = await welcomeFor(rest);
  if (!welcome) return { status: 'unavailable' };

  const { existing, byPhone } = await match(rest, input, policy);

  // The address on file, never the one typed: for a phone match this is what
  // keeps the form from being an oracle.
  const inbox = existing?.email ?? input.email;

  // Every restaurant, not just the demo, or a public signup POST is an uncapped
  // mail cannon. Keyed on the inbox actually mailed, so rotating typed
  // addresses against one phone cannot fan re-sends at its owner. Every path
  // below sends an email, so the caps are spent before any work.
  const { scope, perInbox, perAddress, perDay } = policy.caps;
  const allowed =
    (await consumeRateLimit(`send:${scope}:email:${inbox}`, perInbox, 3600)) &&
    (await consumeRateLimit(`send:${scope}:ip:${ctx.clientAddress}`, perAddress, 3600)) &&
    (await consumeRateLimit(`send:${scope}:global`, perDay, 86_400));
  if (!allowed) return { status: 'limited' };

  // An unsubscribed address cannot be put back on the list by a public form:
  // nothing is written, and only the confirmation's link can clear the opt-out.
  if (existing?.emailOptedOutAt) {
    await confirmResubscribe(rest, existing, ctx.origin);
    return { status: 'confirm' };
  }

  const guest = await admit(rest, input, existing, byPhone);
  if (!guest) return { status: 'conflict' };

  const held = await welcomeOffer(rest.id, guest.id, welcome, Boolean(existing));
  const isNewCustomer = !existing;
  const { emailSent, smsSent } = await sendWelcome({
    rest,
    welcome,
    guest,
    inbox,
    offer: held.offer,
    gifts: held.gifts,
    // First signup only: for an existing email we cannot prove the submitter
    // owns it, so texting the number on file would hand the code to whoever
    // posted the form.
    texts: isNewCustomer,
    policy,
    ctx
  });

  return {
    status: held.adopted ? 'resent' : 'new',
    token: policy.showsToken && isNewCustomer ? held.offer.token : null,
    emailSent,
    smsSent
  };
}

type Guest = typeof customer.$inferSelect;

/**
 * By email first, then by number. A phone match is an existing guest in every
 * respect, but nothing about them is updated: the submitter supplied neither
 * the address on the row nor proof of the number.
 */
async function match(rest: Restaurant, input: SignupInput, policy: SignupPolicy) {
  const [byEmail] = await db
    .select()
    .from(customer)
    .where(and(eq(customer.restaurantId, rest.id), eq(customer.email, input.email)))
    .limit(1);
  if (byEmail) return { existing: byEmail, byPhone: undefined };

  if (!policy.matchesPhone) {
    // The number starts over rather than being matched.
    await db
      .delete(customer)
      .where(and(eq(customer.restaurantId, rest.id), eq(customer.phone, input.phone)));
    return { existing: undefined, byPhone: undefined };
  }

  const [byPhone] = await db
    .select()
    .from(customer)
    .where(and(eq(customer.restaurantId, rest.id), eq(customer.phone, input.phone)))
    .limit(1);
  return { existing: byPhone, byPhone };
}

/**
 * The resubscribe confirmation. Deliberately not gated on `canEmail`: that is
 * the opt-out this message asks about. A pause still applies. Not written to
 * the ledger (campaign mail only), so the log line is the only trace a failed
 * confirmation leaves; a customer id rather than an address, so no PII in logs.
 */
async function confirmResubscribe(rest: Restaurant, guest: Guest, origin: string) {
  if (isPaused(rest)) return;
  const confirmation = await sendEmail(
    guest.email,
    confirmResubscribeEmail({
      restaurantName: rest.name,
      resubscribeUrl: resubscribeUrl(origin, guest.unsubscribeToken),
      contactEmail: rest.contactEmail ?? undefined,
      postalAddress: rest.address ?? undefined,
      logoUrl: logoUrl(origin, rest),
      accent: rest.accent
    })
  );
  if (!confirmation.ok) {
    logError(
      `enrollment: resubscribe confirmation failed for customer ${guest.id}`,
      confirmation.error
    );
  }
}

/**
 * What a re-submitted form may change about an existing guest. The form is
 * public and keyed on an address anyone might know, so: no `phone` (a messaging
 * destination), no `emailOptedOutAt` (that needs /resubscribe's proof of inbox
 * ownership), no re-dating a birthday already set. `smsOptedOutAt` is cleared
 * because it only caches Twilio's block list, which re-caches on the next 21610.
 */
function resubmittedFields(existing: Guest, input: SignupInput) {
  return {
    name: input.name,
    // Fill-once: a movable birthday is a repeatable birthday offer. Both columns
    // key off the month alone, since the CHECK holds them null together.
    birthdayMonth: existing.birthdayMonth ?? input.birthdayMonth,
    birthdayDay: existing.birthdayMonth === null ? input.birthdayDay : existing.birthdayDay,
    // A fresh opt-in on both channels; a stale smsOptedOutAt beside it would be
    // consent we then refuse to act on.
    emailConsentAt: new Date(),
    smsConsentAt: new Date(),
    smsOptedOutAt: null
  };
}

/**
 * The guest as they stand after this signup: matched by number and untouched,
 * matched by email and refreshed, or inserted and credited. Credit is written
 * on the insert only: a guest already on the list who scans a partner's code,
 * or opens a friend's link, is nobody's new guest. A guest who joins again
 * under new details is a new guest; the reward limit bounds that. Undefined
 * when a double submit won the race to insert.
 */
async function admit(
  rest: Restaurant,
  input: SignupInput,
  existing: Guest | undefined,
  byPhone: Guest | undefined
): Promise<Guest | undefined> {
  if (byPhone) return byPhone;
  if (existing) {
    // Re-read through `.returning()` so the send guards see the row as it now stands.
    const [refreshed] = await db
      .update(customer)
      .set(resubmittedFields(existing, input))
      .where(eq(customer.id, existing.id))
      .returning();
    return refreshed;
  }

  const { referrer, partner } = await attributionFor(rest, input);
  try {
    const [created] = await db
      .insert(customer)
      .values({
        restaurantId: rest.id,
        name: input.name,
        email: input.email,
        phone: input.phone,
        birthdayMonth: input.birthdayMonth,
        birthdayDay: input.birthdayDay,
        emailConsentAt: new Date(),
        smsConsentAt: new Date(),
        unsubscribeToken: generateToken(),
        partnerId: partner?.id ?? null,
        referredByCustomerId: referrer?.id ?? null
      })
      .returning();
    return created;
  } catch (e) {
    // A double submit racing on the email or phone index. A referral-code
    // collision (48 random bits) lands here too and reads the same: the guest
    // resubmits and draws a fresh code.
    if (uniqueViolationConstraint(e) !== null) return undefined;
    throw e;
  }
}

/**
 * The guest's welcome offer: the one they hold, re-sent, or a new one. A guest
 * on the list with no offer (a partial earlier failure) gets one. An adopted
 * offer still being chosen from is topped up with any gift it does not hold
 * yet, then read back, so the message carries what the guest can actually
 * take; a guest who has picked is re-sent their pick alone. Gifts are
 * snapshotted, so a later edit never changes a code already promised.
 */
async function welcomeOffer(
  restaurantId: string,
  customerId: string,
  welcome: AutomationCampaign,
  returning: boolean
): Promise<{ offer: { id: string; token: string }; gifts: OfferItemSnapshot[]; adopted: boolean }> {
  const planned = plannedItemsFor(welcome.offers);
  // Scoped to the welcome campaign: a broadcast or birthday offer must not
  // stand in for the welcome one. Whatever its state, this is the offer re-sent.
  const held = async () => {
    const [found] = await db
      .select({ id: offer.id, token: offer.token, chosenItemId: offer.chosenItemId })
      .from(offer)
      .where(and(eq(offer.customerId, customerId), eq(offer.campaignId, welcome.campaignId)))
      .orderBy(desc(offer.issuedAt))
      .limit(1);
    return found;
  };

  let adopted = returning ? await held() : undefined;
  for (let attempt = 1; !adopted; attempt++) {
    try {
      const created = await issueOffer(
        {
          token: generateToken(),
          restaurantId,
          customerId,
          campaignId: welcome.campaignId
        },
        planned
      );
      return {
        offer: { id: created.id, token: created.token },
        gifts: created.items,
        adopted: false
      };
    } catch (e) {
      const constraint = uniqueViolationConstraint(e);
      if (constraint === null) throw e;
      // Matched by name, which is why offer_customer_active_uq keeps that name
      // across schema changes. A concurrent request issued it first: adopt it.
      if (constraint.includes('offer_customer_active')) {
        adopted = await held();
        if (!adopted) throw e;
        break;
      }
      // A token collision: retry with fresh values a few times.
      if (attempt >= 3) throw e;
    }
  }

  await ensureOfferItems(adopted.id, planned);
  const gifts = giftsToShow(await listOfferItems(adopted.id), adopted.chosenItemId);
  return { offer: { id: adopted.id, token: adopted.token }, gifts, adopted: true };
}

/**
 * The welcome, on the channels its campaign sends and the guest can receive.
 * Each leg records its own row once the provider has answered; a re-send is a
 * new row, not an edit of the first. A failed send on either channel is not a
 * failed signup: the offer exists, and the guest is waiting on the response,
 * so the legs run together and never throw.
 */
async function sendWelcome(args: {
  rest: Restaurant;
  welcome: AutomationCampaign;
  guest: Guest;
  inbox: string;
  offer: { id: string; token: string };
  gifts: OfferItemSnapshot[];
  texts: boolean;
  policy: SignupPolicy;
  ctx: SignupContext;
}): Promise<{ emailSent: boolean; smsSent: boolean }> {
  const { rest, welcome, guest } = args;
  const ledger = {
    kind: 'initial',
    restaurantId: rest.id,
    customerId: guest.id,
    offerId: args.offer.id,
    campaignId: welcome.campaignId
  } as const;
  const message = compose(
    { type: 'welcome', offer: args.offer, gifts: args.gifts },
    rest,
    guest,
    args.ctx.origin
  );

  // 'sms' is a legal `channels` value, so email is gated on the column too.
  const emails = sendsEmail(welcome.channels) && canEmail(rest, guest);
  // Not gated on the email opt-out: the channels opt out independently.
  // Configuration is asked before the signup budget, so an environment without
  // Twilio cannot burn the SMS quota.
  const texts =
    args.texts && sendsSms(welcome.channels) && canSms(rest, guest) && isSmsConfigured();

  const [emailed, texted] = await Promise.all([
    emails
      ? safely(() =>
          deliver({
            channel: 'email',
            to: args.inbox,
            render: message.email,
            ledger: recordLedger({ ...ledger, channel: 'email' })
          })
        )
      : null,
    texts
      ? safely(() =>
          deliver({
            channel: 'sms',
            phone: guest.phone,
            customerId: guest.id,
            // The abuse caps first, then the spend: an exhausted SMS budget can
            // never block the email.
            budget: signupBudget(args.ctx.clientAddress, rest.id, { demo: args.policy.demo }),
            render: message.sms,
            ledger: recordLedger({ ...ledger, channel: 'sms' })
          })
        )
      : null
  ]);
  return { emailSent: emailed?.status === 'sent', smsSent: texted?.status === 'sent' };
}

/** Runs one welcome leg, turning a throw into a logged non-send. */
async function safely(send: () => Promise<LegOutcome>): Promise<LegOutcome | null> {
  try {
    return await send();
  } catch (e) {
    logError('enrollment: welcome send failed', e);
    return null;
  }
}
