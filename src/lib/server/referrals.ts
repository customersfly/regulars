import { and, asc, count, eq, isNull } from 'drizzle-orm';
import { firstName } from '#lib/guest-name.js';
import { signupPath } from '#lib/guest-links.js';
import { db } from '#lib/server/db/index.js';
import {
  campaign,
  customer,
  offerTemplate,
  referralReward,
  restaurant,
  type Customer,
  type Restaurant,
} from '#lib/server/db/schema.js';
import { isPaused } from '#lib/server/eligibility.js';
import { DEFAULT_REWARD_CAP } from '#lib/server/messages.js';
import { clientKey } from '#lib/server/client-address.js';
import { consumeRateLimit } from '#lib/server/rate-limit.js';

/**
 * Refer a friend, as far as the guest loop goes: a guest's code, the `/r/{code}` link onto the
 * ordinary signup page, and who a code credits. A code is honoured only inside its own
 * restaurant, so `restaurantId` is in every lookup. The rewards are `referral-rewards.ts`'s.
 */

/** The query parameter a referral link lands on the signup page with. */
export const REF_PARAM = 'ref';

/** Codes are generated lowercase; a typed or pasted one is compared the same way. */
export const normalizeReferralCode = (value: string) => value.trim().toLowerCase();

/** `/{slug}/vip?ref={code}`: where `/r/{code}` lands. */
export function referralSignupPath(slug: string, code: string): string {
  return `${signupPath(slug)}?${REF_PARAM}=${encodeURIComponent(code)}`;
}

export interface Referrer {
  id: string;
  referralCode: string;
  /** All the friend's signup page may say about them. */
  firstName: string;
}

/** The guest of this restaurant who owns `code`. Another restaurant's code finds nobody. */
export async function findReferrer(
  restaurantId: string,
  code: string,
): Promise<Referrer | undefined> {
  const normalized = normalizeReferralCode(code);
  if (!normalized) return undefined;
  const [row] = await db()
    .select({ id: customer.id, referralCode: customer.referralCode, name: customer.name })
    .from(customer)
    .where(and(eq(customer.restaurantId, restaurantId), eq(customer.referralCode, normalized)))
    .limit(1);
  return row && { id: row.id, referralCode: row.referralCode, firstName: firstName(row.name) };
}

export type ReferralLink = { kind: 'signup'; path: string } | { kind: 'gone' | 'limited' };

/**
 * Where `/r/{code}` goes: the code's own signup page, carrying it. Reads only; the signup
 * credits. Rate-limited per address, since it is the most pasted link there is. The demo runs
 * no programme, so its codes go nowhere.
 */
export async function followReferralLink(
  code: string,
  clientAddress: string,
): Promise<ReferralLink> {
  if (!(await consumeRateLimit(`referral:ip:${clientKey(clientAddress)}`, 60, 3600))) {
    return { kind: 'limited' };
  }
  const normalized = normalizeReferralCode(code);
  if (!normalized) return { kind: 'gone' };
  const [row] = await db()
    .select({ slug: restaurant.slug, isDemo: restaurant.isDemo })
    .from(customer)
    .innerJoin(restaurant, eq(restaurant.id, customer.restaurantId))
    .where(eq(customer.referralCode, normalized))
    .limit(1);
  if (!row || row.isDemo) return { kind: 'gone' };
  return { kind: 'signup', path: referralSignupPath(row.slug, normalized) };
}

/**
 * The link a guest may share and what it earns them, or null when the offer page should not
 * ask: the demo, a pause, the programme off or rewardless, a guest who joined through a
 * partner's code, or a guest who has earned every reward they can.
 */
export async function shareableReferral(
  r: Pick<Restaurant, 'id' | 'isDemo' | 'pausedAt'>,
  guest: Pick<Customer, 'id' | 'partnerId' | 'referralCode'>,
): Promise<{ code: string; reward: string } | null> {
  if (r.isDemo || isPaused(r) || guest.partnerId) return null;
  const [programme] = await db()
    .select({ id: campaign.id, cap: campaign.rewardCap, reward: offerTemplate.description })
    .from(campaign)
    .innerJoin(
      offerTemplate,
      and(eq(offerTemplate.campaignId, campaign.id), isNull(offerTemplate.retiredAt)),
    )
    .where(
      and(
        eq(campaign.restaurantId, r.id),
        eq(campaign.type, 'referral'),
        eq(campaign.status, 'active'),
      ),
    )
    .orderBy(asc(offerTemplate.position), asc(offerTemplate.createdAt))
    .limit(1);
  if (!programme) return null;
  const [{ earned }] = await db()
    .select({ earned: count() })
    .from(referralReward)
    .where(
      and(eq(referralReward.referrerId, guest.id), eq(referralReward.campaignId, programme.id)),
    );
  if (earned >= (programme.cap ?? DEFAULT_REWARD_CAP)) return null;
  return { code: guest.referralCode, reward: programme.reward };
}
