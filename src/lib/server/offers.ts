import { and, asc, eq, isNull, or, sql } from 'drizzle-orm';
import { generateToken } from '#lib/server/codes.js';
import { db, type Db, type Tx } from '#lib/server/db/index.js';
import { offer, offerItem, offerTemplate, type Offer } from '#lib/server/db/schema.js';

/**
 * Issuing offers and reading their gifts. One offer per guest per send (`offer_customer_send_uq`
 * on the run, else the reward, else the campaign); a second issue for the same send adopts the
 * first. Gifts are snapshots of templates, so a later edit never changes what was promised.
 */

/** A template as issuing reads it: an `offer_template` row satisfies it. */
export type GiftTemplate = Pick<
  typeof offerTemplate.$inferSelect,
  'id' | 'position' | 'description' | 'promoCode' | 'orderingUrl'
>;

/** One gift inside an offer, in the order the guest was given them. */
export interface OfferGift {
  id: string;
  description: string;
  promoCode: string | null;
  /** This gift's own online destination; null means the restaurant's ordering page. */
  orderingUrl: string | null;
}

export interface IssueTarget {
  restaurantId: string;
  customerId: string;
  campaignId: string;
  /** The broadcast or birthday run; leave out for the welcome and rewards. */
  runId?: string | null;
  /** The referral reward this offer pays. */
  rewardId?: string | null;
  /** The gifts to snapshot, at least one. */
  templates: GiftTemplate[];
}

/** A campaign's live gifts in their set order: what its next offer carries. */
export async function campaignGifts(campaignId: string, q: Db | Tx = db()) {
  return q
    .select({
      id: offerTemplate.id,
      position: offerTemplate.position,
      description: offerTemplate.description,
      promoCode: offerTemplate.promoCode,
      orderingUrl: offerTemplate.orderingUrl,
    })
    .from(offerTemplate)
    .where(and(eq(offerTemplate.campaignId, campaignId), isNull(offerTemplate.retiredAt)))
    .orderBy(asc(offerTemplate.position), asc(offerTemplate.createdAt));
}

/**
 * The guest's offer for this send: inserted with its gift snapshots in one transaction (a
 * savepoint inside `q` when `q` is one), or, when the send already has an offer, that offer
 * untouched (`created: false`). Throws for an empty `templates`: an offer with no gifts is a
 * link that leads nowhere.
 */
export async function issueOffer(
  q: Db | Tx,
  { templates, ...target }: IssueTarget,
): Promise<{ offer: Offer; created: boolean }> {
  if (templates.length === 0) throw new Error('issueOffer: an offer needs at least one gift');
  return q.transaction(async (tx) => {
    const [created] = await tx
      .insert(offer)
      .values({
        token: generateToken(),
        restaurantId: target.restaurantId,
        customerId: target.customerId,
        campaignId: target.campaignId,
        runId: target.runId ?? null,
        rewardId: target.rewardId ?? null,
      })
      .onConflictDoNothing()
      .returning();
    if (created) {
      await tx.insert(offerItem).values(templates.map((t) => snapshot(created.id, t)));
      return { offer: created, created: true };
    }
    // The send's key, as `offer_customer_send_uq` computes it.
    const [held] = await tx
      .select()
      .from(offer)
      .where(
        and(
          eq(offer.customerId, target.customerId),
          sql`coalesce(${offer.runId}, ${offer.rewardId}, ${offer.campaignId}) = ${target.runId ?? target.rewardId ?? target.campaignId}`,
        ),
      )
      .limit(1);
    if (!held) throw new Error('issueOffer: the send is taken by an offer that is gone');
    return { offer: held, created: false };
  });
}

const snapshot = (offerId: string, t: GiftTemplate) => ({
  offerId,
  templateId: t.id,
  position: t.position,
  description: t.description,
  promoCode: t.promoCode,
  orderingUrl: t.orderingUrl,
});

/**
 * Adds the gifts the offer does not hold yet, only while nothing is picked. The pick is checked
 * in the same statement, so a pick landing between a read and this write still wins.
 */
export async function topUpOffer(
  q: Db | Tx,
  offerId: string,
  templates: GiftTemplate[],
): Promise<void> {
  if (templates.length === 0) return;
  const rows = templates.map(
    (t) =>
      sql`(${crypto.randomUUID()}, ${t.id}, ${t.position}::integer, ${t.description}, ${t.promoCode}, ${t.orderingUrl})`,
  );
  await q.execute(sql`
    insert into ${offerItem} ("id", "offer_id", "template_id", "position", "description", "promo_code", "ordering_url")
    select v.id, ${offerId}, v.template_id, v.position, v.description, v.promo_code, v.ordering_url
    from (values ${sql.join(rows, sql`, `)}) as v (id, template_id, position, description, promo_code, ordering_url)
    where not exists (select 1 from ${offer} where ${offer.id} = ${offerId} and ${offer.chosenItemId} is not null)
    on conflict ("offer_id", "template_id") do nothing
  `);
}

/** The offer's gifts in the order given: every one while the guest can choose, the pick alone after. */
export async function giftsOf(offerId: string, q: Db | Tx = db()): Promise<OfferGift[]> {
  return q
    .select({
      id: offerItem.id,
      description: offerItem.description,
      promoCode: offerItem.promoCode,
      orderingUrl: offerItem.orderingUrl,
    })
    .from(offerItem)
    .innerJoin(offer, eq(offer.id, offerItem.offerId))
    .where(
      and(
        eq(offerItem.offerId, offerId),
        or(isNull(offer.chosenItemId), eq(offer.chosenItemId, offerItem.id)),
      ),
    )
    .orderBy(asc(offerItem.position), asc(offerItem.id));
}
