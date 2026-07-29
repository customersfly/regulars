import { and, eq, sql } from 'drizzle-orm';
import { db } from './db';
import { campaign, message, offerTemplate } from './db/schema';
import { offerExpiresAt } from './time';

/**
 * Campaigns and the message ledger.
 *
 * Every offer comes from a campaign. A restaurant's welcome offer is issued by
 * a permanent `welcome` campaign that points at a library template — so the
 * signup flow, the demo seed and the admin form all read and write the welcome
 * text through the same two rows instead of a column.
 */

export interface WelcomeCampaign {
  campaignId: string;
  templateId: string;
  description: string;
  /** Null means "use the restaurant's default validity". */
  expiryDays: number | null;
  channels: string;
}

/** The restaurant's welcome campaign and the text it sends, or undefined. */
export async function findWelcomeCampaign(
  restaurantId: string
): Promise<WelcomeCampaign | undefined> {
  const [row] = await db
    .select({
      campaignId: campaign.id,
      templateId: offerTemplate.id,
      description: offerTemplate.description,
      expiryDays: offerTemplate.expiryDays,
      channels: campaign.channels
    })
    .from(campaign)
    .innerJoin(offerTemplate, eq(offerTemplate.id, campaign.templateId))
    .where(and(eq(campaign.restaurantId, restaurantId), eq(campaign.type, 'welcome')))
    .limit(1);
  return row;
}

/**
 * When an offer issued now should expire, in the restaurant's own zone.
 * Structurally typed rather than importing demo.ts's `Restaurant`, which would
 * make this module and demo.ts import each other.
 */
export function offerExpiry(
  expiryDays: number | null,
  restaurant: { offerExpiryDays: number; timezone: string },
  from = new Date()
): Date {
  return offerExpiresAt(from, expiryDays ?? restaurant.offerExpiryDays, restaurant.timezone);
}

/**
 * Creates or updates a restaurant's welcome campaign and its template.
 *
 * Shared by the admin form, the owner's own `saveWelcome` action on the
 * campaigns page, and the demo self-heal, so there is one definition of "this
 * restaurant can issue welcome offers". Written to survive concurrency without
 * a transaction (neon-http has none): the insert defers to whichever request
 * created the campaign first, and both then converge on updating the same
 * template.
 */
export async function ensureWelcomeCampaign(
  restaurantId: string,
  values: { name?: string; description: string; expiryDays?: number | null; channels?: string }
): Promise<void> {
  const name = values.name ?? 'Welcome offer';
  const existing = await findWelcomeCampaign(restaurantId);

  // Only what the caller actually asked to change. `expiryDays ?? null` would
  // clear a template's override on every save that doesn't mention it — and
  // the admin form never mentions it, so editing a restaurant's name would
  // quietly reset how long its welcome offer lasts.
  const templateValues = {
    name,
    description: values.description,
    ...(values.expiryDays === undefined ? {} : { expiryDays: values.expiryDays })
  };

  if (existing) {
    await db
      .update(offerTemplate)
      .set(templateValues)
      .where(eq(offerTemplate.id, existing.templateId));
    if (values.channels && values.channels !== existing.channels) {
      await db
        .update(campaign)
        .set({ channels: values.channels })
        .where(eq(campaign.id, existing.campaignId));
    }
    return;
  }

  const [template] = await db
    .insert(offerTemplate)
    .values({
      restaurantId,
      name,
      description: values.description,
      expiryDays: values.expiryDays ?? null
    })
    .returning({ id: offerTemplate.id });

  let created;
  try {
    created = await db
      .insert(campaign)
      .values({
        restaurantId,
        type: 'welcome',
        name,
        templateId: template.id,
        channels: values.channels ?? 'email',
        status: 'active'
      })
      // A concurrent request may have created the welcome campaign between the
      // lookup above and here; the partial unique index arbitrates and we defer.
      // `where` here is the arbiter predicate — it has to match the index's own
      // (`on conflict (restaurant_id) where type = 'welcome' do nothing`), or
      // Postgres can't tell which index to infer.
      .onConflictDoNothing({
        target: [campaign.restaurantId],
        where: sql`type = 'welcome'`
      })
      .returning({ id: campaign.id });
  } catch (e) {
    // Losing the race is handled below; this is the other way out — a real
    // error, with the template already committed and nothing pointing at it.
    // The admin create path would sweep it up by deleting the restaurant, but
    // the demo self-heal keeps its restaurant, so there the orphan is forever.
    try {
      await db.delete(offerTemplate).where(eq(offerTemplate.id, template.id));
    } catch (cleanup) {
      console.error('offers: could not remove an orphaned welcome template', cleanup);
    }
    throw e;
  }

  if (created.length === 0) {
    // They won. Point the surviving campaign's template at this text so the
    // caller's intent still lands, and drop the template we no longer need.
    const winner = await findWelcomeCampaign(restaurantId);
    if (winner) {
      await db
        .update(offerTemplate)
        .set(templateValues)
        .where(eq(offerTemplate.id, winner.templateId));
    }
    await db.delete(offerTemplate).where(eq(offerTemplate.id, template.id));
  }
}

export interface MessageRecord {
  channel: 'email' | 'sms';
  /** Which message in the campaign's sequence; see `message.kind`. */
  kind: 'initial' | 'reminder' | 'review-request';
  recipient: string;
  status: 'pending' | 'sent' | 'failed' | 'skipped';
  // Required, because the ledger only holds guest messages: every one of them
  // is to a customer of a restaurant, sent by a campaign.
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
 * whether or not we managed to write it down, and losing the response to a
 * logging failure would be the worse outcome.
 */
export async function recordMessage(record: MessageRecord): Promise<void> {
  try {
    await db.insert(message).values({
      ...record,
      sentAt: record.status === 'sent' ? new Date() : null
    });
  } catch (e) {
    console.error(`message: could not record ${record.channel} ${record.kind}`, e);
  }
}

/**
 * A scheduled send about one specific offer. `offerId` is required because it
 * is half the claim key — a stage with no offer has nothing to be at-most-once
 * about.
 */
export interface MessageClaim {
  channel: 'email' | 'sms';
  kind: 'reminder' | 'review-request';
  recipient: string;
  restaurantId: string;
  customerId: string;
  campaignId: string;
  offerId: string;
}

/**
 * Takes the right to send, by writing the ledger row before the send happens.
 * Returns the row id, or null when this stage was already claimed.
 *
 * Deliberately the opposite of `recordMessage` in two ways. It runs first
 * rather than last, because a scheduled job that sends and then records will
 * re-send forever if the record fails. And it **throws** on a database error:
 * a claim we could not write is a send we must not make.
 *
 * Note that *any* existing row blocks, including a failed one. The cron must
 * not re-mail a bad address every hour; re-sending a failure is the admin's
 * decision, not the schedule's.
 */
export async function claimMessage(claim: MessageClaim): Promise<string | null> {
  const [row] = await db
    .insert(message)
    .values({ ...claim, status: 'pending' })
    // The `where` is the arbiter predicate, not a filter: it has to match
    // `message_scheduled_send_uq`'s own predicate verbatim or Postgres cannot
    // work out which index to infer the conflict from.
    .onConflictDoNothing({
      target: [message.offerId, message.kind, message.channel],
      where: sql`kind <> 'initial'`
    })
    .returning({ id: message.id });
  return row?.id ?? null;
}

/**
 * One recipient of one broadcast run.
 *
 * `runId` is required because it *is* the claim: naming the execution is what
 * separates "this run already reached Alice" from "Alice has been reached
 * before". Requiring it in the type is what stops a future caller quietly
 * dropping it, which is the failure mode a separate claim table would have
 * guarded against — see decisions.md, "A broadcast is a run, and the run names
 * the claim".
 *
 * `kind` is `'initial'` because a blast's first message is an initial one like
 * any other; `campaign.type` already records that it was a blast.
 */
export interface BroadcastClaim {
  channel: 'email';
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
 * Takes the right to mail one recipient in one run. Returns the row id, or null
 * when this run already reached them.
 *
 * Throws on a database error, exactly like `claimMessage` and for the same
 * reason: a claim we could not write is a send we must not make.
 */
export async function claimBroadcastMessage(claim: BroadcastClaim): Promise<string | null> {
  const [row] = await db
    .insert(message)
    .values({ ...claim, status: 'pending' })
    // Arbiter predicate, not a filter — it has to imply
    // `message_broadcast_claim_uq`'s own predicate or Postgres cannot work out
    // which index to infer the conflict from.
    .onConflictDoNothing({
      target: [message.runId, message.customerId, message.channel],
      where: sql`run_id is not null`
    })
    .returning({ id: message.id });
  return row?.id ?? null;
}

/**
 * Gives back a claim that was never spent.
 *
 * The *only* legitimate caller is a send the provider declined on our own
 * limits, where nothing went out and the recipient is still owed their mail.
 * Settling those `failed` instead would drop them from the run permanently,
 * because the drain's anti-join tests whether a row exists, not its status.
 *
 * Never use this for a send that failed on its merits — a bad address must stay
 * in the ledger, or the next tick simply tries it again forever.
 */
export async function releaseClaim(id: string): Promise<void> {
  try {
    await db.delete(message).where(eq(message.id, id));
  } catch (e) {
    // Leaves a `pending` row, which the stale sweep will settle as failed. That
    // costs one recipient their mail; throwing here would cost the whole batch.
    console.error(`offers: releasing claim ${id} failed: ${e instanceof Error ? e.message : e}`);
  }
}

/**
 * Settles a claimed row once the provider has answered. Never throws, for the
 * same reason `recordMessage` doesn't: the mail either went or it didn't, and
 * losing that fact is better than losing the run. A swallowed failure leaves a
 * stuck 'pending' row, which is a send that didn't happen twice — visible, and
 * the safer direction to fail in.
 *
 * Leaves `attempts` alone: the claim starts it at 1, and bumping it belongs to
 * whatever retries a failure later.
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
    console.error(`message: could not settle ${id} as ${outcome.status}`, e);
  }
}
