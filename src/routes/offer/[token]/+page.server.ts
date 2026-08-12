import { error, fail } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { qrSvg } from '$lib/server/qr';
import { db } from '$lib/server/db';
import { campaign, customer, offer, restaurant } from '$lib/server/db/schema';
import { consumeRateLimit } from '$lib/server/rate-limit';
import { redeemOffer } from '$lib/server/redeem-offer';
import { formatOfferDate } from '$lib/server/time';
import type { Actions, PageServerLoad } from './$types';

async function lookupByToken(token: string) {
  const [row] = await db
    .select({
      offer,
      restaurant,
      customer,
      // For the review request the self-redeem action sends, same as the staff
      // redeem page: the stages hang off the campaign that issued the offer
      // (decisions.md §6), and `sendReviewRequestNow` gates on the type and
      // channels. The join cannot drop a row — `offer.campaign_id` is NOT NULL
      // behind a foreign key — and costs no extra round trip.
      stageChannels: campaign.reviewChannels,
      campaignType: campaign.type
    })
    .from(offer)
    .innerJoin(restaurant, eq(offer.restaurantId, restaurant.id))
    .innerJoin(customer, eq(offer.customerId, customer.id))
    .innerJoin(campaign, eq(campaign.id, offer.campaignId))
    .where(eq(offer.token, token))
    .limit(1);
  return row;
}

export const load: PageServerLoad = async ({ params, url }) => {
  const row = await lookupByToken(params.token);
  if (!row) error(404, 'Offer not found');

  const status = row.offer.redeemedAt
    ? ('redeemed' as const)
    : row.offer.expiresAt <= new Date()
      ? ('expired' as const)
      : ('active' as const);

  // url.origin (not SITE_URL) so the QR works on localhost/LAN/previews.
  // The QR encodes the staff redemption URL with the code pre-filled.
  const redeemUrl = `${url.origin}/redeem?code=${row.offer.code}`;

  const tz = row.restaurant.timezone;
  return {
    status,
    code: row.offer.code,
    description: row.offer.description,
    // Pre-formatted in the restaurant's zone (not the viewer's) so the date
    // matches the email and doesn't flip on hydration.
    expiresLabel: formatOfferDate(row.offer.expiresAt, tz),
    redeemedLabel: row.offer.redeemedAt ? formatOfferDate(row.offer.redeemedAt, tz) : null,
    firstName: row.customer.firstName,
    restaurantName: row.restaurant.name,
    isDemo: row.restaurant.isDemo,
    qrSvg: qrSvg(redeemUrl)
  };
};

export const actions: Actions = {
  /**
   * The guest marking their own offer redeemed, in front of staff. The
   * unguessable token is the credential — it reaches only the guest, never an
   * owner or admin surface — so there is no auth check, and the safeguard that
   * staff actually witness it is the page's copy, not a technical gate. The
   * token comes from the URL, never the body (house pattern: unsubscribe).
   */
  selfRedeem: async (event) => {
    // This is the offer page's only unauthenticated write, so throttle it per
    // IP like the redeem page throttles its own. Replays past the limit are
    // harmless anyway: the conditional UPDATE inside `redeemOffer` turns them
    // into 409s, and the message claim caps sends at one per offer ever.
    if (!(await consumeRateLimit(`offer-redeem:ip:${event.getClientAddress()}`, 30, 3600))) {
      return fail(429, { message: 'Too many attempts — please try again in a little while.' });
    }

    const row = await lookupByToken(event.params.token);
    if (!row) error(404, 'Offer not found');

    const result = await redeemOffer(row, event.url.origin);
    if (!result.ok) {
      return fail(409, {
        failedStatus: result.reason,
        message:
          result.reason === 'redeemed'
            ? 'This offer was already redeemed.'
            : 'This offer has expired.'
      });
    }
    return { selfRedeemed: true as const, redeemedAtMs: result.redeemedAt.getTime() };
  }
};
