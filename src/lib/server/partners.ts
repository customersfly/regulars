import { error } from '@sveltejs/kit';
import { and, asc, eq, gte, isNotNull, sql } from 'drizzle-orm';
import { db } from './db';
import { customer, offer, partner } from './db/schema';
import { FETCH_DAYS, localDay } from './dashboard-history';
import { REFERRAL_SOURCE, REFERRAL_SOURCE_ID } from './referrals';
import { uniqueViolationConstraint } from './validation';
import type { DayPoint } from '$lib/dashboard/series';
import type { SourceStats } from '$lib/dashboard/stats';
import type { Redemption } from '$lib/redemption';
import { countUsed } from './use-rule';
import { signupUrl } from '$lib/guest-links';
import { DIRECT_SOURCE } from '$lib/constants';

// Partner codes: a key on the one signup URL. A partner is a source
// (`customer.partner_id`, written once at signup), not a campaign. A key is only
// unique per restaurant, so `restaurantId` goes into every WHERE.

export type Partner = typeof partner.$inferSelect;

/** The query parameter a partner code carries. */
export const VIA_PARAM = 'via';

/** `/{slug}/vip?via={key}`: the one place a partner code's URL is spelled. */
export function partnerSignupUrl(origin: string, slug: string, key: string): string {
  return `${signupUrl(origin, slug)}?${VIA_PARAM}=${encodeURIComponent(key)}`;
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

/** One partner by the key on its code. Retired partners are found on purpose: a retired key still credits. */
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

/** The partner a route's `[key]` names, inside the restaurant the route resolved, or a 404. */
export async function requirePartner(restaurantId: string, key: string): Promise<Partner> {
  const found = await findPartner(restaurantId, key);
  if (!found) error(404, 'There is no partner code with that name.');
  return found;
}

export type CreatePartnerResult =
  { ok: true; partner: Partner } | { ok: false; reason: 'key-taken' };

/** Adds a partner. The key is already checked with `partnerKeyProblem`; the unique index decides a duplicate. */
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
 * names no partner of this restaurant. Retiring changes nothing about attribution.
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
  /** Of those, the ones who have used their welcome offer, through a door the restaurant has. */
  used: number;
}

/**
 * The welcome offer joined to each guest, for the "used" half of a count.
 * `offer_customer_active_uq` gives a guest at most one, so the join cannot fan out.
 */
const welcomeOfferJoin = (welcomeCampaignId: string | undefined) =>
  welcomeCampaignId
    ? and(eq(offer.customerId, customer.id), eq(offer.campaignId, welcomeCampaignId))
    : sql`false`;

/**
 * Where a guest came from, as one key: the referrals sentinel for a friend's
 * link, else the partner's id, else null for direct. A referred guest never
 * carries a partner (the signup action sees to it), so the order is moot.
 */
const sourceKey = sql<
  string | null
>`case when ${customer.referredByCustomerId} is not null then ${REFERRAL_SOURCE_ID} else ${customer.partnerId} end`;

/**
 * Lifetime signups and use per source for one restaurant, keyed by partner id,
 * with `null` for direct signups and `REFERRAL_SOURCE_ID` for referred ones. A
 * source nobody has come through has no row.
 */
export async function sourceCounts(
  restaurantId: string,
  welcomeCampaignId: string | undefined,
  redemption: Redemption
): Promise<Map<string | null, SourceCounts>> {
  const rows = await db
    .select({
      partnerId: sourceKey,
      signups: sql<number>`count(*)::int`,
      used: countUsed(redemption)
    })
    .from(customer)
    .leftJoin(offer, welcomeOfferJoin(welcomeCampaignId))
    .where(eq(customer.restaurantId, restaurantId))
    // By position, for the reason given in `signupSources`.
    .groupBy(sql`1`);
  return new Map(
    rows.map((r) => [r.partnerId, { signups: Number(r.signups), used: Number(r.used) }])
  );
}

const ZERO: SourceCounts = { signups: 0, used: 0 };
export const countsFor = (counts: Map<string | null, SourceCounts>, id: string | null) =>
  counts.get(id) ?? ZERO;

/** Whether any guest of this restaurant joined through a friend's link. */
async function hasReferredGuest(restaurantId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: customer.id })
    .from(customer)
    .where(and(eq(customer.restaurantId, restaurantId), isNotNull(customer.referredByCustomerId)))
    .limit(1);
  return row !== undefined;
}

/**
 * The dashboard's "Signups by source", per local signup day over the history
 * window. Empty unless the restaurant has a partner or a referred signup in
 * the window: one source is not a breakdown. "Used" is keyed by the day
 * the guest joined, not the day they used it. A retired partner appears only
 * while it has signups inside the window.
 */
export async function signupSources(scope: {
  restaurantId: string;
  timezone: string;
  welcomeCampaignId?: string;
  redemption: Redemption;
}): Promise<SourceStats[]> {
  const partners = await listPartners(scope.restaurantId);
  // Most restaurants have neither, and the day query below is the dearest
  // read on the dashboard: `customer_referred_by_idx` answers this for nothing.
  if (partners.length === 0 && !(await hasReferredGuest(scope.restaurantId))) return [];

  const rows = await db
    .select({
      day: localDay(customer.createdAt, scope.timezone),
      partnerId: sourceKey,
      signups: sql<number>`count(*)::int`,
      used: countUsed(scope.redemption)
    })
    .from(customer)
    .leftJoin(offer, welcomeOfferJoin(scope.welcomeCampaignId))
    .where(
      and(
        eq(customer.restaurantId, scope.restaurantId),
        gte(customer.createdAt, sql`now() - make_interval(days => ${FETCH_DAYS})`)
      )
    )
    // By position: Drizzle qualifies a column inside `group by` but not in the
    // select list, so repeating the expression would not match.
    .groupBy(sql`1, 2`)
    .orderBy(sql`1`);

  const series = new Map<string | null, { signups: DayPoint[]; used: DayPoint[] }>();
  for (const row of rows) {
    const entry = series.get(row.partnerId) ?? { signups: [], used: [] };
    entry.signups.push({ day: row.day, value: Number(row.signups) });
    entry.used.push({ day: row.day, value: Number(row.used) });
    series.set(row.partnerId, entry);
  }

  const referred = series.get(REFERRAL_SOURCE_ID);
  if (partners.length === 0 && !referred) return [];

  const direct = series.get(null) ?? { signups: [], used: [] };
  return [
    { id: null, name: DIRECT_SOURCE, retired: false, ...direct },
    ...(referred
      ? [{ id: REFERRAL_SOURCE_ID, name: REFERRAL_SOURCE, retired: false, ...referred }]
      : []),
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
