import { and, count, desc, eq, ilike, inArray, isNotNull, isNull, or, sql } from 'drizzle-orm';
import { csvDate, csvLocalDateTime } from './csv';
import { db } from './db';
import { campaign, customer, offer, offerItem, partner } from './db/schema';
import { callWasFirstClick } from './use-rule';

/**
 * One restaurant's guests and offers, for the admin lists and their CSVs.
 * `restaurantId` goes into every WHERE. Column lists are explicit and must
 * stay so: `customer.unsubscribeToken` and `offer.token` are live credentials,
 * and a bare `select()` would leak them into a page payload and a spreadsheet.
 */

// Paging. Page state lives in the URL, so a re-run load keeps the admin where they were.

export const DEFAULT_PER_PAGE = 25;

export interface PageRequest {
  page: number;
  perPage: number;
  offset: number;
}

export interface Paged<T> {
  rows: T[];
  total: number;
  page: number;
  perPage: number;
}

/** Reads `?page=`, clamping unusable values to 1. A page past the end is kept: it renders empty. */
export function parsePage(url: URL, perPage: number = DEFAULT_PER_PAGE): PageRequest {
  const raw = Number(url.searchParams.get('page'));
  const page = Number.isInteger(raw) && raw >= 1 ? raw : 1;
  return { page, perPage, offset: (page - 1) * perPage };
}

/** The total comes from its own `count()`: a window count returns no rows past the end. */
export function paged<T>(rows: T[], total: number, req: PageRequest): Paged<T> {
  return { rows, total, page: req.page, perPage: req.perPage };
}

// Search.

/** Reads `?q=`, capped so a pasted essay is not a query. */
export function parseQuery(url: URL): string {
  return (url.searchParams.get('q') ?? '').trim().slice(0, 100);
}

/** Only what a typed phone number is made of, with at least three digits in it. */
const PHONE_LIKE = /^(?=(?:\D*\d){3})[\d\s()+.-]+$/;

/**
 * A case-insensitive substring of name, email or phone; blank matches everyone.
 * A query that looks like a phone number is also matched by its digits alone,
 * so "(617) 555-1933", the way the console shows it, finds "+16175551933".
 */
function guestMatches(query: string) {
  const q = query.trim();
  if (!q) return undefined;
  const pattern = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  return or(
    ilike(customer.name, pattern),
    ilike(customer.email, pattern),
    ilike(customer.phone, pattern),
    ...(PHONE_LIKE.test(q) ? [ilike(customer.phone, `%${q.replace(/\D/g, '')}%`)] : [])
  );
}

// Customers.

const customerColumns = {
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
  /** The partner code this guest joined through; null for the restaurant's own tables. */
  partnerName: partner.name
};

/**
 * A page of guests, newest signup first, with each one's offer counts. The
 * counts are a second query over the page's ids: a join cannot be limited
 * before it fans out.
 */
export async function listCustomers(restaurantId: string, req: PageRequest, query = '') {
  const where = and(eq(customer.restaurantId, restaurantId), guestMatches(query));

  const [rows, [totals]] = await Promise.all([
    db
      .select(customerColumns)
      .from(customer)
      .leftJoin(partner, eq(partner.id, customer.partnerId))
      .where(where)
      .orderBy(desc(customer.createdAt))
      .limit(req.perPage)
      .offset(req.offset),
    db.select({ total: count() }).from(customer).where(where)
  ]);

  const ids = rows.map((r) => r.id);
  const stats = ids.length
    ? await db
        .select({
          customerId: offer.customerId,
          issued: count(),
          clicked: count(offer.clickedAt),
          redeemed: count(offer.redeemedAt)
        })
        .from(offer)
        .where(inArray(offer.customerId, ids))
        .groupBy(offer.customerId)
    : [];
  const byCustomer = new Map(stats.map((s) => [s.customerId, s]));

  return paged(
    rows.map((r) => {
      const s = byCustomer.get(r.id);
      return {
        ...r,
        offersIssued: s?.issued ?? 0,
        offersClicked: s?.clicked ?? 0,
        offersRedeemed: s?.redeemed ?? 0
      };
    }),
    totals.total,
    req
  );
}

export type CustomerRow = Awaited<ReturnType<typeof listCustomers>>['rows'][number];

/** A birthday as `MM-DD`: there is no year to render. */
function birthday(month: number | null, day: number | null): string {
  if (month === null || day === null) return '';
  return `${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Every guest, for the CSV. Times in UTC: consent instants are audit evidence. */
export async function customerCsvRows(restaurantId: string): Promise<string[][]> {
  const rows = await db
    .select(customerColumns)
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

// Offers: one row per offer, its gifts joined into one cell.

export const OFFER_FILTERS = ['all', 'clicked', 'redeemed', 'unused'] as const;
export type OfferFilter = (typeof OFFER_FILTERS)[number];

export function parseFilter(value: string | null): OfferFilter {
  return OFFER_FILTERS.find((f) => f === value) ?? 'all';
}

function filterWhere(filter: OfferFilter) {
  switch (filter) {
    case 'clicked':
      return isNotNull(offer.clickedAt);
    case 'redeemed':
      return isNotNull(offer.redeemedAt);
    case 'unused':
      return and(isNull(offer.clickedAt), isNull(offer.redeemedAt));
    case 'all':
      return undefined;
  }
}

/** The picked gift once there is one, every option until then: `giftsToShow`, in SQL. */
const giftList = sql<string>`coalesce(
  (select p."description" from ${offerItem} p where p."id" = ${offer.chosenItemId}),
  (select string_agg(i."description", ' · ' order by i."position", i."id")
   from ${offerItem} i where i."offer_id" = ${offer.id}),
  ''
)`;

/** A page of offers, newest issued first. */
export async function listOffers(
  restaurantId: string,
  req: PageRequest,
  filter: OfferFilter,
  query = ''
) {
  const where = and(eq(offer.restaurantId, restaurantId), filterWhere(filter), guestMatches(query));

  const [rows, [totals]] = await Promise.all([
    db
      .select({
        id: offer.id,
        description: giftList,
        issuedAt: offer.issuedAt,
        clickedAt: offer.clickedAt,
        calledAt: offer.calledAt,
        // The page says one tap once: the click row is left out when it was the call.
        calledFirst: callWasFirstClick,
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
    // Joined because a search reads the guest.
    db
      .select({ total: count() })
      .from(offer)
      .innerJoin(customer, eq(offer.customerId, customer.id))
      .where(where)
  ]);

  return paged(rows, totals.total, req);
}

export type OfferRow = Awaited<ReturnType<typeof listOffers>>['rows'][number];

/** Every offer, for the CSV, in the restaurant's zone. */
export async function offerCsvRows(restaurantId: string, timezone: string): Promise<string[][]> {
  const rows = await db
    .select({
      description: giftList,
      name: customer.name,
      email: customer.email,
      campaignName: campaign.name,
      issuedAt: offer.issuedAt,
      clickedAt: offer.clickedAt,
      calledAt: offer.calledAt,
      redeemedAt: offer.redeemedAt
    })
    .from(offer)
    .innerJoin(customer, eq(offer.customerId, customer.id))
    .innerJoin(campaign, eq(offer.campaignId, campaign.id))
    .where(eq(offer.restaurantId, restaurantId))
    .orderBy(desc(offer.issuedAt));

  // A call is also a click, so "Clicked" is set whenever "Called" is.
  return [
    ['Offer', 'Campaign', 'Guest', 'Email', 'Issued', 'Clicked', 'Called', 'Redeemed'],
    ...rows.map((r) => [
      r.description,
      r.campaignName,
      r.name,
      r.email,
      csvLocalDateTime(r.issuedAt, timezone),
      csvLocalDateTime(r.clickedAt, timezone),
      csvLocalDateTime(r.calledAt, timezone),
      csvLocalDateTime(r.redeemedAt, timezone)
    ])
  ];
}

/** Issued, clicked and redeemed across every offer this restaurant has sent. */
export async function offerTotals(restaurantId: string) {
  const [row] = await db
    .select({
      issued: count(),
      clicked: count(offer.clickedAt),
      redeemed: count(offer.redeemedAt)
    })
    .from(offer)
    .where(eq(offer.restaurantId, restaurantId));
  return row;
}
