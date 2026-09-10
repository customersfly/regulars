import { asc, eq, sql } from 'drizzle-orm';
import { db } from './db';
import { offer, offerItem } from './db/schema';

/**
 * The gifts inside one offer, and the four writes that touch them.
 *
 * An offer is the guest's grant and an `offer_item` is a gift inside it: a
 * welcome offer hands over every active welcome template at once, a birthday or
 * broadcast offer exactly one (decisions.md §52). Everything in here is raw SQL
 * for one reason — **each of these has to be a single statement.** neon-http
 * has no interactive transactions, so a JS-level "stamp the item, then stamp
 * the offer" would leave, on any crash or timeout between the two, a gift the
 * guest has used sitting under an offer that still reads unengaged: the
 * reminder would tell them to use what they already used, and the review
 * request would never fire. A data-modifying CTE makes item and roll-up land
 * together or not at all.
 *
 * The roll-up direction is always item-first: the parent is written only when
 * an item write actually landed (`exists (select 1 from item)`), so a second
 * tap on an already-used gift changes nothing anywhere.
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
  clickedAt: Date | null;
  redeemedAt: Date | null;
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
  clickedAt: string | null;
  redeemedAt: string | null;
}

const asDate = (value: string | null) => (value === null ? null : new Date(value));

/** Revives the timestamps `json_agg` hands back as strings. */
function reviveItem(raw: RawItem): OfferItemSnapshot {
  return {
    id: raw.id,
    templateId: raw.templateId,
    position: Number(raw.position),
    description: raw.description,
    promoCode: raw.promoCode,
    orderingUrl: raw.orderingUrl,
    clickedAt: asDate(raw.clickedAt),
    redeemedAt: asDate(raw.redeemedAt)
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
 * Pair it with `parseItems`: the timestamps arrive as ISO strings.
 */
export function offerItemsJson() {
  return sql<RawItem[]>`coalesce((
    select json_agg(json_build_object(
      'id', i."id",
      'templateId', i."template_id",
      'position', i."position",
      'description', i."description",
      'promoCode', i."promo_code",
      'orderingUrl', i."ordering_url",
      'clickedAt', i."clicked_at",
      'redeemedAt', i."redeemed_at"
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
      orderingUrl: offerItem.orderingUrl,
      clickedAt: offerItem.clickedAt,
      redeemedAt: offerItem.redeemedAt
    })
    .from(offerItem)
    .where(eq(offerItem.offerId, offerId))
    .orderBy(asc(offerItem.position), asc(offerItem.id));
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
      returning "id", "template_id", "position", "description", "promo_code", "ordering_url",
                "clicked_at", "redeemed_at"
    )
    select o."token", coalesce((
      select json_agg(json_build_object(
        'id', i."id",
        'templateId', i."template_id",
        'position', i."position",
        'description', i."description",
        'promoCode', i."promo_code",
        'orderingUrl', i."ordering_url",
        'clickedAt', i."clicked_at",
        'redeemedAt', i."redeemed_at"
      ) order by i."position", i."id") from i
    ), '[]'::json) as "items"
    from o
  `);

  const row = result.rows[0];
  return { id: offerId, token: row.token, items: parseItems(row.items) };
}

/**
 * Adds any of these gifts the offer does not already hold.
 *
 * The top-up path, and the reason a guest who signs up again after the owner
 * adds a fourth welcome offer receives the fourth on the offer they already
 * hold rather than being refused a second offer by `offer_customer_active_uq`.
 * Idempotent through `offer_item_offer_template_uq`, so two concurrent signups
 * cannot double anything.
 *
 * It deliberately never *removes* a gift. A retired offer stops going out to
 * new guests; taking one back off a guest already holding it would be
 * withdrawing something they were promised.
 */
export async function ensureOfferItems(offerId: string, items: PlannedItem[]): Promise<void> {
  if (items.length === 0) return;
  await db.execute(sql`
    insert into ${offerItem}
      ("id", "offer_id", "template_id", "position", "description", "promo_code", "ordering_url")
    values ${itemValues(offerId, items)}
    on conflict ("offer_id", "template_id") do nothing
  `);
}

/**
 * First click on one gift, and the offer's roll-up with it.
 *
 * First click wins per gift, and the stamp never blocks the redirect — the
 * guest is on their way to place an order, and our bookkeeping losing a race is
 * not their problem.
 */
export async function stampItemClick(offerId: string, itemId: string): Promise<void> {
  try {
    await db.execute(sql`
      with item as (
        update ${offerItem} set "clicked_at" = now()
        where "id" = ${itemId} and "offer_id" = ${offerId} and "clicked_at" is null
        returning "id"
      )
      update ${offer} set "clicked_at" = now()
      where "id" = ${offerId} and "clicked_at" is null and exists (select 1 from item)
    `);
  } catch (e) {
    console.error('offer click stamp failed', e);
  }
}

export type RedeemOutcome = { ok: true; redeemedAt: Date } | { ok: false; reason: 'redeemed' };

/**
 * Marks one gift redeemed in store, exactly once.
 *
 * One-time use is enforced here and nowhere else: a conditional UPDATE that
 * lands only while that gift's `redeemed_at` is still null. Two taps a
 * millisecond apart produce one stamp and one refusal, whichever order the
 * database takes them in — and a guest holding three gifts redeems each of
 * them once, which is why the condition is on the item rather than the offer.
 *
 * The offer's own `redeemed_at` follows in the same statement when it was still
 * null, so it carries the *first* redemption and keeps meaning what every
 * counter and the review request's trigger read it as meaning.
 *
 * Nothing else happens in here, deliberately. The old redemption sent the
 * review request inline and awaited it (decisions.md §29); the request is the
 * hourly sequence's job now, keyed on the earlier of the two engagement
 * signals (`engagedAt` in sending.ts). Keeping this to the one write is what
 * lets the offer page answer in the time a tap deserves.
 *
 * Today the only refusal is "already redeemed" — offers never expire (§40) —
 * and the union is kept so a future reason lands on the callers as a type error
 * rather than a wrong sentence.
 */
export async function redeemOfferItem(offerId: string, itemId: string): Promise<RedeemOutcome> {
  const redeemedAt = new Date();
  // The app's clock, not the database's, and passed to both writes: the page
  // turns this into an *age* against the same clock (`ageOf`), so a skew
  // between worker and database would distort the countdown staff are watching.
  const stamp = redeemedAt.toISOString();
  const result = await db.execute<{ id: string }>(sql`
    with item as (
      update ${offerItem} set "redeemed_at" = ${stamp}::timestamptz
      where "id" = ${itemId} and "offer_id" = ${offerId} and "redeemed_at" is null
      returning "id"
    ), parent as (
      update ${offer} set "redeemed_at" = ${stamp}::timestamptz
      where "id" = ${offerId} and "redeemed_at" is null and exists (select 1 from item)
      returning "id"
    )
    select "id" from item
  `);

  if (result.rows.length === 0) return { ok: false, reason: 'redeemed' };
  return { ok: true, redeemedAt };
}
