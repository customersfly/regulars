import { error } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { renderSVG } from 'uqr';
import { db } from '$lib/server/db';
import { customer, offer, restaurant } from '$lib/server/db/schema';
import { formatOfferDate } from '$lib/server/time';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, url }) => {
  const [row] = await db
    .select({ offer, restaurant, customer })
    .from(offer)
    .innerJoin(restaurant, eq(offer.restaurantId, restaurant.id))
    .innerJoin(customer, eq(offer.customerId, customer.id))
    .where(eq(offer.token, params.token))
    .limit(1);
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
    // Pinned dark-on-white (not currentColor) so the code stays scannable in
    // dark mode — an inverted QR is rejected by many scanners. The white
    // backing gives the required quiet zone regardless of the card theme.
    qrSvg: renderSVG(redeemUrl, { blackColor: '#0c0a09', whiteColor: '#ffffff' })
  };
};
