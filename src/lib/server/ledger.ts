import { eq, sql } from 'drizzle-orm';
import { db } from './db';
import { message } from './db/schema';
import { logError } from './log';

/**
 * The message ledger: one row per campaign send, per channel. Scheduled sends
 * claim a row before calling a provider; the welcome records one afterwards.
 * `delivery.ts` is the one caller that settles them.
 */

/** One row per channel, so a guest reached on both holds two. */
export type Channel = 'email' | 'sms';

/** The stages the hourly sequence sends about an offer. Each is one row per offer per channel. */
export type ScheduledKind = 'reminder' | 'review-request' | 'referral-invite';

/** Which message in the campaign's sequence; see `message.kind`. */
export type MessageKind = 'initial' | ScheduledKind;

export interface MessageRecord {
  channel: Channel;
  kind: MessageKind;
  recipient: string;
  status: 'pending' | 'sent' | 'failed' | 'skipped';
  restaurantId: string;
  customerId: string;
  campaignId: string;
  /** Absent for an announcement broadcast, which carries no offer. */
  offerId?: string | null;
  providerId?: string | null;
  error?: string | null;
}

/**
 * Records one send attempt. Never throws: a message that went out is a fact
 * whether or not we managed to write it down.
 */
export async function recordMessage(record: MessageRecord): Promise<void> {
  try {
    await db.insert(message).values({
      ...record,
      sentAt: record.status === 'sent' ? new Date() : null
    });
  } catch (e) {
    logError(`message: could not record ${record.channel} ${record.kind}`, e);
  }
}

/** A scheduled send about one specific offer. `offerId` is half the claim key. */
export interface ScheduledClaim {
  channel: Channel;
  kind: ScheduledKind;
  recipient: string;
  restaurantId: string;
  customerId: string;
  campaignId: string;
  offerId: string;
}

/**
 * Takes the right to send by writing the ledger row before the send happens.
 * Returns the row id, or null when this stage was already claimed. Throws on a
 * database error: a claim we could not write is a send we must not make.
 * Any existing row blocks, including a failed one; re-sending a failure is the
 * admin's decision.
 */
export async function claimScheduledMessage(claim: ScheduledClaim): Promise<string | null> {
  const [row] = await db
    .insert(message)
    .values({ ...claim, status: 'pending' })
    // Arbiter predicate, not a filter: it must match `message_scheduled_send_uq`'s.
    .onConflictDoNothing({
      target: [message.offerId, message.kind, message.channel],
      where: sql`kind <> 'initial'`
    })
    .returning({ id: message.id });
  return row?.id ?? null;
}

/**
 * One recipient of one campaign run: a broadcast's, a birthday's or a reward's.
 * `runId` is the claim: it separates "this run already reached Alice" from
 * "Alice has been reached before". `channel` is part of the key, so a recipient
 * on 'both' holds one row per channel.
 */
export interface RunClaim {
  channel: Channel;
  kind: 'initial';
  recipient: string;
  restaurantId: string;
  customerId: string;
  campaignId: string;
  runId: string;
  /** Null for an announcement, which carries no offer. */
  offerId?: string | null;
}

/**
 * Takes the right to reach one recipient in one run. Returns the row id, or
 * null when this run already reached them. Throws on a database error, like
 * `claimScheduledMessage`.
 */
export async function claimRunMessage(claim: RunClaim): Promise<string | null> {
  const [row] = await db
    .insert(message)
    .values({ ...claim, status: 'pending' })
    // Arbiter predicate, not a filter: it must imply `message_broadcast_claim_uq`'s.
    .onConflictDoNothing({
      target: [message.runId, message.customerId, message.channel],
      where: sql`run_id is not null`
    })
    .returning({ id: message.id });
  return row?.id ?? null;
}

/**
 * Gives back a claim that was never spent. Only for a send the provider
 * declined on our own limits; a send that failed on its merits must stay in the
 * ledger, or the next tick tries it again forever.
 */
export async function releaseClaim(id: string): Promise<void> {
  try {
    await db.delete(message).where(eq(message.id, id));
  } catch (e) {
    // Leaves a `pending` row the stale sweep settles as failed; throwing would cost the batch.
    logError(`message: could not release claim ${id}`, e);
  }
}

/**
 * Settles a claimed row once the provider has answered. Never throws; a stuck
 * 'pending' row is the safer failure. Leaves `attempts` alone: bumping it
 * belongs to whatever retries a failure later.
 */
export async function settleMessage(
  id: string,
  outcome: {
    /** 'skipped' when the claim was taken but the send became inappropriate. */
    status: 'sent' | 'failed' | 'skipped';
    providerId?: string | null;
    error?: string | null;
  }
): Promise<void> {
  try {
    await db
      .update(message)
      .set({
        status: outcome.status,
        providerId: outcome.providerId ?? null,
        error: outcome.error ?? null,
        sentAt: outcome.status === 'sent' ? new Date() : null
      })
      .where(eq(message.id, id));
  } catch (e) {
    logError(`message: could not settle ${id} as ${outcome.status}`, e);
  }
}
