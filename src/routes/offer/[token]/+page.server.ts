import { error, fail } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { firstName } from '$lib/guest-name';
import { qrSvg } from '$lib/server/qr';
import { offer } from '$lib/server/db/schema';
import { consumeRateLimit } from '$lib/server/rate-limit';
import { findRedeemableOffer, redeemFailurePayload, redeemOffer } from '$lib/server/redeem-offer';
import { formatOfferDate } from '$lib/server/time';
import type { Actions, PageServerLoad } from './$types';

const lookupByToken = (token: string) => findRedeemableOffer(eq(offer.token, token));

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
    // How old the redemption was when this response was produced — an age, not
    // an instant, so the client can anchor it to its own clock and a skewed
    // phone clock cannot distort the live "Redeemed N seconds ago" screen. The
    // page shows that screen only while this is under its short live window,
    // which is what lets a fresh confirmation survive a reload while an old
    // redemption can never claim to be recent.
    redeemedAgoMs: row.offer.redeemedAt ? Date.now() - row.offer.redeemedAt.getTime() : null,
    // The greeting word only, derived here: everything a load returns is
    // serialized into the response, and the offer URL is a bearer credential
    // that link scanners prefetch — the guest's full name has no business in
    // that payload when the page only ever greets by the first word.
    greeting: firstName(row.customer.name),
    restaurantName: row.restaurant.name,
    // The page shows the restaurant's mark the way the signup page and the
    // emails do: the logo, or the monogram fallback when this is null.
    logoKey: row.restaurant.logoKey,
    isDemo: row.restaurant.isDemo,
    qrSvg: qrSvg(redeemUrl)
  };
};

export const actions: Actions = {
  /**
   * The guest marking their own offer redeemed, in front of staff. The
   * unguessable token is the credential — delivered to the guest's inbox and
   * phone, never an owner or admin surface — so there is no auth check, and
   * the safeguard that staff actually witness it is the page's copy, not a
   * technical gate. (A new signup also sees its token on-screen; what that
   * exposes and why it is accepted is decisions.md §32.) The token comes from
   * the URL, never the body (house pattern: unsubscribe).
   */
  selfRedeem: async (event) => {
    // Two limits, split by what each actually protects — deliberately NOT the
    // redeem page's consume-before-lookup shape. There, codes are six
    // guessable characters and the pre-lookup limit is the enumeration brake;
    // here the token is 24 random bytes and enumeration is hopeless, so a
    // pre-lookup IP limit would only let one person's junk traffic exhaust the
    // budget every guest on the venue's NAT'd Wi-Fi shares, disabling
    // self-redemption for the whole building for an hour.
    const row = await lookupByToken(event.params.token);

    if (!row) {
      // Junk bounded per IP, consumed only on a miss — a bogus flood 429s
      // here and never touches the budget a valid token draws on.
      if (!(await consumeRateLimit(`offer-redeem:ip:${event.getClientAddress()}`, 60, 3600))) {
        return fail(429, { message: 'Too many attempts — please try again in a little while.' });
      }
      error(404, 'Offer not found');
    }

    // The valid path is bounded per offer instead: a guest retrying a flaky
    // tap fits easily, hammering one token for DB writes does not. Replays
    // are harmless regardless — the conditional UPDATE inside `redeemOffer`
    // turns them into 409s, and the message claim caps sends at one per
    // offer ever.
    if (!(await consumeRateLimit(`offer-redeem:offer:${row.offer.id}`, 10, 3600))) {
      return fail(429, { message: 'Too many attempts — please try again in a little while.' });
    }

    const result = await redeemOffer(row, event.url.origin);
    if (!result.ok) return fail(409, redeemFailurePayload(result.reason));
    // The age at response time, not zero: the awaited review-request send
    // inside `redeemOffer` can take a provider round trip, and the live
    // window is measured from the redemption, not from the response.
    return {
      selfRedeemed: true as const,
      redeemedAgoMs: Date.now() - result.redeemedAt.getTime()
    };
  }
};
