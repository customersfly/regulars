import { and, eq, isNull, or, sql } from 'drizzle-orm';
import { firstActiveOfferText } from './automations';
import { db } from './db';
import { customer, offer, offerItem, restaurant } from './db/schema';
import { logError } from './log';
import { chosenOf, giftsToShow, offerItemsJson } from './offer-items';
import { consumeRateLimit } from './rate-limit';
import { rewardsEarned } from './referral-rewards';
import { programmeRewardCap } from './referrals';
import { inReferralProgrammeRow, isPaused, referralCampaign, referralJoin } from './sending';
import { redeemsInStore, redeemsOnline } from '#lib/redemption.js';

/**
 * An offer's doors, behind its tracked `/go/{token}` link: what opening it
 * shows, and the ways a guest spends it. Online picks the gift and stamps the
 * click on the way to the ordering site; a call is the same click, stamped
 * beside the tel: tap the phone handles; in store is the guest's own tap in
 * front of staff. Each is one conditional UPDATE that writes the pick with the
 * engagement, since neon-http has no transactions. The token is the whole
 * credential. See docs/decisions.md, "In-store redemption is the guest's own
 * tap", "The call door dials from inside its tap" and "A welcome offers several
 * gifts".
 */

const REDEEM_REFUSED = 'This gift has already been redeemed.';
const CHOICE_REFUSED = "You've already picked a different gift. It's the one shown here.";
const TOO_MANY = 'Too many attempts. Please try again in a little while.';

/** What every door needs: the offer, its gifts and the restaurant's doors. */
const DOOR = {
  id: offer.id,
  items: offerItemsJson(),
  chosenItemId: offer.chosenItemId,
  redemption: restaurant.redemption,
  // The fallback for a gift with no link of its own.
  restaurantOrderingUrl: restaurant.orderingUrl,
  // E.164, or null: the call door, which follows the online door's mode.
  orderingPhone: restaurant.orderingPhone
};

/** The offer behind a door POST. An offer with no gifts (no issuer makes one) is an unknown token. */
async function findDoor(token: string) {
  const [row] = await db
    .select(DOOR)
    .from(offer)
    .innerJoin(restaurant, eq(restaurant.id, offer.restaurantId))
    .where(eq(offer.token, token))
    .limit(1);
  return row?.items.length ? row : undefined;
}

/** The offer as the page draws it, with the refer-a-friend facts in the same round trip. */
async function findPage(token: string) {
  const [row] = await db
    .select({
      ...DOOR,
      redeemedAt: offer.redeemedAt,
      restaurantName: restaurant.name,
      logoKey: restaurant.logoKey,
      accent: restaurant.accent,
      timezone: restaurant.timezone,
      googleReviewUrl: restaurant.googleReviewUrl,
      isDemo: restaurant.isDemo,
      pausedAt: restaurant.pausedAt,
      partnerId: customer.partnerId,
      referralCode: customer.referralCode,
      referralStatus: referralCampaign.status,
      rewardCap: programmeRewardCap(),
      reward: firstActiveOfferText(referralCampaign.id),
      rewardsEarned: rewardsEarned(referralCampaign.id, customer.id)
    })
    .from(offer)
    .innerJoin(restaurant, eq(restaurant.id, offer.restaurantId))
    .innerJoin(customer, eq(customer.id, offer.customerId))
    .leftJoin(referralCampaign, referralJoin())
    .where(eq(offer.token, token))
    .limit(1);
  return row?.items.length ? row : undefined;
}

type Door = NonNullable<Awaited<ReturnType<typeof findDoor>>>;
type Page = NonNullable<Awaited<ReturnType<typeof findPage>>>;

/** Where one gift's online door lands: its own link, else the restaurant's. */
const destinationOf = (item: { orderingUrl: string | null }, row: Door) =>
  item.orderingUrl ?? row.restaurantOrderingUrl;

/** The number the call door dials, or null where there is no call door: no phone, or no online door. */
const callPhoneOf = (row: Door) => (redeemsOnline(row.redemption) ? row.orderingPhone : null);

/**
 * What the refer-a-friend button needs, or null when this guest should not see
 * one: the restaurant is paused or the demo, the programme is off, they joined
 * through a partner's code, there is no reward to promise, or they have already
 * earned every reward they can. The code is public by design; it opens nothing.
 */
function referFor(row: Page) {
  if (row.isDemo || isPaused(row) || !row.reward) return null;
  if (!inReferralProgrammeRow(row.referralStatus, row)) return null;
  if (row.rewardsEarned >= row.rewardCap) return null;
  return { code: row.referralCode, reward: row.reward };
}

/** How old the redemption is now: an age, never an instant, so a skewed phone clock cannot move it. */
const ageOf = (redeemedAt: Date) => Date.now() - redeemedAt.getTime();

/**
 * The offer page, as the guest sees it. No customer name and no token: the
 * URL is a bearer credential that link scanners prefetch.
 */
function viewOf(row: Page) {
  const online = redeemsOnline(row.redemption);
  return {
    restaurantName: row.restaurantName,
    logoKey: row.logoKey,
    accent: row.accent,
    timezone: row.timezone,
    isDemo: row.isDemo,
    canRedeemInStore: redeemsInStore(row.redemption),
    /** The call door's number (E.164, formatted on the page), on every gift; null for no door. */
    callPhone: callPhoneOf(row),
    /** Whether to offer a review; /review/{token} resolves the URL, which stays out of the payload. */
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
    // the client maps onto its own clock (see #lib/redeem-window).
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
 * gift, or a pick already made, and no phone to call) stamps the click and
 * redirects; every other case is the page, with a door per mode. A phone is a
 * second answer, so it always gets the page: the call door re-fetches the page
 * after its tap, and a load that redirected would send the guest to the
 * ordering site mid-call. A prefetch (a mail client or a link scanner, never
 * the guest) is redirected without a stamp.
 */
export async function openOffer(token: string, opts: { prefetch: boolean }): Promise<Opened> {
  const row = await findPage(token);
  if (!row) return { kind: 'gone' };

  if (!redeemsInStore(row.redemption) && !callPhoneOf(row)) {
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
  const row = await findDoor(token);
  const item = row?.items.find((i) => i.id === itemId);
  if (!row || !item || !redeemsOnline(row.redemption)) return { kind: 'gone' };
  const destination = destinationOf(item, row);
  if (!destination) return { kind: 'gone' };

  if (!(await stampClick(row.id, item.id))) {
    return { kind: 'refused', item: item.id, reason: 'chosen', message: CHOICE_REFUSED };
  }
  return { kind: 'redirect', to: destination };
}

/**
 * The call door on one gift: the stamp beside the tel: tap, which the phone
 * handles itself. A call is a click with a `calledAt` of its own, so it picks
 * the gift and counts as a use exactly as the online door does. Needs no
 * destination: the number is the restaurant's.
 */
export async function useByPhone(
  token: string,
  itemId: string
): Promise<Gone | { kind: 'called'; item: string } | Refusal> {
  const row = await findDoor(token);
  const item = row?.items.find((i) => i.id === itemId);
  if (!row || !item || !callPhoneOf(row)) return { kind: 'gone' };

  if (!(await stampClick(row.id, item.id, { called: true }))) {
    return { kind: 'refused', item: item.id, reason: 'chosen', message: CHOICE_REFUSED };
  }
  return { kind: 'called', item: item.id };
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
  const row = await findDoor(token);
  if (!row) {
    if (!(await consumeRateLimit(`go-redeem:ip:${clientAddress}`, 60, 3600))) {
      return { kind: 'limited', message: TOO_MANY };
    }
    return { kind: 'gone' };
  }

  // An online-only restaurant has no in-store door; a POST to one is crafted.
  const item = row.items.find((i) => i.id === itemId);
  if (!redeemsInStore(row.redemption) || !item) return { kind: 'gone' };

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
 * The online door's write: the pick, and the offer's first click with it; the
 * call door's too, which adds its first call in the same statement. A database
 * failure counts as accepted: our bookkeeping failing is not a reason to stop
 * the guest ordering. It is tried twice first, because a lost stamp is not
 * free: the guest is reminded about a gift they used, a friend's reward never
 * qualifies, and a later tap can pick another gift. The statement is
 * idempotent, so a write that landed before its error is safe to repeat.
 */
async function stampClick(
  offerId: string,
  itemId: string,
  opts: { called: boolean } = { called: false }
): Promise<boolean> {
  const stamp = async () => {
    const updated = await db
      .update(offer)
      .set({
        chosenItemId: itemId,
        clickedAt: sql`coalesce(${offer.clickedAt}, now())`,
        ...(opts.called ? { calledAt: sql`coalesce(${offer.calledAt}, now())` } : {})
      })
      .where(and(eq(offer.id, offerId), pickAllows(itemId), itemBelongsTo(itemId)))
      .returning({ id: offer.id });
    return updated.length > 0;
  };
  try {
    return await stamp().catch(stamp);
  } catch (e) {
    logError('offer-doors: click stamp failed twice', e);
    return true;
  }
}

type RedeemOutcome = { ok: true; redeemedAt: Date } | { ok: false; reason: 'redeemed' | 'chosen' };

/**
 * The in-store door's write: redeemed, exactly once, and the pick with it. It
 * lands only while the offer is unredeemed and the pick allows it. Nothing
 * else happens here; the review request is the hourly job's. On refusal the row
 * is re-read, since the caller's snapshot predates the race.
 */
async function redeemOffer(offerId: string, itemId: string): Promise<RedeemOutcome> {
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
