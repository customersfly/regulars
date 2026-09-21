import { and, eq, isNotNull, sql } from 'drizzle-orm';
import { db } from './db';
import { campaign, customer, message, offer, restaurant } from './db/schema';
import { qualifiedAt } from './sending';
import { firstName } from '$lib/guest-name';

// Refer a friend: a guest's personal link onto the one signup page. Like a
// partner code it is a source (`customer.referred_by_customer_id`, written once
// at signup), but the code belongs to a guest, not to a place. A code is only
// honoured inside its own restaurant, so `restaurantId` goes into every WHERE.

/** The query parameter a referral link lands on the signup page with. */
export const REF_PARAM = 'ref';

/** What a referred signup is called wherever sources are listed. */
export const REFERRAL_SOURCE = 'Referrals';

/** The sources list's id for referred signups. Partner ids are uuids, so it cannot collide. */
export const REFERRAL_SOURCE_ID = 'referrals';

/** What the programme promises and allows until the owner says otherwise. */
export const REFERRAL_DEFAULTS = { description: '$5 off $15', cap: 5 } as const;

/** Mirrors `campaign_reward_cap_valid`. */
export const REWARD_CAP_MAX = 50;

/** `/r/{code}`: the link a guest shares. Short because it has to fit a text. */
export function referralPath(code: string): string {
  return `/r/${encodeURIComponent(code)}`;
}

/** The one place a referral link's URL is spelled. */
export function referralUrl(origin: string, code: string): string {
  return `${origin}${referralPath(code)}`;
}

/** Where `/r/{code}` lands: the ordinary signup page, carrying the code. */
export function referralSignupPath(slug: string, code: string): string {
  return `/${slug}/vip?${REF_PARAM}=${encodeURIComponent(code)}`;
}

/** Codes are generated lowercase; a typed or pasted one is compared the same way. */
export const normalizeReferralCode = (value: string) => value.trim().toLowerCase();

export interface Referrer {
  id: string;
  referralCode: string;
  /** The name the friend's signup page greets them with. */
  firstName: string;
}

/** The guest of this restaurant who owns a code. Another restaurant's code finds nobody. */
export async function findReferrer(
  restaurantId: string,
  code: string
): Promise<Referrer | undefined> {
  const normalized = normalizeReferralCode(code);
  if (!normalized) return undefined;
  const [row] = await db
    .select({ id: customer.id, referralCode: customer.referralCode, name: customer.name })
    .from(customer)
    .where(and(eq(customer.restaurantId, restaurantId), eq(customer.referralCode, normalized)))
    .limit(1);
  return row && { id: row.id, referralCode: row.referralCode, firstName: firstName(row.name) };
}

/** Why a reward limit is unusable, or null when it is fine. */
export function rewardCapProblem(cap: number): string | null {
  if (!Number.isInteger(cap) || cap < 1 || cap > REWARD_CAP_MAX) {
    return `Choose a whole number from 1 to ${REWARD_CAP_MAX}.`;
  }
  return null;
}

/** Sets how many rewards one guest may earn. False when the restaurant has no programme. */
export async function setRewardCap(restaurantId: string, cap: number): Promise<boolean> {
  if (rewardCapProblem(cap)) return false;
  const rows = await db
    .update(campaign)
    .set({ rewardCap: cap })
    .where(and(eq(campaign.restaurantId, restaurantId), eq(campaign.type, 'referral')))
    .returning({ id: campaign.id });
  return rows.length > 0;
}

/** The programme's funnel, above the reward's own figures (`automationStats`). */
export interface ReferralStats {
  /** Guests sent an invite, each counted once whatever the channels. */
  invited: number;
  /** Guests who joined through a friend's link. */
  joined: number;
  /** Of those, the ones who have used their welcome gift through a door that counts here. */
  qualified: number;
}

/**
 * How one restaurant's programme is doing, all time. `qualified` uses the rule
 * that pays rewards (`qualifiedAt`), so the tile and the job cannot disagree; it
 * is not capped, so it can run ahead of the rewards sent.
 */
export async function referralStats(
  restaurantId: string,
  campaignId: string,
  welcomeCampaignId: string | undefined
): Promise<ReferralStats> {
  const [[invites], [friends]] = await Promise.all([
    db
      .select({ n: sql<number>`count(distinct ${message.offerId})::int` })
      .from(message)
      .where(
        and(
          eq(message.campaignId, campaignId),
          eq(message.kind, 'referral-invite'),
          eq(message.status, 'sent')
        )
      ),
    db
      .select({
        joined: sql<number>`count(*)::int`,
        qualified: sql<number>`count(*) filter (where ${qualifiedAt()} is not null)::int`
      })
      .from(customer)
      .innerJoin(restaurant, eq(restaurant.id, customer.restaurantId))
      // `offer_customer_active_uq` gives a guest at most one welcome offer, so this cannot fan out.
      .leftJoin(
        offer,
        welcomeCampaignId
          ? and(eq(offer.customerId, customer.id), eq(offer.campaignId, welcomeCampaignId))
          : sql`false`
      )
      .where(and(eq(customer.restaurantId, restaurantId), isNotNull(customer.referredByCustomerId)))
  ]);
  return {
    invited: Number(invites?.n ?? 0),
    joined: Number(friends?.joined ?? 0),
    qualified: Number(friends?.qualified ?? 0)
  };
}
