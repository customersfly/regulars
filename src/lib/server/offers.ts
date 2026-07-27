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
 * Shared by the admin form and the demo self-heal so there is one definition of
 * "this restaurant can issue welcome offers". Written to survive concurrency
 * without a transaction (neon-http has none): the insert defers to whichever
 * request created the campaign first, and both then converge on updating the
 * same template.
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
  /**
   * Set only by a fan-out claiming one recipient for one run; see the column
   * comment on `message.runKey`. Leaving it unset means "no deduplication",
   * which is what every direct send wants.
   */
  runKey?: string | null;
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
