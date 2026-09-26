import { and, eq, isNull, or, sql } from 'drizzle-orm';
import { firstActiveOfferText } from './automations';
import { db } from './db';
import { customer, offer, offerItem, restaurant } from './db/schema';
import { chosenOf, giftsToShow, offerItemsJson, parseItems } from './offer-items';
import { consumeRateLimit } from './rate-limit';
import { rewardsEarned } from './referral-rewards';
import { REFERRAL_DEFAULTS } from './referrals';
import { inReferralProgrammeRow, referralCampaign, referralJoin } from './sending';
import { modeOf, redeemsInStore, redeemsOnline } from '$lib/redemption';

/**
 * An offer's doors, behind its tracked `/go/{token}` link: what opening it
 * shows, and the two ways a guest spends it. Online picks the gift and stamps
 * the click on the way to the ordering site; in store is the guest's own tap in
 * front of staff. Each is one conditional UPDATE that writes the pick with the
 * engagement, since neon-http has no transactions. The token is the whole
 * credential. See docs/decisions.md, "In-store redemption is the guest's own
 * tap" and "A welcome offers several gifts".
 */

/** The refusals' wording, once, for every door that gives them. */
const REDEEM_REFUSED = 'This gift has already been redeemed.';
const CHOICE_REFUSED = "You've already picked a different gift. It's the one shown here.";
const TOO_MANY = 'Too many attempts. Please try again in a little while.';

async function lookup(token: string) {
  const [row] = await db
    .select({
      id: offer.id,
      items: offerItemsJson(),
      chosenItemId: offer.chosenItemId,
      redeemedAt: offer.redeemedAt,
      restaurantName: restaurant.name,
      logoKey: restaurant.logoKey,
      accent: restaurant.accent,
      timezone: restaurant.timezone,
      // The fallback for a gift with no link of its own.
      restaurantOrderingUrl: restaurant.orderingUrl,
      redemption: restaurant.redemption,
      googleReviewUrl: restaurant.googleReviewUrl,
      isDemo: restaurant.isDemo,
      pausedAt: restaurant.pausedAt,
      // The refer-a-friend button's facts, folded in here: one statement is one
      // round trip over neon-http.
      partnerId: customer.partnerId,
      referralCode: customer.referralCode,
      referralStatus: referralCampaign.status,
      rewardCap: referralCampaign.rewardCap,
      reward: firstActiveOfferText(referralCampaign.id),
      rewardsEarned: rewardsEarned(referralCampaign.id, customer.id)
    })
    .from(offer)
    .innerJoin(restaurant, eq(restaurant.id, offer.restaurantId))
    .innerJoin(customer, eq(customer.id, offer.customerId))
    .leftJoin(referralCampaign, referralJoin())
    .where(eq(offer.token, token))
    .limit(1);
  if (!row) return undefined;
  const items = parseItems(row.items);
  // No issuer can produce an offer with no gifts, so it is the same answer as an unknown token.
  if (items.length === 0) return undefined;
  return { ...row, items, mode: modeOf(row.redemption) };
}

type Found = NonNullable<Awaited<ReturnType<typeof lookup>>>;

/** Where one gift's online door lands: its own link, else the restaurant's. */
const destinationOf = (item: { orderingUrl: string | null }, row: Found) =>
  item.orderingUrl ?? row.restaurantOrderingUrl;

/**
 * What the refer-a-friend button needs, or null when this guest should not see
 * one: the restaurant is paused or the demo, the programme is off, they joined
 * through a partner's code, there is no reward to promise, or they have already
 * earned every reward they can. The code is public by design; it is not the
 * offer token and opens nothing.
 */
function referFor(row: Found) {
  if (row.isDemo || row.pausedAt !== null || !row.reward) return null;
  if (!inReferralProgrammeRow(row.referralStatus ? { status: row.referralStatus } : null, row)) {
    return null;
  }
  if (Number(row.rewardsEarned) >= (row.rewardCap ?? REFERRAL_DEFAULTS.cap)) return null;
  return { code: row.referralCode, reward: row.reward };
}

/** How old the redemption is now: an age, never an instant, so a skewed phone clock cannot move it. */
const ageOf = (redeemedAt: Date) => Date.now() - redeemedAt.getTime();

/**
 * The offer page, as the guest sees it. No customer name and no token: the
 * URL is a bearer credential that link scanners prefetch.
 */
function viewOf(row: Found) {
  const online = redeemsOnline(row.mode);
  return {
    restaurantName: row.restaurantName,
    logoKey: row.logoKey,
    accent: row.accent,
    timezone: row.timezone,
    isDemo: row.isDemo,
    canRedeemInStore: redeemsInStore(row.mode),
    /** Whether there is somewhere to send a spent gift's guest. The URL itself
        stays out of the payload; /review/{token} resolves it. */
    hasReview: Boolean(row.googleReviewUrl),
    /** The guest's own referral link and what it earns, shown once the gift is spent. */
    refer: referFor(row),
    /** How many gifts this offer carries, whatever is shown. */
    optionCount: row.items.length,
    /** The pick alone once there is one; every gift while there is a choice. */
    items: giftsToShow(row.items, row.chosenItemId).map((item) => ({
      id: item.id,
      description: item.description,
      promoCode: item.promoCode,
      canOrderOnline: online && Boolean(destinationOf(item, row))
    })),
    // The instant for the settled badge; the age for the live countdown, which
    // the client maps onto its own clock (see $lib/redeem-window).
    redeemedAt: row.redeemedAt?.toISOString() ?? null,
    redeemedAgoMs: row.redeemedAt ? ageOf(row.redeemedAt) : null
  };
}

export type OfferView = ReturnType<typeof viewOf>;

type Gone = { kind: 'gone' };
type Redirect = { kind: 'redirect'; to: string };

export type Opened = Gone | Redirect | { kind: 'page'; view: OfferView };

/**
 * What opening the link does. An online-only restaurant with one answer (one
 * gift, or a pick already made) stamps the click and redirects; every other
 * case is the page, with a door per mode. A prefetch (a mail client or a link
 * scanner, never the guest) is redirected without a stamp.
 */
export async function openOffer(token: string, opts: { prefetch: boolean }): Promise<Opened> {
  const row = await lookup(token);
  if (!row) return { kind: 'gone' };

  if (!redeemsInStore(row.mode)) {
    const chosen = chosenOf(row.items, row.chosenItemId);
    if (chosen) {
      const destination = destinationOf(chosen, row);
      if (!destination) return { kind: 'gone' };
      if (!opts.prefetch) await stampClick(row.id, chosen.id);
      return { kind: 'redirect', to: destination };
    }
    // A choice with nowhere to go on any gift is a dead end.
    if (!row.items.some((item) => destinationOf(item, row))) return { kind: 'gone' };
  }

  return { kind: 'page', view: viewOf(row) };
}

/** Why a door refused, naming the gift the page raises the message on. */
export type Refusal = {
  kind: 'refused';
  item: string;
  reason: 'chosen' | 'redeemed' | 'limited';
  message: string;
};

/**
 * The online door on one gift: picks it, stamps the click and sends the guest
 * to its ordering site. Any gift on the offer may be named, not just the ones
 * shown, so a tap from a stale tab is refused with a reason rather than a dead end.
 */
export async function useOnline(token: string, itemId: string): Promise<Gone | Redirect | Refusal> {
  const row = await lookup(token);
  const item = row?.items.find((i) => i.id === itemId);
  if (!row || !item || !redeemsOnline(row.mode)) return { kind: 'gone' };
  const destination = destinationOf(item, row);
  if (!destination) return { kind: 'gone' };

  if (!(await stampClick(row.id, item.id))) {
    return { kind: 'refused', item: item.id, reason: 'chosen', message: CHOICE_REFUSED };
  }
  return { kind: 'redirect', to: destination };
}

/**
 * The in-store door: the guest marking their own gift redeemed in front of
 * staff, which also makes it their pick. Two rate limits: a miss is limited per
 * address, a hit per offer, so one venue's shared Wi-Fi cannot exhaust every
 * guest's budget. On success, the redemption's age at response time rather than
 * zero, so latency shortens the countdown instead of extending it.
 */
export async function redeemInStore(
  token: string,
  itemId: string,
  clientAddress: string
): Promise<
  | Gone
  | { kind: 'limited'; message: string }
  | { kind: 'redeemed'; item: string; redeemedAgoMs: number }
  | Refusal
> {
  const row = await lookup(token);
  if (!row) {
    if (!(await consumeRateLimit(`go-redeem:ip:${clientAddress}`, 60, 3600))) {
      return { kind: 'limited', message: TOO_MANY };
    }
    return { kind: 'gone' };
  }

  // An online-only restaurant has no in-store door; a POST to one is crafted.
  const item = row.items.find((i) => i.id === itemId);
  if (!redeemsInStore(row.mode) || !item) return { kind: 'gone' };

  if (!(await consumeRateLimit(`go-redeem:offer:${row.id}`, 10, 3600))) {
    return { kind: 'refused', item: item.id, reason: 'limited', message: TOO_MANY };
  }

  const result = await redeemOffer(row.id, item.id);
  if (!result.ok) {
    return {
      kind: 'refused',
      item: item.id,
      reason: result.reason,
      message: result.reason === 'chosen' ? CHOICE_REFUSED : REDEEM_REFUSED
    };
  }
  return { kind: 'redeemed', item: item.id, redeemedAgoMs: ageOf(result.redeemedAt) };
}

/**
 * The item belongs to this offer: what stops a posted id from someone else's
 * offer becoming this guest's pick. In the statement, so there is no window.
 */
function itemBelongsTo(itemId: string) {
  return sql`exists (
    select 1 from ${offerItem}
    where ${offerItem.id} = ${itemId} and ${offerItem.offerId} = ${offer.id}
  )`;
}

/** The pick holds: unpicked, or picked this gift already. */
const pickAllows = (itemId: string) =>
  or(isNull(offer.chosenItemId), eq(offer.chosenItemId, itemId));

/**
 * The online door's write: the pick, and the offer's first click with it. A
 * database failure counts as accepted: our bookkeeping failing is not a reason
 * to stop the guest ordering.
 */
export async function stampClick(offerId: string, itemId: string): Promise<boolean> {
  try {
    const updated = await db
      .update(offer)
      .set({ chosenItemId: itemId, clickedAt: sql`coalesce(${offer.clickedAt}, now())` })
      .where(and(eq(offer.id, offerId), pickAllows(itemId), itemBelongsTo(itemId)))
      .returning({ id: offer.id });
    return updated.length > 0;
  } catch (e) {
    console.error('offer click stamp failed', e);
    return true;
  }
}

export type RedeemOutcome =
  { ok: true; redeemedAt: Date } | { ok: false; reason: 'redeemed' | 'chosen' };

/**
 * The in-store door's write: redeemed, exactly once, and the pick with it. It
 * lands only while the offer is unredeemed and the pick allows it. Nothing
 * else happens here; the review request is the hourly job's. On refusal the row
 * is re-read, since the caller's snapshot predates the race.
 */
export async function redeemOffer(offerId: string, itemId: string): Promise<RedeemOutcome> {
  // The app's clock: the page turns this into an age against the same clock.
  const redeemedAt = new Date();
  const updated = await db
    .update(offer)
    .set({ redeemedAt, chosenItemId: itemId })
    .where(
      and(
        eq(offer.id, offerId),
        isNull(offer.redeemedAt),
        pickAllows(itemId),
        itemBelongsTo(itemId)
      )
    )
    .returning({ id: offer.id });

  if (updated.length > 0) return { ok: true, redeemedAt };

  const [row] = await db
    .select({ chosenItemId: offer.chosenItemId })
    .from(offer)
    .where(eq(offer.id, offerId))
    .limit(1);
  const pickedAnother = row?.chosenItemId != null && row.chosenItemId !== itemId;
  return { ok: false, reason: pickedAnother ? 'chosen' : 'redeemed' };
}
