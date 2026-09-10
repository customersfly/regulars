import { count, desc, eq, inArray, sql } from 'drizzle-orm';
import { csvDate } from './csv';
import { db } from './db';
import { campaign, customer, offer } from './db/schema';
import { PARTNER_TYPE } from './offers';
import { paged, type PageRequest, type Paged } from './paging';

/**
 * One restaurant's guest list, for the admin.
 *
 * `restaurantId` is the first argument and goes into every WHERE here, never
 * into a lookup the caller then trusts — the same rule `broadcasts.ts` is built
 * on. Nothing in this module accepts an id from a request body.
 *
 * The column lists below are explicit and must stay that way.
 * `customer.unsubscribeToken` is a live credential: it is the whole
 * authentication for the public /unsubscribe page *and* for /resubscribe, so
 * `select().from(customer)` would put a working opt-out link for every guest
 * into a page payload and a downloadable spreadsheet. The re-subscribe half is
 * the worse leak of the two: it puts mail back on an address whose owner
 * stopped it, which is the exact thing decisions.md §19 exists to prevent.
 */

/** Everything the list and the export agree on, minus the aggregate. */
const columns = {
  id: customer.id,
  name: customer.name,
  email: customer.email,
  phone: customer.phone,
  birthdayMonth: customer.birthdayMonth,
  birthdayDay: customer.birthdayDay,
  emailConsentAt: customer.emailConsentAt,
  emailOptedOutAt: customer.emailOptedOutAt,
  smsConsentAt: customer.smsConsentAt,
  smsOptedOutAt: customer.smsOptedOutAt,
  createdAt: customer.createdAt
};

export interface CustomerRow {
  id: string;
  name: string;
  email: string;
  phone: string;
  birthdayMonth: number | null;
  birthdayDay: number | null;
  emailConsentAt: Date;
  emailOptedOutAt: Date | null;
  smsConsentAt: Date | null;
  smsOptedOutAt: Date | null;
  createdAt: Date;
  offersIssued: number;
  offersClicked: number;
  offersRedeemed: number;
  /**
   * The partner sign this guest joined from, or null for one who joined at the
   * restaurant itself — which is most of them (decisions.md §52).
   */
  joinedVia: string | null;
}

/**
 * A page of guests, newest signup first, with each one's offer history.
 *
 * Two round trips for the page and one for the total, rather than a join that
 * cannot be limited before it fans out: the page query is exactly
 * `customer_restaurant_created_idx`, and the aggregate then runs against the
 * twenty-five ids it returned.
 */
export async function listCustomers(
  restaurantId: string,
  req: PageRequest
): Promise<Paged<CustomerRow>> {
  const where = eq(customer.restaurantId, restaurantId);

  const [rows, [totals]] = await Promise.all([
    db
      .select(columns)
      .from(customer)
      .where(where)
      .orderBy(desc(customer.createdAt))
      .limit(req.perPage)
      .offset(req.offset),
    db.select({ total: count() }).from(customer).where(where)
  ]);

  const stats = await offerStats(rows.map((r) => r.id));
  return paged(
    rows.map((r) => ({ ...r, ...(stats.get(r.id) ?? EMPTY_STATS) })),
    Number(totals?.total ?? 0),
    req
  );
}

const EMPTY_STATS = { offersIssued: 0, offersClicked: 0, offersRedeemed: 0, joinedVia: null };

/**
 * Offer counts for a page of guests, in one grouped query — plus which partner
 * sign brought them, if one did.
 *
 * `joinedVia` rides along rather than running a query of its own: this join
 * already has every one of the guest's offers in hand, and which door they came
 * through is a property of the campaign that issued their first one. Filtered
 * to `type = 'partner'` so it is null for the great majority of guests, who
 * joined at the table — "the restaurant itself" is the absence of a sign, not a
 * sign of its own.
 */
async function offerStats(customerIds: string[]) {
  if (customerIds.length === 0) return new Map<string, typeof EMPTY_STATS>();
  const rows = await db
    .select({
      customerId: offer.customerId,
      issued: count(),
      clicked: sql<number>`count(*) filter (where ${offer.clickedAt} is not null)`,
      redeemed: sql<number>`count(*) filter (where ${offer.redeemedAt} is not null)`,
      joinedVia: signName()
    })
    .from(offer)
    .innerJoin(campaign, eq(campaign.id, offer.campaignId))
    .where(inArray(offer.customerId, customerIds))
    .groupBy(offer.customerId);
  return new Map(
    rows.map((r) => [
      r.customerId,
      {
        offersIssued: Number(r.issued),
        offersClicked: Number(r.clicked),
        offersRedeemed: Number(r.redeemed),
        joinedVia: r.joinedVia
      }
    ])
  );
}

/**
 * The name of the partner sign a guest joined from, aggregated over their
 * offers — `min` by issue order, so a guest who later received a second sign's
 * offer still reads as brought by the first. Null when no sign issued any of
 * them.
 */
const signName = () =>
  sql<
    string | null
  >`(array_agg(${campaign.name} order by ${offer.issuedAt}) filter (where ${campaign.type} = ${PARTNER_TYPE}))[1]`;

/** A birthday as `MM-DD`, or empty — there is no year to render. */
function birthday(month: number | null, day: number | null): string {
  if (month === null || day === null) return '';
  return `${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * The whole list, unpaginated, for the CSV. Deliberately not the same query as
 * the page: an export has no offer aggregate (that is what the offers export is
 * for) and no limit.
 */
export async function customerCsvRows(restaurantId: string): Promise<string[][]> {
  const [rows, signs] = await Promise.all([
    db
      .select(columns)
      .from(customer)
      .where(eq(customer.restaurantId, restaurantId))
      .orderBy(desc(customer.createdAt)),
    // Which sign brought each guest, over the whole list rather than a page —
    // the same expression the list uses, so the export and the screen cannot
    // disagree about who a partner brought.
    db
      .select({ customerId: offer.customerId, joinedVia: signName() })
      .from(offer)
      .innerJoin(campaign, eq(campaign.id, offer.campaignId))
      .where(eq(offer.restaurantId, restaurantId))
      .groupBy(offer.customerId)
  ]);
  const joinedVia = new Map(signs.map((s) => [s.customerId, s.joinedVia]));

  return [
    [
      'Name',
      'Email',
      'Phone',
      'Birthday',
      'Signed up',
      'Joined via',
      'Email consent',
      'Email opted out',
      'SMS consent',
      'SMS opted out'
    ],
    // Deliberately UTC (`csvDate`), unlike the offers export: signup and
    // consent instants are audit evidence, where the unambiguous `Z` is worth
    // more than a familiar-looking day, and no column here is a calendar date
    // the owner picked. See decisions.md §22.
    ...rows.map((r) => [
      r.name,
      r.email,
      r.phone,
      birthday(r.birthdayMonth, r.birthdayDay),
      csvDate(r.createdAt),
      // The partner sign they scanned, or empty for the great majority who
      // joined at the restaurant itself.
      joinedVia.get(r.id) ?? '',
      csvDate(r.emailConsentAt),
      csvDate(r.emailOptedOutAt),
      csvDate(r.smsConsentAt),
      csvDate(r.smsOptedOutAt)
    ])
  ];
}
