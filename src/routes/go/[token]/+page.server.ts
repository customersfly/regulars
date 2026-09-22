import { error, fail, redirect } from '@sveltejs/kit';
import { eq, sql } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { customer, offer, offerTemplate, restaurant } from '$lib/server/db/schema';
import {
  chosenOf,
  giftsToShow,
  offerItemsJson,
  parseItems,
  stampClick
} from '$lib/server/offer-items';
import { consumeRateLimit } from '$lib/server/rate-limit';
import { rewardsEarned } from '$lib/server/referral-rewards';
import { REFERRAL_DEFAULTS } from '$lib/server/referrals';
import { inReferralProgrammeRow, referralCampaign, referralJoin } from '$lib/server/sending';
import { CHOICE_REFUSED, REDEEM_REFUSED, redeemOffer } from '$lib/server/redeem-offer';
import { parseRedemption, redeemsInStore, redeemsOnline } from '$lib/redemption';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

/**
 * The tracked offer link, the one URL every guest offer message carries. It must
 * stay this URL: the SMS templates are sized to it and it is already in inboxes.
 * The token is the whole credential. An online-only restaurant with one answer
 * (one gift, or a pick already made) is stamped and 302'd from the load; every
 * other case renders the page with a door per mode, and the doors are POSTs so
 * a scanner's GET cannot stamp or pick. A paused restaurant still gets its
 * link; the redirect is a 302, never a 301, since the destination is editable.
 * See docs/decisions.md, "In-store redemption is the guest's own tap" and
 * "A welcome offers several gifts".
 */

/** Mail clients and link scanners fetch links the guest never tapped. */
function isPrefetch(request: Request): boolean {
  return (
    request.method === 'HEAD' ||
    Boolean(request.headers.get('sec-purpose')?.includes('prefetch')) ||
    request.headers.get('purpose') === 'prefetch'
  );
}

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
      reward: sql<string | null>`(select t."description" from ${offerTemplate} t
        where t."campaign_id" = ${referralCampaign.id} and t."retired_at" is null
        order by t."position", t."created_at" limit 1)`,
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
  return { ...row, items };
}

/** Where one gift's online door lands: its own link, else the restaurant's. */
const destinationOf = (
  item: { orderingUrl: string | null },
  row: { restaurantOrderingUrl: string | null }
) => item.orderingUrl ?? row.restaurantOrderingUrl;

/**
 * What the refer-a-friend button needs, or null when this guest should not see
 * one: the restaurant is paused or the demo, the programme is off, they joined
 * through a partner's code, there is no reward to promise, or they have already
 * earned every reward they can. The code is public by design; it is not the
 * offer token and opens nothing.
 */
function referFor(row: NonNullable<Awaited<ReturnType<typeof lookup>>>) {
  if (row.isDemo || row.pausedAt !== null || !row.reward) return null;
  if (!inReferralProgrammeRow(row.referralStatus ? { status: row.referralStatus } : null, row)) {
    return null;
  }
  if (Number(row.rewardsEarned) >= (row.rewardCap ?? REFERRAL_DEFAULTS.cap)) return null;
  return { code: row.referralCode, reward: row.reward };
}

/** How old the redemption is at response time — an age, never an instant. */
const ageOf = (redeemedAt: Date) => Date.now() - redeemedAt.getTime();

const GONE = 'That link is no longer available.';

export const load: PageServerLoad = async ({ params, request }) => {
  const row = await lookup(params.token);
  if (!row) error(404, GONE);

  const mode = parseRedemption(row.redemption) ?? 'online';
  const online = redeemsOnline(mode);
  const chosen = chosenOf(row.items, row.chosenItemId);

  if (!redeemsInStore(mode)) {
    // One answer (one gift, or the pick) is the plain redirect.
    if (chosen) {
      const destination = destinationOf(chosen, row);
      if (!destination) error(404, GONE);
      if (!isPrefetch(request)) await stampClick(row.id, chosen.id);
      redirect(302, destination);
    }
    if (!row.items.some((item) => destinationOf(item, row))) error(404, GONE);
  }

  // No customer name and no token in this payload: the URL is a bearer
  // credential that link scanners prefetch.
  return {
    restaurantName: row.restaurantName,
    logoKey: row.logoKey,
    accent: row.accent,
    timezone: row.timezone,
    isDemo: row.isDemo,
    canRedeemInStore: redeemsInStore(mode),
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
};

const TOO_MANY = 'Too many attempts. Please try again in a little while.';

/**
 * Which gift the posted form names, or a 404. Looked up among every gift on
 * the offer, not just the ones shown, so a tap from a stale tab is refused
 * with a reason rather than a dead end.
 */
function itemFrom<T extends { id: string }>(row: { items: T[] }, body: FormData): T {
  const id = body.get('item')?.toString() ?? '';
  const found = row.items.find((item) => item.id === id);
  if (!found) error(404, GONE);
  return found;
}

export const actions: Actions = {
  /**
   * The online door on one gift: picks it, stamps the click and redirects. A
   * plain form submit, not `enhance`: the redirect leaves this origin, and
   * `applyAction` would hand it to `goto()`, which refuses.
   */
  online: async ({ params, request }: RequestEvent) => {
    const row = await lookup(params.token);
    if (!row) error(404, GONE);
    const mode = parseRedemption(row.redemption) ?? 'online';
    const item = itemFrom(row, await request.formData());
    const destination = destinationOf(item, row);
    if (!redeemsOnline(mode) || !destination) error(404, GONE);

    if (!(await stampClick(row.id, item.id))) {
      return fail(409, { message: CHOICE_REFUSED, item: item.id, refused: 'chosen' as const });
    }
    redirect(302, destination);
  },

  /**
   * The in-store door: the guest marking their own gift redeemed in front of
   * staff, which also makes it their pick. The token is the credential and
   * comes from the URL, never the body. Two rate limits: the miss path is
   * per-IP, the valid path per-offer, so one venue's shared Wi-Fi cannot
   * exhaust every guest's budget.
   */
  redeem: async ({ params, request, getClientAddress }: RequestEvent) => {
    const row = await lookup(params.token);

    if (!row) {
      if (!(await consumeRateLimit(`go-redeem:ip:${getClientAddress()}`, 60, 3600))) {
        return fail(429, { message: TOO_MANY });
      }
      error(404, GONE);
    }

    // An online-only restaurant has no in-store door; a POST to one is crafted.
    if (!redeemsInStore(parseRedemption(row.redemption) ?? 'online')) error(404, GONE);

    const item = itemFrom(row, await request.formData());

    if (!(await consumeRateLimit(`go-redeem:offer:${row.id}`, 10, 3600))) {
      return fail(429, { message: TOO_MANY, item: item.id });
    }

    const result = await redeemOffer(row.id, item.id);
    // Every failure names its gift, so the page raises the message on that ticket.
    if (!result.ok) {
      return fail(409, {
        message: result.reason === 'chosen' ? CHOICE_REFUSED : REDEEM_REFUSED,
        item: item.id,
        refused: result.reason
      });
    }

    // The age at response time rather than zero, so latency shortens the window
    // instead of extending it.
    return {
      redeemed: true as const,
      item: item.id,
      redeemedAgoMs: ageOf(result.redeemedAt)
    };
  }
};
