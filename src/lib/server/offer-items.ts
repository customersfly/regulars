import { asc, eq, sql, type SQL } from 'drizzle-orm';
import { generateToken } from './codes';
import { db } from './db';
import { offer, offerItem } from './db/schema';
import { uniqueViolationConstraint } from './validation';

/**
 * The gifts inside one offer, and the writes that touch them. The guest picks
 * one: the first door tapped on any gift writes `chosen_item_id` in the same
 * statement that stamps the door. Nothing is stamped on an item.
 * See docs/decisions.md, "A welcome offers several gifts".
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
export type PlannedItem = Omit<OfferItemSnapshot, 'id'>;

/** The offer row an issue produced, with the gifts inside it. */
export interface IssuedOfferRow {
  id: string;
  token: string;
  items: OfferItemSnapshot[];
}

/**
 * The `offer_item` rows `from` names, as a JSON array in the order the guest
 * was given them; the id is the tiebreak for a stable order. `from` must name
 * them `i`.
 */
function itemsJson(from: SQL) {
  return sql<OfferItemSnapshot[]>`coalesce((
    select json_agg(json_build_object(
      'id', i."id",
      'templateId', i."template_id",
      'position', i."position",
      'description', i."description",
      'promoCode', i."promo_code",
      'orderingUrl', i."ordering_url"
    ) order by i."position", i."id")
    from ${from}
  ), '[]'::json)`;
}

/**
 * This offer's gifts as a JSON column, for a select that already has `offer`
 * in scope. A correlated subquery so callers keep one row per offer. Pair it
 * with `parseItems`.
 */
export function offerItemsJson() {
  return itemsJson(sql`${offerItem} i where i."offer_id" = ${offer.id}`);
}

/** Whatever `offerItemsJson` came back as, as real snapshots. */
export function parseItems(raw: OfferItemSnapshot[] | string | null): OfferItemSnapshot[] {
  if (!raw) return [];
  // A driver configured without the json type parser hands back the text.
  const rows: OfferItemSnapshot[] = typeof raw === 'string' ? JSON.parse(raw) : raw;
  return rows.map((item) => ({ ...item, position: Number(item.position) }));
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
 * The gift this offer is, once there is one answer: the pick, or the only gift
 * an offer of one carries. Null while the guest still has a choice. The
 * single-gift case is read, not stored: `chosen_item_id` is set only by a door tap.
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
 * every option until then. Every surface that renders an offer's text goes
 * through this.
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

/** Whose offer, and for which send: `runId` is a run's, absent for the welcome. */
interface IssueTarget {
  restaurantId: string;
  customerId: string;
  campaignId: string;
  runId?: string | null;
}

/**
 * Issues an offer and its gifts as one statement: an offer with no items is a
 * `/go` link that 404s at the guest.
 */
async function issueOffer(
  values: IssueTarget & { token: string },
  items: PlannedItem[]
): Promise<IssuedOfferRow> {
  if (items.length === 0) throw new Error('issueOffer: an offer needs at least one gift');
  const offerId = crypto.randomUUID();

  const result = await db.execute<{ token: string; items: OfferItemSnapshot[] | string }>(sql`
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
    select o."token", ${itemsJson(sql`i`)} as "items"
    from o
  `);

  const row = result.rows[0];
  return { id: offerId, token: row.token, items: parseItems(row.items) };
}

/**
 * Issues a guest's offer for one send, or adopts the one a concurrent request
 * issued first: `offer_customer_active_uq` allows one per guest per send, and
 * when the insert hits it, `existing` looks the holder up. The index is matched
 * by name, which is why it keeps that name. A token collision, vanishingly
 * rare, retries with a fresh token.
 */
export async function issueOrAdopt<T>(
  target: IssueTarget,
  items: PlannedItem[],
  existing: () => Promise<T | undefined>
): Promise<{ created: IssuedOfferRow } | { adopted: T }> {
  for (let attempt = 1; ; attempt++) {
    try {
      return { created: await issueOffer({ ...target, token: generateToken() }, items) };
    } catch (e) {
      const constraint = uniqueViolationConstraint(e);
      if (constraint === null) throw e;
      if (constraint.includes('offer_customer_active')) {
        const found = await existing();
        // Conflicted a moment ago and gone now: deleted from under us. The
        // caller's next attempt inserts cleanly.
        if (found === undefined) throw e;
        return { adopted: found };
      }
      if (attempt >= 3) throw e;
    }
  }
}

/**
 * Adds any of these gifts the offer does not already hold, while the guest has
 * not yet picked. The pick condition is in the statement, so a pick landing
 * between a read and this write still wins. It never removes a gift.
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
