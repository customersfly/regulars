import { and, asc, count, eq, sql } from 'drizzle-orm';
import { signupUrl } from '#lib/guest-links.js';
import { partnerKeyProblem } from '#lib/validation.js';
import { db } from '#lib/server/db/index.js';
import { customer, partner } from '#lib/server/db/schema.js';

/**
 * Partner codes: a key on the one signup URL (`?via=`), so guests who join from a partner's
 * window are credited to it. Keys are unique per restaurant and printed, so they never change;
 * a partner is retired, never deleted, and a retired code still credits it. A key the
 * restaurant does not have joins the guest as direct.
 */

export type Partner = typeof partner.$inferSelect;

export const VIA_PARAM = 'via';

/** `/{slug}/vip?via={key}`: the one place a partner code's URL is spelled. */
export function partnerSignupUrl(origin: string, slug: string, key: string): string {
  return `${signupUrl(origin, slug)}?${VIA_PARAM}=${encodeURIComponent(key)}`;
}

export const normalizeKey = (key: string) => key.trim().toLowerCase();

/** The restaurant's partners, live first then oldest first, each with its signups. */
export async function listPartners(restaurantId: string) {
  return db()
    .select({
      id: partner.id,
      name: partner.name,
      key: partner.key,
      retiredAt: partner.retiredAt,
      qrPdfKey: partner.qrPdfKey,
      qrPdfUploadedAt: partner.qrPdfUploadedAt,
      signups: count(customer.id),
    })
    .from(partner)
    .leftJoin(customer, eq(customer.partnerId, partner.id))
    .where(eq(partner.restaurantId, restaurantId))
    .groupBy(partner.id)
    .orderBy(sql`${partner.retiredAt} is not null`, asc(partner.createdAt));
}

/** The partner behind a key, retired ones included: a retired key still credits. */
export async function findPartner(restaurantId: string, key: string): Promise<Partner | undefined> {
  const [row] = await db()
    .select()
    .from(partner)
    .where(and(eq(partner.restaurantId, restaurantId), eq(partner.key, normalizeKey(key))))
    .limit(1);
  return row;
}

export async function partnerById(id: string): Promise<Partner | undefined> {
  const [row] = await db().select().from(partner).where(eq(partner.id, id)).limit(1);
  return row;
}

/** Adds a partner. The unique key per restaurant refuses a second one with the same key. */
export async function addPartner(
  restaurantId: string,
  input: { name: string; key: string },
): Promise<{ partner: Partner } | { problems: ['name' | 'key', string][] }> {
  const name = input.name.trim();
  const key = normalizeKey(input.key);
  const problems: ['name' | 'key', string][] = [];
  if (!name) problems.push(['name', 'Enter the partner business’s name.']);
  else if (name.length > 80) problems.push(['name', 'Shorten the name to 80 characters or fewer.']);
  const keyProblem = partnerKeyProblem(key);
  if (keyProblem) problems.push(['key', keyProblem]);
  if (problems.length) return { problems };

  const [row] = await db()
    .insert(partner)
    .values({ restaurantId, name, key })
    .onConflictDoNothing()
    .returning();
  if (!row) {
    return {
      problems: [['key', 'This restaurant already has a code with that name. Pick another.']],
    };
  }
  return { partner: row };
}

/** Retires or restores a partner of this restaurant; undefined when it has no such partner. */
export async function setPartnerRetired(
  restaurantId: string,
  partnerId: string,
  retired: boolean,
): Promise<Partner | undefined> {
  const [row] = await db()
    .update(partner)
    .set({ retiredAt: retired ? sql`coalesce(${partner.retiredAt}, now())` : null })
    .where(and(eq(partner.restaurantId, restaurantId), eq(partner.id, partnerId)))
    .returning();
  return row;
}
