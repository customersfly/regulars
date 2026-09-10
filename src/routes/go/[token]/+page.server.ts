import { error, fail, redirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { offer, restaurant } from '$lib/server/db/schema';
import { offerItemsJson, parseItems, stampItemClick } from '$lib/server/offer-items';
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
 * - **online**, one gift: exactly what it always did. The load stamps the
 *   click and 302s to the ordering site; there is no page. The launch clients
 *   are online, and their links must not gain a step.
 * - **in-store** and **both**: the load renders a page with a door per mode,
 *   on a ticket per gift. "Order online" is a POST that stamps the click and
 *   redirects; "Redeem in store" is a POST that stamps that gift's
 *   `redeemed_at` once and shows the guest a screen for staff.
 * - **online** with more than one gift: the page too, online doors only. One
 *   link cannot 302 to several destinations, and redirecting to the first
 *   would hide the rest behind a jump the guest never sees.
 *
 * An offer carries a **gift per `offer_item`** — a welcome offer hands over
 * every active welcome template at once (decisions.md §52) — so both doors take
 * the item's id in the POST body, checked against the offer the URL's token
 * resolved to. The token stays the only credential.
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
      items: offerItemsJson(),
      restaurantName: restaurant.name,
      logoKey: restaurant.logoKey,
      timezone: restaurant.timezone,
      // The fallback for a gift that carries no link of its own. Resolved per
      // gift below rather than in SQL, since each has its own destination.
      restaurantOrderingUrl: restaurant.orderingUrl,
      redemption: restaurant.redemption,
      isDemo: restaurant.isDemo
    })
    .from(offer)
    .innerJoin(restaurant, eq(restaurant.id, offer.restaurantId))
    .where(eq(offer.token, token))
    .limit(1);
  if (!row) return undefined;
  const items = parseItems(row.items);
  // An offer with no gifts is nothing to show. It is not a state any issuer can
  // produce — offer and gifts are written in one statement — so this is the
  // same answer as an unknown token rather than a case with copy of its own.
  if (items.length === 0) return undefined;
  return { ...row, items };
}

/** Where one gift's online door lands: its own link, else the restaurant's. */
const destinationOf = (
  item: { orderingUrl: string | null },
  row: { restaurantOrderingUrl: string | null }
) => item.orderingUrl ?? row.restaurantOrderingUrl;

/** How old the redemption is at response time — an age, never an instant. */
const ageOf = (redeemedAt: Date) => Date.now() - redeemedAt.getTime();

export const load: PageServerLoad = async ({ params, request }) => {
  const row = await lookup(params.token);
  if (!row) error(404, 'That link is no longer available.');

  const mode = parseRedemption(row.redemption) ?? 'online';
  const online = redeemsOnline(mode);

  // The online-only restaurant with one gift: today's redirect, unchanged. It
  // is the launch clients' link and it must not gain a step. Several gifts
  // cannot take that path — there is one link and more than one destination,
  // and picking one would hide the others behind a redirect the guest never
  // sees — so those render the page with online doors alone.
  if (!redeemsInStore(mode)) {
    // No row and no ordering URL are the same answer to the guest — there is
    // nowhere to send this person, and a page of gifts with no working door on
    // any of them is that same answer with more steps.
    if (!row.items.some((item) => destinationOf(item, row))) {
      error(404, 'That link is no longer available.');
    }
    if (row.items.length === 1) {
      const only = row.items[0];
      if (!isPrefetch(request)) await stampItemClick(row.id, only.id);
      redirect(302, destinationOf(only, row)!);
    }
  }

  // No customer join and no guest name in this payload: everything a load
  // returns is serialized into the page, and this URL is a bearer credential
  // that link scanners prefetch. The item ids are in it because the doors post
  // one back — they name a gift inside an offer the holder of this token
  // already has, and every action re-checks that they do.
  return {
    restaurantName: row.restaurantName,
    logoKey: row.logoKey,
    timezone: row.timezone,
    isDemo: row.isDemo,
    /** Whether any gift can be redeemed at the counter — the mode, per page. */
    canRedeemInStore: redeemsInStore(mode),
    items: row.items.map((item) => ({
      id: item.id,
      description: item.description,
      promoCode: item.promoCode,
      /**
       * Whether this gift's online door is drawn. `both` without an ordering
       * site is a restaurant the setup gap already flags; a guest holding a
       * working gift gets the one door that works rather than a dead link.
       */
      canOrderOnline: online && Boolean(destinationOf(item, row)),
      /**
       * The stored instant, for the settled "Redeemed on {date}" badge, and its
       * age, for the live screen. The age rather than the instant is what the
       * countdown anchors on: the client maps it onto its own clock, so a phone
       * minutes off the server still counts down from the true age instead of
       * opening stale or freezing (see $lib/redeem-window).
       */
      redeemedAt: item.redeemedAt?.toISOString() ?? null,
      redeemedAgoMs: item.redeemedAt ? ageOf(item.redeemedAt) : null
    }))
  };
};

const TOO_MANY = 'Too many attempts — please try again in a little while.';

/**
 * Which gift the posted form names, or a 404.
 *
 * The token in the URL is the credential and stays the only one: this looks the
 * posted id up **inside the offer that token resolved to**, so an id from
 * another guest's offer — or another restaurant's — matches nothing. The same
 * answer as a bad token, because to anyone posting one it is the same mistake.
 */
function itemFrom<T extends { id: string }>(row: { items: T[] }, body: FormData): T {
  const id = body.get('item')?.toString() ?? '';
  const found = row.items.find((item) => item.id === id);
  if (!found) error(404, 'That link is no longer available.');
  return found;
}

export const actions: Actions = {
  /**
   * The online door on one gift. Stamps that gift's click (first click wins,
   * never on a prefetch — but a POST is never prefetched) and sends the guest
   * to its destination. A plain form submit, not `enhance`: the redirect leaves
   * this origin, and `applyAction` would hand it to `goto()`, which refuses.
   */
  online: async ({ params, request }: RequestEvent) => {
    const row = await lookup(params.token);
    if (!row) error(404, 'That link is no longer available.');
    const mode = parseRedemption(row.redemption) ?? 'online';
    const item = itemFrom(row, await request.formData());
    const destination = destinationOf(item, row);
    if (!redeemsOnline(mode) || !destination) {
      error(404, 'That link is no longer available.');
    }
    await stampItemClick(row.id, item.id);
    redirect(302, destination);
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
  redeem: async ({ params, request, getClientAddress }: RequestEvent) => {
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

    const item = itemFrom(row, await request.formData());

    // Per offer, not per gift: a guest holding several redeems each of them
    // once, and ten writes an hour covers a full set plus retries on a flaky
    // tap while still bounding what hammering one token can do.
    if (!(await consumeRateLimit(`go-redeem:offer:${row.id}`, 10, 3600))) {
      return fail(429, { message: TOO_MANY, item: item.id });
    }

    const result = await redeemOffer(row.id, item.id);
    // Every failure names the gift it was about, so the page raises the message
    // on that ticket rather than over all of them.
    if (!result.ok) return fail(409, { message: REDEEM_REFUSED, item: item.id });

    // The age at response time rather than zero, so any latency between the
    // stamp and this response shortens the window instead of extending it.
    return {
      redeemed: true as const,
      item: item.id,
      redeemedAgoMs: ageOf(result.redeemedAt)
    };
  }
};
