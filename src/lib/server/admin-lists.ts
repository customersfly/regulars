import {
  and,
  asc,
  count,
  desc,
  eq,
  ilike,
  isNotNull,
  isNull,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { csvLocal, csvUtc } from '#lib/server/csv.js';
import { db } from '#lib/server/db/index.js';
import {
  campaign,
  customer,
  demoLead,
  jobRun,
  offer,
  offerItem,
  partner,
  type Restaurant,
} from '#lib/server/db/schema.js';

/**
 * One restaurant's guests and offers, and the demo leads, for the console's lists and CSVs.
 * Column lists are explicit and must stay so: `customer.unsubscribe_token` and `offer.token`
 * are live credentials, and a bare `select()` would put them in a page or a spreadsheet.
 */

export const PER_PAGE = 25;

export const offsetOf = (page: number) => (Math.max(1, page) - 1) * PER_PAGE;

/** Only what a typed phone number is made of, with at least three digits. */
const PHONE_LIKE = /^(?=(?:\D*\d){3})[\d\s()+.-]+$/;

/**
 * Name, email or phone containing the query, any case; blank matches everyone. A query that
 * looks like a phone number also matches by its digits, so "(617) 555-1933" finds +16175551933.
 */
export function guestMatches(query: string): SQL | undefined {
  const q = query.trim();
  if (!q) return undefined;
  const pattern = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  return or(
    ilike(customer.name, pattern),
    ilike(customer.email, pattern),
    ilike(customer.phone, pattern),
    ...(PHONE_LIKE.test(q) ? [ilike(customer.phone, `%${q.replace(/\D/g, '')}%`)] : []),
  );
}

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
  /** The partner code the guest joined through; null for the restaurant's own tables. */
  partnerName: partner.name,
};

/** A page of guests, newest first, each with how many of their offers were clicked or redeemed. */
export async function listCustomers(restaurantId: string, query = '', page = 1) {
  const where = and(eq(customer.restaurantId, restaurantId), guestMatches(query));
  const [rows, [{ total }]] = await Promise.all([
    db()
      .select({
        ...customerColumns,
        clicked: sql<number>`(select count(*) from ${offer} o where o.customer_id = ${customer.id} and o.clicked_at is not null)::int`,
        redeemed: sql<number>`(select count(*) from ${offer} o where o.customer_id = ${customer.id} and o.redeemed_at is not null)::int`,
      })
      .from(customer)
      .leftJoin(partner, eq(partner.id, customer.partnerId))
      .where(where)
      .orderBy(desc(customer.createdAt), desc(customer.id))
      .limit(PER_PAGE)
      .offset(offsetOf(page)),
    db().select({ total: count() }).from(customer).where(where),
  ]);
  return { rows, total, page, perPage: PER_PAGE };
}

/** A birthday as MM-DD: there is no year. */
function birthday(month: number | null, day: number | null): string {
  if (month === null || day === null) return '';
  return `${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Every guest, for the CSV. Times in UTC. */
export async function customerCsv(restaurantId: string): Promise<string[][]> {
  const rows = await db()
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
      'SMS opted out',
    ],
    ...rows.map((r) => [
      r.name,
      r.email,
      r.phone,
      birthday(r.birthdayMonth, r.birthdayDay),
      csvUtc(r.createdAt),
      r.partnerName ?? '',
      csvUtc(r.emailConsentAt),
      csvUtc(r.emailOptedOutAt),
      csvUtc(r.smsConsentAt),
      csvUtc(r.smsOptedOutAt),
    ]),
  ];
}

export const OFFER_FILTERS = ['all', 'clicked', 'redeemed', 'unused'] as const;
export type OfferFilter = (typeof OFFER_FILTERS)[number];

const FILTERS: Record<OfferFilter, SQL | undefined> = {
  all: undefined,
  clicked: isNotNull(offer.clickedAt),
  redeemed: isNotNull(offer.redeemedAt),
  unused: and(isNull(offer.clickedAt), isNull(offer.redeemedAt)),
};

/** The picked gift once there is one, every option until then. */
const gifts = sql<string>`coalesce(
  (select p.description from ${offerItem} p where p.id = ${offer.chosenItemId}),
  (select string_agg(i.description, ' · ' order by i.position, i.id) from ${offerItem} i where i.offer_id = ${offer.id}),
  ''
)`;

/** A page of offers, newest issued first. */
export async function listOffers(
  restaurantId: string,
  { query = '', page = 1, filter = 'all' }: { query?: string; page?: number; filter?: OfferFilter },
) {
  const where = and(eq(offer.restaurantId, restaurantId), FILTERS[filter], guestMatches(query));
  const [rows, [{ total }]] = await Promise.all([
    db()
      .select({
        id: offer.id,
        gifts,
        giftCount: sql<number>`(select count(*) from ${offerItem} i where i.offer_id = ${offer.id})::int`,
        picked: sql<boolean>`${offer.chosenItemId} is not null`,
        issuedAt: offer.issuedAt,
        clickedAt: offer.clickedAt,
        calledAt: offer.calledAt,
        redeemedAt: offer.redeemedAt,
        name: customer.name,
        email: customer.email,
        campaignName: campaign.name,
      })
      .from(offer)
      .innerJoin(customer, eq(customer.id, offer.customerId))
      .innerJoin(campaign, eq(campaign.id, offer.campaignId))
      .where(where)
      .orderBy(desc(offer.issuedAt), desc(offer.id))
      .limit(PER_PAGE)
      .offset(offsetOf(page)),
    // Joined because a search reads the guest.
    db()
      .select({ total: count() })
      .from(offer)
      .innerJoin(customer, eq(customer.id, offer.customerId))
      .where(where),
  ]);
  return { rows, total, page, perPage: PER_PAGE };
}

/** Issued, clicked and redeemed across every offer the restaurant has sent. */
export async function offerTotals(restaurantId: string) {
  const [totals] = await db()
    .select({
      issued: count(),
      clicked: count(offer.clickedAt),
      redeemed: count(offer.redeemedAt),
    })
    .from(offer)
    .where(eq(offer.restaurantId, restaurantId));
  return totals;
}

/** Every offer, for the CSV, in the restaurant's zone. A call also writes the click. */
export async function offerCsv(r: Pick<Restaurant, 'id' | 'timezone'>): Promise<string[][]> {
  const rows = await db()
    .select({
      gifts,
      campaignName: campaign.name,
      name: customer.name,
      email: customer.email,
      issuedAt: offer.issuedAt,
      clickedAt: offer.clickedAt,
      calledAt: offer.calledAt,
      redeemedAt: offer.redeemedAt,
    })
    .from(offer)
    .innerJoin(customer, eq(customer.id, offer.customerId))
    .innerJoin(campaign, eq(campaign.id, offer.campaignId))
    .where(eq(offer.restaurantId, r.id))
    .orderBy(desc(offer.issuedAt));
  const local = (value: Date | null) => csvLocal(value, r.timezone);
  return [
    ['Offer', 'Campaign', 'Guest', 'Email', 'Issued', 'Clicked', 'Called', 'Redeemed'],
    ...rows.map((o) => [
      o.gifts,
      o.campaignName,
      o.name,
      o.email,
      local(o.issuedAt),
      local(o.clickedAt),
      local(o.calledAt),
      local(o.redeemedAt),
    ]),
  ];
}

/** A page of demo leads, newest first, with totals over every lead. */
export async function listLeads(page = 1) {
  const [rows, [totals]] = await Promise.all([
    db()
      .select({
        id: demoLead.id,
        name: demoLead.name,
        email: demoLead.email,
        phone: demoLead.phone,
        createdAt: demoLead.createdAt,
        notifiedAt: demoLead.notifiedAt,
      })
      .from(demoLead)
      .orderBy(desc(demoLead.createdAt), desc(demoLead.id))
      .limit(PER_PAGE)
      .offset(offsetOf(page)),
    db()
      .select({
        total: count(),
        thisWeek: sql<number>`(count(*) filter (where ${demoLead.createdAt} > now() - interval '7 days'))::int`,
        // `notified_at` is our alert, not mail to the lead: null means nobody was told.
        unalerted: sql<number>`(count(*) filter (where ${demoLead.notifiedAt} is null))::int`,
      })
      .from(demoLead),
  ]);
  return { rows, page, perPage: PER_PAGE, ...totals };
}

/** Every lead, for the CSV. Leads belong to no restaurant, so times are UTC. */
export async function leadCsv(): Promise<string[][]> {
  const rows = await db()
    .select({
      name: demoLead.name,
      email: demoLead.email,
      phone: demoLead.phone,
      createdAt: demoLead.createdAt,
      notifiedAt: demoLead.notifiedAt,
    })
    .from(demoLead)
    .orderBy(desc(demoLead.createdAt));
  return [
    ['Name', 'Email', 'Phone', 'Captured', 'Alert sent'],
    ...rows.map((l) => [l.name, l.email, l.phone ?? '', csvUtc(l.createdAt), csvUtc(l.notifiedAt)]),
  ];
}

/** When each scheduled job last ran, by name. Empty until the jobs Worker first calls in. */
export async function jobRuns() {
  return db().select().from(jobRun).orderBy(asc(jobRun.job));
}
