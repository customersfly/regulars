import { and, asc, eq, isNull, or, sql } from 'drizzle-orm';
import { db } from './db';
import { offer, offerItem } from './db/schema';

/**
 * The gifts inside one offer, and the writes that touch them.
 *
 * An offer is the guest's grant and an `offer_item` is one gift they may pick:
 * a welcome offer carries every active welcome template as an option, and a
 * birthday or broadcast offer exactly one (decisions.md §52). The guest picks
 * **one** — the first door they tap on any gift is the pick, recorded on the
 * offer as `chosen_item_id` in the same statement that stamps the door — and
 * from then on the offer is that gift and nothing else.
 *
 * Nothing is stamped on an item. The engagement stamps stay the offer's, and
 * mean exactly what they meant when an offer was one gift, which is why no
 * counter, window or claim needed widening for a set.
 */

/** One gift as stored, ready to render. */
export interface OfferItemSnapshot {
  id: string;
  templateId: string;
  position: number;
  description: string;
  /** The literal code the guest uses at the ordering checkout, when there is one. */
  promoCode: string | null;
  /** This gift's own online destination; null means the restaurant's ordering page. */
  orderingUrl: string | null;
}

/** One gift to issue: a template, and the text to freeze onto the item. */
export interface PlannedItem {
  templateId: string;
  position: number;
  description: string;
  promoCode: string | null;
  orderingUrl: string | null;
}

/** The offer row an issue produced, with the gifts inside it. */
export interface IssuedOfferRow {
  id: string;
  token: string;
  items: OfferItemSnapshot[];
}

/** What `offer_item` rows look like coming back through `json_agg`. */
interface RawItem {
  id: string;
  templateId: string;
  position: number;
  description: string;
  promoCode: string | null;
  orderingUrl: string | null;
}

function reviveItem(raw: RawItem): OfferItemSnapshot {
  return {
    id: raw.id,
    templateId: raw.templateId,
    position: Number(raw.position),
    description: raw.description,
    promoCode: raw.promoCode,
    orderingUrl: raw.orderingUrl
  };
}

/**
 * This offer's gifts as a JSON column, for a select that already has `offer` in
 * scope.
 *
 * A correlated subquery rather than a join, because every caller — the two
 * sequence due-queries, the retry worklist, the offer page — selects one row
 * per *offer* and would otherwise have to regroup a fanned-out result set by
 * hand. Ordered by position with the id as the tiebreak, so two gifts written
 * in the same millisecond still come back in one stable order.
 *
 * Pair it with `parseItems`.
 */
export function offerItemsJson() {
  return sql<RawItem[]>`coalesce((
    select json_agg(json_build_object(
      'id', i."id",
      'templateId', i."template_id",
      'position', i."position",
      'description', i."description",
      'promoCode', i."promo_code",
      'orderingUrl', i."ordering_url"
    ) order by i."position", i."id")
    from ${offerItem} i
    where i."offer_id" = ${offer.id}
  ), '[]'::json)`;
}

/** Whatever `offerItemsJson` came back as, as real snapshots. */
export function parseItems(raw: RawItem[] | string | null): OfferItemSnapshot[] {
  if (!raw) return [];
  // Both drivers parse a `json` column into a value, but a driver configured
  // without that type parser hands back the text — cheap to survive, and the
  // alternative is a page that throws on a working offer.
  const rows: RawItem[] = typeof raw === 'string' ? JSON.parse(raw) : raw;
  return rows.map(reviveItem);
}

/** This offer's gifts, in the order the guest was given them. */
export async function listOfferItems(offerId: string): Promise<OfferItemSnapshot[]> {
  return db
    .select({
      id: offerItem.id,
      templateId: offerItem.templateId,
      position: offerItem.position,
      description: offerItem.description,
      promoCode: offerItem.promoCode,
      orderingUrl: offerItem.orderingUrl
    })
    .from(offerItem)
    .where(eq(offerItem.offerId, offerId))
    .orderBy(asc(offerItem.position), asc(offerItem.id));
}

/**
 * The gift this offer *is*, once there is one answer: the gift the guest
 * picked, or the only gift an offer of one carries. Null while the guest still
 * has a choice to make.
 *
 * The single-gift case is read rather than stored. `chosen_item_id` is written
 * by a door tap and nothing else, so it is set exactly when the offer is
 * engaged — for an offer of one as for an offer of five — and a guest whose
 * one-gift offer is topped up with a second option before they have used it
 * still gets to choose.
 */
export function chosenOf<T extends { id: string }>(
  items: T[],
  chosenItemId: string | null
): T | null {
  if (chosenItemId !== null) return items.find((item) => item.id === chosenItemId) ?? null;
  return items.length === 1 ? items[0] : null;
}

/**
 * The gifts to put in front of the guest: the pick alone once there is one,
 * every option until then.
 *
 * Every surface that renders an offer's text goes through this — the page, the
 * re-sent welcome, the reminder, a retry, the demo — so a guest who picked the
 * dessert is never shown the starter again anywhere. Most of those can only
 * ever see an unpicked offer (a reminder is due only while the offer is
 * unengaged, and a pick is an engagement), but they route through it anyway
 * so none of them depends on remembering why.
 */
export function giftsToShow<T extends { id: string }>(
  items: T[],
  chosenItemId: string | null
): T[] {
  const chosen = chosenOf(items, chosenItemId);
  return chosen ? [chosen] : items;
}

/** The `(…), (…)` tuple list one insert's gifts become. */
function itemValues(offerId: string, items: PlannedItem[]) {
  return sql.join(
    items.map(
      (item) =>
        sql`(${crypto.randomUUID()}, ${offerId}, ${item.templateId}, ${item.position}::integer, ${item.description}, ${item.promoCode}, ${item.orderingUrl})`
    ),
    sql`, `
  );
}

/**
 * Issues an offer and its gifts as one statement.
 *
 * Both halves or neither: an offer with no items is a `/go` link that 404s at
 * the guest, and the only thing that would heal it is the guest signing up
 * again. The unique-violation error surfaces unchanged, so callers keep telling
 * an `offer_customer_active_uq` race (adopt the concurrent row) apart from a
 * token collision (retry) exactly as they did — see `uniqueViolationConstraint`.
 *
 * At least one gift is required. A caller with none has a campaign whose whole
 * offer set is retired, which is a provisioning fault rather than an offer to
 * mint empty.
 */
export async function issueOffer(
  values: {
    token: string;
    restaurantId: string;
    customerId: string;
    campaignId: string;
    runId?: string | null;
  },
  items: PlannedItem[]
): Promise<IssuedOfferRow> {
  if (items.length === 0) throw new Error('issueOffer: an offer needs at least one gift');
  const offerId = crypto.randomUUID();

  const result = await db.execute<{ token: string; items: RawItem[] | string }>(sql`
    with o as (
      insert into ${offer} ("id", "token", "restaurant_id", "customer_id", "campaign_id", "run_id")
      values (${offerId}, ${values.token}, ${values.restaurantId}, ${values.customerId},
              ${values.campaignId}, ${values.runId ?? null})
      returning "id", "token"
    ), i as (
      insert into ${offerItem}
        ("id", "offer_id", "template_id", "position", "description", "promo_code", "ordering_url")
      values ${itemValues(offerId, items)}
      returning "id", "template_id", "position", "description", "promo_code", "ordering_url"
    )
    select o."token", coalesce((
      select json_agg(json_build_object(
        'id', i."id",
        'templateId', i."template_id",
        'position', i."position",
        'description', i."description",
        'promoCode', i."promo_code",
        'orderingUrl', i."ordering_url"
      ) order by i."position", i."id") from i
    ), '[]'::json) as "items"
    from o
  `);

  const row = result.rows[0];
  return { id: offerId, token: row.token, items: parseItems(row.items) };
}

/**
 * Adds any of these gifts the offer does not already hold — while the guest
 * has not yet picked.
 *
 * The top-up path: a guest who signs up again after the owner adds a fourth
 * welcome offer finds the fourth among their options, rather than being
 * refused a second offer by `offer_customer_active_uq`. Idempotent through
 * `offer_item_offer_template_uq`, so two concurrent signups cannot double
 * anything.
 *
 * Once the guest has picked, nothing is added. One welcome offer per guest is
 * the promise, and a pick is that offer; a new option appearing under a gift
 * already used would be a second one. The condition is in the statement, so a
 * pick landing between a caller's read and this write still wins.
 *
 * It never *removes* a gift. A retired offer stops going out to new guests;
 * taking one back off a guest still choosing would be withdrawing something
 * they were promised.
 */
export async function ensureOfferItems(offerId: string, items: PlannedItem[]): Promise<void> {
  if (items.length === 0) return;
  await db.execute(sql`
    insert into ${offerItem}
      ("id", "offer_id", "template_id", "position", "description", "promo_code", "ordering_url")
    select * from (values ${itemValues(offerId, items)})
      as v ("id", "offer_id", "template_id", "position", "description", "promo_code", "ordering_url")
    where not exists (
      select 1 from ${offer} where "id" = ${offerId} and "chosen_item_id" is not null
    )
    on conflict ("offer_id", "template_id") do nothing
  `);
}

/**
 * The item belongs to this offer — the check both door writes carry.
 *
 * The offer is named by the URL's token and the item by a form body, so this is
 * what stops a posted id from someone else's offer becoming this guest's pick.
 * In the statement rather than before it, so there is no window between them.
 */
export function itemBelongsTo(itemId: string) {
  return sql`exists (
    select 1 from ${offerItem}
    where ${offerItem.id} = ${itemId} and ${offerItem.offerId} = ${offer.id}
  )`;
}

/**
 * The online door on one gift: the pick, and the offer's first click with it.
 *
 * One conditional UPDATE, because neon-http has no transactions and the pick
 * and the click must not come apart: it lands only while the offer is unpicked
 * or already picked *this* gift. A repeat tap on the pick matches and changes
 * nothing (first click wins); a tap on another gift after a pick matches no
 * row, and the caller refuses it.
 *
 * Returns whether the tap was accepted. A database failure counts as accepted:
 * the guest is on their way to place an order, and our bookkeeping failing is
 * not a reason to stop them.
 */
export async function stampClick(offerId: string, itemId: string): Promise<boolean> {
  try {
    const updated = await db
      .update(offer)
      .set({ chosenItemId: itemId, clickedAt: sql`coalesce(${offer.clickedAt}, now())` })
      .where(
        and(
          eq(offer.id, offerId),
          or(isNull(offer.chosenItemId), eq(offer.chosenItemId, itemId)),
          itemBelongsTo(itemId)
        )
      )
      .returning({ id: offer.id });
    return updated.length > 0;
  } catch (e) {
    console.error('offer click stamp failed', e);
    return true;
  }
}
