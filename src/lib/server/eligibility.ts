import {
  and,
  eq,
  inArray,
  isNull,
  notExists,
  or,
  sql,
  type SQL,
  type SQLWrapper,
} from 'drizzle-orm';
import { QueryBuilder } from 'drizzle-orm/pg-core';
import { sendsEmail, sendsSms } from '#lib/sms.js';
import {
  customer,
  message,
  offer,
  restaurant,
  type Channel,
  type Channels,
  type MessageKind,
} from '#lib/server/db/schema.js';
import { isEmailConfigured } from '#lib/server/email/send.js';
import { isSmsConfigured } from '#lib/server/sms/send.js';
import { usedWhere } from '#lib/server/use-rule.js';

/**
 * Who may be sent what. Each rule a job applies to a selected row has its SQL form here too,
 * so a selection and a re-check cannot disagree. Row forms are structurally typed: pass only
 * the columns you selected. SQL forms read the `customer`, `restaurant` and `offer` tables in
 * scope.
 */

export { sendsEmail, sendsSms };

/** A paused restaurant keeps its signup page and offers but sends nothing automated. */
export function isPaused(r: { pausedAt: Date | null }): boolean {
  return r.pausedAt !== null;
}

/** Follow-ups, birthdays and broadcasts: never for a paused or demo restaurant. */
export function sendsAutomations(r: { pausedAt: Date | null; isDemo: boolean }): boolean {
  return !isPaused(r) && !r.isDemo;
}

/** Email is opt-out: no email opt-out on file. */
export function emailReachableRow(c: { emailOptedOutAt: Date | null }): boolean {
  return c.emailOptedOutAt === null;
}

/** SMS is opt-in: consent given and no STOP cached. */
export function smsReachableRow(c: {
  smsConsentAt: Date | null;
  smsOptedOutAt: Date | null;
}): boolean {
  return c.smsConsentAt !== null && c.smsOptedOutAt === null;
}

/** An automated email may go to this guest now. Says nothing about SMS. */
export function canEmail(
  r: { pausedAt: Date | null },
  c: { emailOptedOutAt: Date | null },
): boolean {
  return !isPaused(r) && emailReachableRow(c);
}

/** An automated text may go to this guest now. */
export function canSms(
  r: { pausedAt: Date | null },
  c: { smsConsentAt: Date | null; smsOptedOutAt: Date | null },
): boolean {
  return !isPaused(r) && smsReachableRow(c);
}

/** `emailReachableRow` over `customer`. */
export function emailReachable(): SQL {
  return isNull(customer.emailOptedOutAt);
}

/** `smsReachableRow` over `customer`. */
export function smsReachable(): SQL {
  return sql`(${customer.smsConsentAt} is not null and ${customer.smsOptedOutAt} is null)`;
}

/** `restaurant` is not paused. */
export function restaurantSends(): SQL {
  return isNull(restaurant.pausedAt);
}

/** `sendsAutomations` over `restaurant`. */
export function restaurantAutomates(): SQL {
  return sql`(${restaurant.pausedAt} is null and not ${restaurant.isDemo})`;
}

/**
 * Reachable on at least one channel the send uses. OR, not AND: a guest who unsubscribed from
 * email but consented to texts is still a recipient of a send on both. An undialable number is
 * the sender's problem (a `skipped` row), not a smaller audience.
 */
export function reachableOn(channels: Channels): SQL {
  const arms = [
    sendsEmail(channels) ? emailReachable() : undefined,
    sendsSms(channels) ? smsReachable() : undefined,
  ];
  return or(...arms) ?? sql`false`;
}

/** The channels a sender can send on: false drops one, SQL keeps it for the rows it matches. */
export interface OpenChannels {
  email: boolean;
  sms: boolean | SQL;
}

/** The channels this deployment has a provider for. */
export function configuredChannels(): OpenChannels {
  return { email: isEmailConfigured(), sms: isSmsConfigured() };
}

/** "This guest has no row on `channel` yet", as the caller defines it. */
export type NotReached = (channel: Channel) => SQL;

// Owed on one channel: the send uses it, the guest takes it there, and nothing was sent yet.
// `channels` is a campaign's value, or a column for a query spanning campaigns.
function owedVia(channel: Channel, channels: Channels | SQLWrapper, notReached: NotReached): SQL {
  const reachable = channel === 'email' ? emailReachable() : smsReachable();
  if (typeof channels === 'string') {
    const sends = channel === 'email' ? sendsEmail(channels) : sendsSms(channels);
    return sends ? sql`(${reachable} and ${notReached(channel)})` : sql`false`;
  }
  return sql`(${inArray(channels, [channel, 'both'])} and ${reachable} and ${notReached(channel)})`;
}

/**
 * Owed on SOME open channel: a guest whose email went out is still owed their text. A closed
 * channel's rows are left out, or they would win every page and hold it.
 */
export function owedOn(
  channels: Channels | SQLWrapper,
  notReached: NotReached,
  open: OpenChannels = { email: true, sms: true },
): SQL {
  const arms: SQL[] = [];
  if (open.email) arms.push(owedVia('email', channels, notReached));
  if (open.sms === true) arms.push(owedVia('sms', channels, notReached));
  else if (open.sms) arms.push(sql`(${owedVia('sms', channels, notReached)} and ${open.sms})`);
  return arms.length > 0 ? sql`(${sql.join(arms, sql` or `)})` : sql`false`;
}

/** `owedOn`'s arms one by one, as selected columns. */
export function owedColumns(channels: Channels | SQLWrapper, notReached: NotReached) {
  return {
    owesEmail: sql<boolean>`${owedVia('email', channels, notReached)}`,
    owesSms: sql<boolean>`${owedVia('sms', channels, notReached)}`,
  };
}

const qb = new QueryBuilder();

/** `NotReached` for a run: the guest in scope has no row on the channel in `runId`. */
export function notSentInRun(runId: string | SQLWrapper): NotReached {
  return (channel) =>
    notExists(
      qb
        .select({ one: sql`1` })
        .from(message)
        .where(
          and(
            eq(message.runId, runId),
            eq(message.customerId, customer.id),
            eq(message.channel, channel),
          ),
        ),
    );
}

/**
 * `NotReached` for a follow-up stage: the offer in scope has no `kind` row on the channel, in
 * any status. A failed row blocks too: sending it again is a person's call.
 */
export function notSentForOffer(kind: MessageKind): NotReached {
  return (channel) =>
    notExists(
      qb
        .select({ one: sql`1` })
        .from(message)
        .where(
          and(eq(message.offerId, offer.id), eq(message.kind, kind), eq(message.channel, channel)),
        ),
    );
}

/** Why an offer's own state rules a send out; null means it does not. */
export type OfferBlock = 'offer-used' | 'offer-unused';

/** The stages that follow a visit rather than chase one. */
const followsUse = (kind: MessageKind) => kind === 'review-request' || kind === 'referral-invite';

/**
 * Whether the offer still deserves this message. A review request or invite needs the guest to
 * have engaged (either door); everything else that carries the offer needs neither door used.
 */
export function offerBlocksSend(
  kind: MessageKind,
  stamps: { clickedAt: Date | null; redeemedAt: Date | null },
): OfferBlock | null {
  const engaged = stamps.clickedAt !== null || stamps.redeemedAt !== null;
  if (followsUse(kind)) return engaged ? null : 'offer-unused';
  return engaged ? 'offer-used' : null;
}

/** `offerBlocksSend(kind, offer) === null` over `offer`. */
export function offerAwaits(kind: MessageKind): SQL {
  if (followsUse(kind)) return usedWhere('both');
  return sql`(${offer.clickedAt} is null and ${offer.redeemedAt} is null)`;
}

/** A restaurant without a Google review URL has no review to ask for. */
export function canRequestReview(r: {
  pausedAt: Date | null;
  googleReviewUrl: string | null;
}): boolean {
  return !isPaused(r) && Boolean(r.googleReviewUrl);
}
