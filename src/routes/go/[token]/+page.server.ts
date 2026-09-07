import { error, fail, redirect } from '@sveltejs/kit';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { offer, restaurant } from '$lib/server/db/schema';
import { consumeRateLimit } from '$lib/server/rate-limit';
import { REDEEM_REFUSED, redeemOffer } from '$lib/server/redeem-offer';
import { parseRedemption, redeemsInStore, redeemsOnline } from '$lib/redemption';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

/**
 * The tracked offer link: the one URL every guest-facing offer message carries,
 * instead of a raw ordering URL. Like `/review/{token}` it is a fixed ~63
 * characters whatever the restaurant's ordering site looks like, which is a
 * length the SMS templates can be assembled against — and it must stay that
 * URL, since it is already sitting in guests' inboxes.
 *
 * What it does depends on how the restaurant's guests use their offer
 * (`restaurant.redemption`, decisions.md §50):
 *
 * - **online**: exactly what it always did. The load stamps the click and
 *   302s to the ordering site; there is no page. The launch clients are
 *   online, and their links must not gain a step.
 * - **in-store** and **both**: the load renders a page with a door per mode.
 *   "Order online" is a POST that stamps the click and redirects; "Redeem in
 *   store" is a POST that stamps `redeemed_at` once and shows the guest a
 *   screen for staff.
 *
 * The token is the guest's own offer token, already unguessable and already
 * minted; a second kind of token would be a second thing to expire and
 * revoke. It is also the whole of the authorization: it is delivered to the
 * guest's inbox and phone and shown on no owner or admin surface, and since
 * the signup screen stopped handing it over for real restaurants (§50), only
 * someone who reads that inbox or holds that phone has it.
 *
 * The doors are POSTs so that nothing but a tap can open them. Mail clients,
 * link scanners and SvelteKit's hover preload all GET the page, and a GET
 * that stamped a click would count a scanner as a guest; the old redirect
 * accepted that distortion for online restaurants because it had no page to
 * hide behind, and this one keeps it for them, byte for byte. A POST is
 * something only a person makes.
 *
 * Where the online door lands is the offer's own link when its template had
 * one at issue (`offer.ordering_url`, a snapshot — the link in the inbox keeps
 * landing where it did) and the restaurant's ordering page otherwise, read
 * live. One restaurant URL for every offer was how a welcome-item deep link
 * ended up under every birthday and campaign offer too (decisions.md §51).
 *
 * A **paused** restaurant still gets its page and its redirect: pausing
 * suppresses sends, not links already sitting in guests' inboxes. And the
 * redirect is a 302, never a 301: the ordering URL is an editable field, and a
 * permanent redirect would be cached past the edit. The destination is only
 * ever the stored column — never anything from the request — so this cannot
 * be steered anywhere an admin or owner didn't set.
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
      description: offer.description,
      promoCode: offer.promoCode,
      redeemedAt: offer.redeemedAt,
      restaurantName: restaurant.name,
      logoKey: restaurant.logoKey,
      timezone: restaurant.timezone,
      // The offer's own destination first, the restaurant's page as the
      // fallback — resolved here so every reader below asks one question.
      orderingUrl: sql<string | null>`coalesce(${offer.orderingUrl}, ${restaurant.orderingUrl})`,
      redemption: restaurant.redemption,
      isDemo: restaurant.isDemo
    })
    .from(offer)
    .innerJoin(restaurant, eq(restaurant.id, offer.restaurantId))
    .where(eq(offer.token, token))
    .limit(1);
  return row;
}

/**
 * First click wins, and the stamp never blocks the redirect — the guest is on
 * their way to place an order, and our bookkeeping losing a race is not their
 * problem.
 */
async function stampClick(offerId: string): Promise<void> {
  try {
    await db
      .update(offer)
      .set({ clickedAt: sql`now()` })
      .where(and(eq(offer.id, offerId), isNull(offer.clickedAt)));
  } catch (e) {
    console.error('offer click stamp failed', e);
  }
}

/** How old the redemption is at response time — an age, never an instant. */
const ageOf = (redeemedAt: Date) => Date.now() - redeemedAt.getTime();

export const load: PageServerLoad = async ({ params, request }) => {
  const row = await lookup(params.token);
  if (!row) error(404, 'That link is no longer available.');

  const mode = parseRedemption(row.redemption) ?? 'online';

  if (!redeemsInStore(mode)) {
    // The online-only restaurant: today's redirect, unchanged. No row and no
    // ordering URL are the same answer to the guest — there is nowhere to
    // send this person.
    if (!row.orderingUrl) error(404, 'That link is no longer available.');
    if (!isPrefetch(request)) await stampClick(row.id);
    redirect(302, row.orderingUrl);
  }

  // No customer join and no guest name in this payload: everything a load
  // returns is serialized into the page, and this URL is a bearer credential
  // that link scanners prefetch.
  return {
    restaurantName: row.restaurantName,
    logoKey: row.logoKey,
    timezone: row.timezone,
    isDemo: row.isDemo,
    description: row.description,
    promoCode: row.promoCode,
    /**
     * Whether the online door is drawn. `both` without an ordering site is a
     * restaurant the setup gap already flags; a guest holding a working gift
     * gets the one door that works rather than a dead link.
     */
    canOrderOnline: redeemsOnline(mode) && Boolean(row.orderingUrl),
    /**
     * The stored instant, for the settled "Redeemed on {date}" badge, and its
     * age, for the live screen. The age rather than the instant is what the
     * countdown anchors on: the client maps it onto its own clock, so a phone
     * minutes off the server still counts down from the true age instead of
     * opening stale or freezing (see $lib/redeem-window).
     */
    redeemedAt: row.redeemedAt?.toISOString() ?? null,
    redeemedAgoMs: row.redeemedAt ? ageOf(row.redeemedAt) : null
  };
};

const TOO_MANY = 'Too many attempts — please try again in a little while.';

export const actions: Actions = {
  /**
   * The online door. Stamps the click (first click wins, never on a
   * prefetch — but a POST is never prefetched) and sends the guest to the
   * ordering site. A plain form submit, not `enhance`: the redirect leaves
   * this origin, and `applyAction` would hand it to `goto()`, which refuses.
   */
  online: async ({ params }: RequestEvent) => {
    const row = await lookup(params.token);
    if (!row) error(404, 'That link is no longer available.');
    const mode = parseRedemption(row.redemption) ?? 'online';
    if (!redeemsOnline(mode) || !row.orderingUrl) {
      error(404, 'That link is no longer available.');
    }
    await stampClick(row.id);
    redirect(302, row.orderingUrl);
  },

  /**
   * The in-store door: the guest marking their own gift redeemed, in front of
   * staff. There is no auth check — the token is the credential — and the
   * safeguard that staff actually witness it is the page's copy and the
   * screen that follows, not a technical gate (decisions.md §50). The token
   * comes from the URL, never the body.
   *
   * Two limits, split by what each protects. The token is 24 random bytes,
   * so enumeration is hopeless and a pre-lookup limit would only let one
   * person's junk traffic exhaust the budget every guest on the venue's NAT'd
   * Wi-Fi shares. So the miss path consumes a per-IP budget, and the valid
   * path a per-offer one: a guest retrying a flaky tap fits easily, hammering
   * one token for writes does not. Replays are harmless regardless — the
   * conditional UPDATE inside `redeemOffer` turns them into 409s.
   */
  redeem: async ({ params, getClientAddress }: RequestEvent) => {
    const row = await lookup(params.token);

    if (!row) {
      if (!(await consumeRateLimit(`go-redeem:ip:${getClientAddress()}`, 60, 3600))) {
        return fail(429, { message: TOO_MANY });
      }
      error(404, 'That link is no longer available.');
    }

    // An online-only restaurant has no in-store door; a POST to one is a
    // crafted request, not a guest, and gets the same answer as a bad token.
    if (!redeemsInStore(parseRedemption(row.redemption) ?? 'online')) {
      error(404, 'That link is no longer available.');
    }

    if (!(await consumeRateLimit(`go-redeem:offer:${row.id}`, 10, 3600))) {
      return fail(429, { message: TOO_MANY });
    }

    const result = await redeemOffer(row.id);
    if (!result.ok) return fail(409, { message: REDEEM_REFUSED });

    // The age at response time rather than zero, so any latency between the
    // stamp and this response shortens the window instead of extending it.
    return { redeemed: true as const, redeemedAgoMs: ageOf(result.redeemedAt) };
  }
};
