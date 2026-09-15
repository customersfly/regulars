import { and, count, desc, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import { csvLocalDateTime } from './csv';
import { db } from './db';
import { campaign, customer, offer, offerItem } from './db/schema';
import { guestMatches } from './customers';
import { paged, type PageRequest, type Paged } from './paging';

// One restaurant's offers, for the admin list and its CSV export. `restaurantId`
// goes into every WHERE. `offer.token` is never selected: an export carrying it
// would be a spreadsheet of working tracked links. One row per offer, not per
// gift; the gifts are joined into the Offer column.

export type OfferFilter = 'all' | 'clicked' | 'redeemed' | 'unused';

export const OFFER_FILTERS: OfferFilter[] = ['all', 'clicked', 'redeemed', 'unused'];

/** `unclicked` was the old name for `unused`; a bookmarked URL still works. */
export function parseFilter(value: string | null): OfferFilter {
  if (value === 'unclicked') return 'unused';
  return OFFER_FILTERS.includes(value as OfferFilter) ? (value as OfferFilter) : 'all';
}

export interface OfferRow {
  id: string;
  description: string;
  issuedAt: Date;
  clickedAt: Date | null;
  redeemedAt: Date | null;
  customerId: string;
  name: string;
  email: string;
  campaignName: string;
  /** How many gifts the offer carried, and whether the guest has picked one. */
  giftCount: number;
  picked: boolean;
}

/**
 * This offer's gifts as one cell: the picked gift once there is one, every
 * option until then. The `giftsToShow` rule, as SQL because this list pages
 * and exports in the database.
 */
function giftList() {
  return sql<string>`coalesce(
    (select p."description" from ${offerItem} p where p."id" = ${offer.chosenItemId}),
    (select string_agg(i."description", ' \u00b7 ' order by i."position", i."id")
     from ${offerItem} i where i."offer_id" = ${offer.id}),
    ''
  )`;
}

function filterWhere(filter: OfferFilter) {
  switch (filter) {
    case 'clicked':
      return isNotNull(offer.clickedAt);
    case 'redeemed':
      return isNotNull(offer.redeemedAt);
    case 'unused':
      return and(isNull(offer.clickedAt), isNull(offer.redeemedAt));
    default:
      return undefined;
  }
}

/** A page of offers, newest issued first. */
export async function listOffers(
  restaurantId: string,
  req: PageRequest,
  filter: OfferFilter,
  query = ''
): Promise<Paged<OfferRow>> {
  const where = and(eq(offer.restaurantId, restaurantId), filterWhere(filter), guestMatches(query));

  const [rows, [totals]] = await Promise.all([
    db
      .select({
        id: offer.id,
        description: giftList(),
        issuedAt: offer.issuedAt,
        clickedAt: offer.clickedAt,
        redeemedAt: offer.redeemedAt,
        customerId: offer.customerId,
        name: customer.name,
        email: customer.email,
        campaignName: campaign.name,
        giftCount: sql<number>`(select count(*) from ${offerItem} i where i."offer_id" = ${offer.id})::int`,
        picked: sql<boolean>`${offer.chosenItemId} is not null`
      })
      .from(offer)
      .innerJoin(customer, eq(offer.customerId, customer.id))
      .innerJoin(campaign, eq(offer.campaignId, campaign.id))
      .where(where)
      .orderBy(desc(offer.issuedAt))
      .limit(req.perPage)
      .offset(req.offset),
    // Joined for the same reason the page query is: a search reads the guest.
    db
      .select({ total: count() })
      .from(offer)
      .innerJoin(customer, eq(offer.customerId, customer.id))
      .where(where)
  ]);

  return paged(rows, Number(totals?.total ?? 0), req);
}

/** Every offer this restaurant has issued, for the CSV. Never the token. Dates in the restaurant's zone. */
export async function offerCsvRows(restaurantId: string, timezone: string): Promise<string[][]> {
  const rows = await db
    .select({
      description: giftList(),
      name: customer.name,
      email: customer.email,
      campaignName: campaign.name,
      issuedAt: offer.issuedAt,
      clickedAt: offer.clickedAt,
      redeemedAt: offer.redeemedAt
    })
    .from(offer)
    .innerJoin(customer, eq(offer.customerId, customer.id))
    .innerJoin(campaign, eq(offer.campaignId, campaign.id))
    .where(eq(offer.restaurantId, restaurantId))
    .orderBy(desc(offer.issuedAt));

  return [
    ['Offer', 'Campaign', 'Guest', 'Email', 'Issued', 'Clicked', 'Redeemed'],
    ...rows.map((r) => [
      r.description,
      r.campaignName,
      r.name,
      r.email,
      csvLocalDateTime(r.issuedAt, timezone),
      csvLocalDateTime(r.clickedAt, timezone),
      csvLocalDateTime(r.redeemedAt, timezone)
    ])
  ];
}

/** Headline numbers for the offers page, matching the owner dashboard's shape. */
export async function offerTotals(restaurantId: string) {
  const [row] = await db
    .select({
      issued: count(),
      clicked: sql<number>`count(*) filter (where ${offer.clickedAt} is not null)`,
      redeemed: sql<number>`count(*) filter (where ${offer.redeemedAt} is not null)`
    })
    .from(offer)
    .where(eq(offer.restaurantId, restaurantId));
  return {
    issued: Number(row?.issued ?? 0),
    clicked: Number(row?.clicked ?? 0),
    redeemed: Number(row?.redeemed ?? 0)
  };
}
