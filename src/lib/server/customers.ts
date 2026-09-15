import { and, count, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import { csvDate } from './csv';
import { db } from './db';
import { customer, offer, partner } from './db/schema';
import { paged, type PageRequest, type Paged } from './paging';

/**
 * One restaurant's guest list, for the admin. `restaurantId` goes into every
 * WHERE here. The column lists are explicit and must stay that way:
 * `customer.unsubscribeToken` is a live credential for /unsubscribe and
 * /resubscribe, and `select().from(customer)` would leak it into a page
 * payload and a spreadsheet.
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
 * A page of guests, newest signup first, with each one's offer history. The
 * aggregate runs against the page's ids rather than a join that cannot be
 * limited before it fans out.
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
 * A guest search: a case-insensitive substring of name, email or phone. Blank
 * matches everyone; `%` and `_` are escaped. Shared with `offer-list.ts`.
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

/** A birthday as `MM-DD`, or empty: there is no year to render. */
function birthday(month: number | null, day: number | null): string {
  if (month === null || day === null) return '';
  return `${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** The whole list, unpaginated, for the CSV: no offer aggregate and no limit. */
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
    // UTC (`csvDate`), unlike the offers export: consent instants are audit
    // evidence, and no column here is a calendar date the owner picked.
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
