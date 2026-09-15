import { and, count, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import { csvDate } from './csv';
import { db } from './db';
import { customer, offer, partner } from './db/schema';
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

/**
 * Everything the list and the export agree on, minus the aggregate.
 *
 * `partnerName` needs `partner` left-joined on `customer.partner_id`, which both
 * queries below do — the name, never the key or the id, because it is what an
 * admin reads and what the export's "Joined via" column says.
 */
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
  createdAt: customer.createdAt,
  partnerName: partner.name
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
  /** The partner code this guest joined through; null for the restaurant's own tables. */
  partnerName: string | null;
  offersIssued: number;
  offersClicked: number;
  offersRedeemed: number;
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
  req: PageRequest,
  query = ''
): Promise<Paged<CustomerRow>> {
  const where = and(eq(customer.restaurantId, restaurantId), guestMatches(query));

  const [rows, [totals]] = await Promise.all([
    db
      .select(columns)
      .from(customer)
      .leftJoin(partner, eq(partner.id, customer.partnerId))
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

const EMPTY_STATS = { offersIssued: 0, offersClicked: 0, offersRedeemed: 0 };

/**
 * A guest search: a case-insensitive substring of the name, the email or the
 * phone number, which are the three things an admin on a call is told. Blank
 * matches everyone. `%` and `_` are escaped, so a search for "50%" is a search
 * for those characters rather than a pattern. Exported for `offer-list.ts`,
 * which searches the same three columns of the guest an offer went to.
 */
export function guestMatches(query: string) {
  const q = query.trim();
  if (!q) return undefined;
  const pattern = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  return or(
    ilike(customer.name, pattern),
    ilike(customer.email, pattern),
    ilike(customer.phone, pattern)
  );
}

/** Reads `?q=` into a search, capped so a pasted essay is not a query. */
export function parseQuery(url: URL): string {
  return (url.searchParams.get('q') ?? '').trim().slice(0, 100);
}

/** Offer counts for a page of guests, in one grouped query. */
async function offerStats(customerIds: string[]) {
  if (customerIds.length === 0) return new Map<string, typeof EMPTY_STATS>();
  const rows = await db
    .select({
      customerId: offer.customerId,
      issued: count(),
      clicked: sql<number>`count(*) filter (where ${offer.clickedAt} is not null)`,
      redeemed: sql<number>`count(*) filter (where ${offer.redeemedAt} is not null)`
    })
    .from(offer)
    .where(inArray(offer.customerId, customerIds))
    .groupBy(offer.customerId);
  return new Map(
    rows.map((r) => [
      r.customerId,
      {
        offersIssued: Number(r.issued),
        offersClicked: Number(r.clicked),
        offersRedeemed: Number(r.redeemed)
      }
    ])
  );
}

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
  const rows = await db
    .select(columns)
    .from(customer)
    .leftJoin(partner, eq(partner.id, customer.partnerId))
    .where(eq(customer.restaurantId, restaurantId))
    .orderBy(desc(customer.createdAt));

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
      r.partnerName ?? '',
      csvDate(r.emailConsentAt),
      csvDate(r.emailOptedOutAt),
      csvDate(r.smsConsentAt),
      csvDate(r.smsOptedOutAt)
    ])
  ];
}
