import { and, asc, eq, gte, sql } from 'drizzle-orm';
import { db } from './db';
import { customer, offer, partner } from './db/schema';
import { FETCH_DAYS, localDay } from './dashboard-history';
import { uniqueViolationConstraint } from './validation';
import type { DayPoint } from '$lib/dashboard/series';
import type { SourceStats } from '$lib/dashboard/stats';

/**
 * Partner codes: the places a restaurant's signup QR code hangs besides its own
 * tables — a barber's window, a gym's front desk — each told apart by a key on
 * the one signup URL (decisions.md §53).
 *
 * A partner is a **source**, not a campaign. A guest who scans one lands on the
 * same `/{slug}/vip`, gets the same welcome offers and joins the same list; the
 * only thing that differs is `customer.partner_id`, written once when the guest
 * row is created. So nothing about sending, offers or the follow-ups knows
 * partners exist, and every figure here is a grouping of rows that were always
 * counted.
 *
 * `restaurantId` goes into every WHERE, and a key is always looked up inside the
 * restaurant named by the URL — a key is only unique per restaurant.
 */

export type Partner = typeof partner.$inferSelect;

/** The query parameter a partner code carries. */
export const VIA_PARAM = 'via';

/** What a signup with no partner is called wherever sources are listed. */
export const DIRECT_SOURCE = 'Table card / direct';

/**
 * `/{slug}/vip?via={key}` — the one place a partner code's URL is spelled.
 *
 * The QR code, the printable card's prompt, both download endpoints and the
 * admin page all build it here, because a code printed with a different
 * spelling is a code that credits nobody.
 */
export function partnerSignupPath(slug: string, key: string): string {
  return `/${slug}/vip?${VIA_PARAM}=${encodeURIComponent(key)}`;
}

export function partnerSignupUrl(origin: string, slug: string, key: string): string {
  return `${origin}${partnerSignupPath(slug, key)}`;
}

/** Keys are stored lowercase; a scanned or typed one is compared the same way. */
export const normalizePartnerKey = (value: string) => value.trim().toLowerCase();

/** This restaurant's partners, live first, then in the order they were added. */
export async function listPartners(restaurantId: string): Promise<Partner[]> {
  return db
    .select()
    .from(partner)
    .where(eq(partner.restaurantId, restaurantId))
    .orderBy(sql`${partner.retiredAt} is not null`, asc(partner.createdAt));
}

/**
 * One partner by the key on its code, live or retired.
 *
 * Retired partners are found on purpose. Retiring means the partnership ended;
 * a scan still arriving means the sign is still in the window, and the owner
 * would rather see that than have those guests read as table-card signups.
 */
export async function findPartner(restaurantId: string, key: string): Promise<Partner | undefined> {
  const normalized = normalizePartnerKey(key);
  if (!normalized) return undefined;
  const [row] = await db
    .select()
    .from(partner)
    .where(and(eq(partner.restaurantId, restaurantId), eq(partner.key, normalized)))
    .limit(1);
  return row;
}

export type CreatePartnerResult =
  { ok: true; partner: Partner } | { ok: false; reason: 'key-taken' };

/**
 * Adds a partner. The key is the caller's, already checked with
 * `partnerKeyProblem`; the unique index is what decides a race or a duplicate.
 */
export async function createPartner(
  restaurantId: string,
  values: { name: string; key: string }
): Promise<CreatePartnerResult> {
  try {
    const [row] = await db
      .insert(partner)
      .values({ restaurantId, name: values.name.trim(), key: normalizePartnerKey(values.key) })
      .returning();
    return { ok: true, partner: row };
  } catch (e) {
    if (uniqueViolationConstraint(e)?.includes('partner_restaurant_key')) {
      return { ok: false, reason: 'key-taken' };
    }
    throw e;
  }
}

/**
 * Retires or restores a partner. Returns the row, or undefined when the key
 * names no partner of this restaurant.
 *
 * Retiring changes nothing about attribution (see `findPartner`); it moves the
 * partner under the live ones and off the owner's Campaigns page.
 */
export async function setPartnerRetired(
  restaurantId: string,
  key: string,
  retired: boolean
): Promise<Partner | undefined> {
  const [row] = await db
    .update(partner)
    .set({ retiredAt: retired ? new Date() : null })
    .where(and(eq(partner.restaurantId, restaurantId), eq(partner.key, normalizePartnerKey(key))))
    .returning();
  return row;
}

/** Points a partner at its printable card, or at none. */
export async function setPartnerPdf(partnerId: string, pdfKey: string | null): Promise<void> {
  await db
    .update(partner)
    .set({ qrPdfKey: pdfKey, qrPdfUploadedAt: pdfKey ? new Date() : null })
    .where(eq(partner.id, partnerId));
}

export interface SourceCounts {
  /** Guests who joined through this source. */
  signups: number;
  /** Of those, the ones who have used their welcome offer, through either door. */
  used: number;
}

/**
 * The welcome offer joined to each guest, for the "used" half of a count.
 *
 * `offer_customer_active_uq` gives a guest at most one welcome offer, so the
 * join cannot fan a guest out into several rows. With no welcome campaign
 * there is nothing to have used, and the join matches nothing.
 */
const welcomeOfferJoin = (welcomeCampaignId: string | undefined) =>
  welcomeCampaignId
    ? and(eq(offer.customerId, customer.id), eq(offer.campaignId, welcomeCampaignId))
    : sql`false`;

const usedSql = sql<number>`count(${offer.id}) filter (where ${offer.clickedAt} is not null or ${offer.redeemedAt} is not null)::int`;

/**
 * Lifetime signups and use per source for one restaurant, keyed by partner id,
 * with `null` for guests who joined with no partner.
 *
 * One grouped query. A partner nobody has scanned yet has no row; callers merge
 * with `listPartners` and read it as zero.
 */
export async function sourceCounts(
  restaurantId: string,
  welcomeCampaignId: string | undefined
): Promise<Map<string | null, SourceCounts>> {
  const rows = await db
    .select({
      partnerId: customer.partnerId,
      signups: sql<number>`count(*)::int`,
      used: usedSql
    })
    .from(customer)
    .leftJoin(offer, welcomeOfferJoin(welcomeCampaignId))
    .where(eq(customer.restaurantId, restaurantId))
    .groupBy(customer.partnerId);
  return new Map(
    rows.map((r) => [r.partnerId, { signups: Number(r.signups), used: Number(r.used) }])
  );
}

const ZERO: SourceCounts = { signups: 0, used: 0 };
export const countsFor = (counts: Map<string | null, SourceCounts>, id: string | null) =>
  counts.get(id) ?? ZERO;

/**
 * The dashboard's "Signups by source": per source, the guests who joined on each
 * **local** day of the history window, and how many of those have since used
 * their welcome offer.
 *
 * Empty unless the restaurant has at least one partner — a restaurant whose
 * every guest came from its own tables has no sources to compare, and a table
 * with one row saying so would be noise.
 *
 * Bucketed by signup day with the dashboard's own `localDay`, over the same
 * window `dashboardHistory` fetches, so the page's range control can sum it
 * with the same buckets it sums the signups tile with. "Used" is keyed by the
 * day the guest *joined*, not the day they used it: a row reads "of the guests
 * who joined from here in this range, this many have used their gift", which
 * is the question a partnership is judged by.
 *
 * The direct row always comes first. A retired partner appears only while it
 * has signups inside the window; a live one always does.
 */
export async function signupSources(scope: {
  restaurantId: string;
  timezone: string;
  welcomeCampaignId?: string;
}): Promise<SourceStats[]> {
  const partners = await listPartners(scope.restaurantId);
  if (partners.length === 0) return [];

  const rows = await db
    .select({
      day: localDay(customer.createdAt, scope.timezone),
      partnerId: customer.partnerId,
      signups: sql<number>`count(*)::int`,
      used: usedSql
    })
    .from(customer)
    .leftJoin(offer, welcomeOfferJoin(scope.welcomeCampaignId))
    .where(
      and(
        eq(customer.restaurantId, scope.restaurantId),
        gte(customer.createdAt, sql`now() - make_interval(days => ${FETCH_DAYS})`)
      )
    )
    // By position, for the reason `BY_DAY` gives: Drizzle qualifies a column
    // inside `group by` but not in the select list, so repeating the
    // expression would not match.
    .groupBy(sql`1, 2`)
    .orderBy(sql`1`);

  const series = new Map<string | null, { signups: DayPoint[]; used: DayPoint[] }>();
  for (const row of rows) {
    const entry = series.get(row.partnerId) ?? { signups: [], used: [] };
    entry.signups.push({ day: row.day, value: Number(row.signups) });
    entry.used.push({ day: row.day, value: Number(row.used) });
    series.set(row.partnerId, entry);
  }

  const direct = series.get(null) ?? { signups: [], used: [] };
  return [
    { id: null, name: DIRECT_SOURCE, retired: false, ...direct },
    ...partners
      .filter((p) => p.retiredAt === null || series.has(p.id))
      .map((p) => ({
        id: p.id,
        name: p.name,
        retired: p.retiredAt !== null,
        ...(series.get(p.id) ?? { signups: [], used: [] })
      }))
  ];
}
