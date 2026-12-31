import { and, eq } from 'drizzle-orm';
import { sendsEmail, sendsSms } from '#lib/sms.js';
import { db, type Tx } from '#lib/server/db/index.js';
import {
  campaign,
  customer,
  restaurant,
  type Campaign,
  type Customer,
  type Restaurant,
} from '#lib/server/db/schema.js';
import { clientKey } from '#lib/server/client-address.js';
import { generateToken } from '#lib/server/codes.js';
import { deliver, SMS_DAILY_CAP, type DeliveryOutcome } from '#lib/server/delivery.js';
import { tryPurgeDemo } from '#lib/server/demo.js';
import { canEmail, canSms } from '#lib/server/eligibility.js';
import { errorCode } from '#lib/server/error-code.js';
import { confirmResubscribe } from '#lib/server/email-preference.js';
import { compose } from '#lib/server/messages.js';
import { campaignGifts, giftsOf, issueOffer, topUpOffer } from '#lib/server/offers.js';
import { findPartner, type Partner } from '#lib/server/partners.js';
import { consumeRateLimit, contactKey } from '#lib/server/rate-limit.js';
import { findReferrer, type Referrer } from '#lib/server/referrals.js';
import { textable, untextableMessage } from '#lib/server/sms-countries.js';

/**
 * A guest joining a restaurant's list: who they are, what a public form may change about a
 * guest already on it, who gets the credit, which welcome offer they hold and what they are
 * sent. The signup form parses; everything between is here.
 */

/** A checked signup. */
export interface SignupInput {
  name: string;
  /** Lowercased. */
  email: string;
  /** E.164: what the row stores and the phone match compares. */
  phone: string;
  birthdayMonth: number | null;
  birthdayDay: number | null;
  /** A partner key and a friend's code as posted: resolved again here. */
  via: string;
  ref: string;
}

/** The request facts enrollment needs: the origin links use, and who is asking. */
export interface SignupContext {
  origin: string;
  clientAddress: string;
}

/**
 * Where a restaurant's list behaves differently. The demo's list is shared by every prospect:
 * a returning number starts over (so nobody mails the last prospect's inbox), nothing is
 * credited, its caps are tighter, and a new guest's token comes back to the browser so the
 * walkthrough can continue. A real restaurant never hands the token over: it spends the gift.
 */
export interface SignupPolicy {
  /** Match a returning number to its guest; false deletes that guest instead. */
  matchesPhone: boolean;
  /** Partner codes and friends' links credit a new guest. */
  attributes: boolean;
  /** Signups per inbox and per client address an hour, and per day overall. */
  caps: { scope: string; perInbox: number; perAddress: number; perDay: number };
  /** A new guest's offer token is returned to the browser. */
  showsToken: boolean;
}

export function signupPolicy(r: Pick<Restaurant, 'id' | 'isDemo'>): SignupPolicy {
  return r.isDemo
    ? {
        matchesPhone: false,
        attributes: false,
        caps: { scope: 'demo', perInbox: 3, perAddress: 10, perDay: 300 },
        showsToken: true,
      }
    : {
        matchesPhone: true,
        attributes: true,
        caps: { scope: r.id, perInbox: 5, perAddress: 30, perDay: 5000 },
        showsToken: false,
      };
}

export interface Attribution {
  referrer: Referrer | undefined;
  partner: Partner | undefined;
}

/**
 * Who a link credits. Unknown codes credit nobody, never an error. A friend's link beats a
 * partner code: it is the more specific cause, and leaves the friend a direct guest.
 */
export async function attributionFor(
  r: Pick<Restaurant, 'id' | 'isDemo'>,
  link: { via: string; ref: string },
): Promise<Attribution> {
  if (!signupPolicy(r).attributes) return { referrer: undefined, partner: undefined };
  const referrer = link.ref ? await findReferrer(r.id, link.ref) : undefined;
  const partner = !referrer && link.via ? await findPartner(r.id, link.via) : undefined;
  return { referrer, partner };
}

/** The restaurant a signup page is printed for. */
export async function restaurantBySlug(slug: string): Promise<Restaurant | undefined> {
  if (!slug) return undefined;
  const [row] = await db().select().from(restaurant).where(eq(restaurant.slug, slug)).limit(1);
  return row;
}

/** The welcome campaign a signup page is for. Absent only on broken data. */
export async function welcomeOf(restaurantId: string): Promise<Campaign | undefined> {
  const [row] = await db()
    .select()
    .from(campaign)
    .where(and(eq(campaign.restaurantId, restaurantId), eq(campaign.type, 'welcome')))
    .limit(1);
  return row;
}

export type EnrollOutcome =
  /** The address unsubscribed: nothing changed, and a resubscribe link went out if `emailSent`. */
  | { status: 'confirm'; emailSent: boolean }
  /** A new guest, or one already on the list who is sent their welcome again. */
  | { status: 'new' | 'resent'; token: string | null; emailSent: boolean; smsSent: boolean }
  /** A cap refused: try again in an hour. */
  | { status: 'limited' }
  /** A number in a country this deployment does not text: `message` goes under the field. */
  | { status: 'untextable'; message: string }
  /** A double submit lost the race to create the guest. */
  | { status: 'conflict' }
  /** The restaurant has no welcome gift to give. */
  | { status: 'unavailable' };

/**
 * Enrolls a guest: matches them (email, then number), applies what the form may change, credits
 * a new guest, issues or adopts their welcome offer, then sends it. The guest and their offer
 * are one transaction; the sends come after it. A paused restaurant records and sends nothing.
 */
export async function enroll(
  r: Restaurant,
  input: SignupInput,
  context: SignupContext,
): Promise<EnrollOutcome> {
  // Refused before anything is read or written, so no number we cannot text is stored.
  if (!textable(input.phone)) return { status: 'untextable', message: untextableMessage() };
  const policy = signupPolicy(r);
  const welcome = await welcomeOf(r.id);
  const templates = welcome ? await campaignGifts(welcome.id) : [];
  if (!welcome || templates.length === 0) return { status: 'unavailable' };

  if (r.isDemo) await tryPurgeDemo();
  const existing = await match(r.id, input, policy);

  // The address on file, never the one typed: a phone match must not let a form fan sends
  // out to whatever addresses it is given. Every path mails, so the caps come before writes.
  // The client first: one over its cap must not add a row for every address it types.
  const inbox = await contactKey(existing?.email ?? input.email);
  const { scope, perInbox, perAddress, perDay } = policy.caps;
  const client = clientKey(context.clientAddress);
  const allowed =
    (await consumeRateLimit(`signup:${scope}:ip:${client}`, perAddress, 3600)) &&
    (await consumeRateLimit(`signup:${scope}:email:${inbox}`, perInbox, 3600)) &&
    (await consumeRateLimit(`signup:${scope}:day`, perDay, 86_400));
  if (!allowed) return { status: 'limited' };

  // Only the emailed link can clear an opt-out: a public form cannot prove the inbox is theirs.
  if (existing?.emailOptedOutAt) {
    return { status: 'confirm', emailSent: await confirmResubscribe(existing, r, context.origin) };
  }

  // Resolved before the transaction: every query inside it must go through `tx`.
  const credit = existing ? null : await attributionFor(r, input);
  const held = await db().transaction(async (tx) => {
    const guest = credit
      ? await admit(tx, r, input, policy, credit)
      : await readmit(tx, existing!, input);
    if (!guest) return null;
    const issued = await issueOffer(tx, {
      restaurantId: r.id,
      customerId: guest.id,
      campaignId: welcome.id,
      templates,
    });
    if (!issued.created) await topUpOffer(tx, issued.offer.id, templates);
    return { guest, offer: issued.offer, gifts: await giftsOf(issued.offer.id, tx) };
  });
  if (!held) return { status: 'conflict' };
  const { guest, offer, gifts } = held;

  const message = compose({ kind: 'welcome', token: offer.token, gifts }, r, guest, context.origin);
  const leg = {
    kind: 'welcome',
    restaurant: r,
    customer: guest,
    campaignId: welcome.id,
    offerId: offer.id,
    message,
  } as const;
  // One after the other: each send settles in its own transaction, and a request's one
  // connection cannot hold two at once.
  const emailed =
    sendsEmail(welcome.channels) && canEmail(r, guest)
      ? await attempt(() => deliver({ ...leg, channel: 'email' }))
      : null;
  // A new guest only: for one already on the list nobody proved the number is theirs.
  const texted =
    !existing && sendsSms(welcome.channels) && canSms(r, guest)
      ? await attempt(async () =>
          (await mayText(guest.phone, context.clientAddress))
            ? deliver({ ...leg, channel: 'sms' })
            : null,
        )
      : null;

  return {
    status: existing ? 'resent' : 'new',
    token: policy.showsToken && !existing ? offer.token : null,
    emailSent: sent(emailed),
    smsSent: sent(texted),
  };
}

const sent = (outcome: DeliveryOutcome | null) => outcome?.status === 'sent';

/** A send that throws is not a failed signup: the guest and their gift are already saved. */
async function attempt(
  send: () => Promise<DeliveryOutcome | null>,
): Promise<DeliveryOutcome | null> {
  try {
    return await send();
  } catch (e) {
    console.error(`enrollment: a welcome send failed: ${errorCode(e)}`);
    return null;
  }
}

/**
 * Welcome texts a day from every signup together: a third of the day's texts, so public
 * signups cannot spend the ones campaigns and birthdays need.
 */
export const WELCOME_TEXTS_PER_DAY = Math.floor(SMS_DAILY_CAP.global / 3);

/**
 * The welcome text's own limits, on top of the signup caps: a public form picks the number, so
 * one number gets few texts an hour and a day whatever the restaurant, and one address cannot
 * fan texts out to many numbers. A refusal skips the text; the email still goes.
 */
async function mayText(phone: string, clientAddress: string): Promise<boolean> {
  const number = await contactKey(phone);
  return (
    (await consumeRateLimit(`welcome-text:ip:${clientKey(clientAddress)}`, 5, 3600)) &&
    (await consumeRateLimit(`welcome-text:phone:${number}`, 3, 3600)) &&
    (await consumeRateLimit(`welcome-text:phone-day:${number}`, 5, 86_400)) &&
    (await consumeRateLimit('welcome-text:day', WELCOME_TEXTS_PER_DAY, 86_400))
  );
}

/** The guest already on this list: by email, then by number where the policy matches numbers. */
async function match(
  restaurantId: string,
  input: SignupInput,
  policy: SignupPolicy,
): Promise<Customer | undefined> {
  const [byEmail] = await db()
    .select()
    .from(customer)
    .where(and(eq(customer.restaurantId, restaurantId), eq(customer.email, input.email)))
    .limit(1);
  if (byEmail || !policy.matchesPhone) return byEmail;
  const [byPhone] = await db()
    .select()
    .from(customer)
    .where(and(eq(customer.restaurantId, restaurantId), eq(customer.phone, input.phone)))
    .limit(1);
  return byPhone;
}

/**
 * A guest already on the list, as this signup leaves them. Matched by number, nothing changes:
 * the form proved neither the address on file nor the number. Matched by email it may refresh
 * the name and consent, but never the phone (a destination), never the email opt-out (that needs
 * the inbox) and never a birthday already set (a movable birthday is a repeatable gift).
 * `smsOptedOutAt` only caches Twilio's block list, which re-caches on the next refusal.
 */
async function readmit(tx: Tx, existing: Customer, input: SignupInput): Promise<Customer> {
  if (existing.email !== input.email) return existing;
  const hasBirthday = existing.birthdayMonth !== null;
  const now = new Date();
  const [refreshed] = await tx
    .update(customer)
    .set({
      name: input.name,
      birthdayMonth: hasBirthday ? existing.birthdayMonth : input.birthdayMonth,
      birthdayDay: hasBirthday ? existing.birthdayDay : input.birthdayDay,
      emailConsentAt: now,
      smsConsentAt: now,
      smsOptedOutAt: null,
    })
    .where(eq(customer.id, existing.id))
    .returning();
  return refreshed;
}

/**
 * A new guest, credited to whoever brought them; credit is written here only. Undefined when a
 * double submit won the race on the email or phone index.
 */
async function admit(
  tx: Tx,
  r: Restaurant,
  input: SignupInput,
  policy: SignupPolicy,
  { referrer, partner }: Attribution,
): Promise<Customer | undefined> {
  if (!policy.matchesPhone) {
    await tx
      .delete(customer)
      .where(and(eq(customer.restaurantId, r.id), eq(customer.phone, input.phone)));
  }
  const now = new Date();
  const [created] = await tx
    .insert(customer)
    .values({
      restaurantId: r.id,
      name: input.name,
      email: input.email,
      phone: input.phone,
      birthdayMonth: input.birthdayMonth,
      birthdayDay: input.birthdayDay,
      emailConsentAt: now,
      smsConsentAt: now,
      unsubscribeToken: generateToken(),
      partnerId: partner?.id ?? null,
      referredByCustomerId: referrer?.id ?? null,
    })
    .onConflictDoNothing()
    .returning();
  return created;
}
