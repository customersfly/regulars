import { error, fail, redirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { offer, restaurant } from '$lib/server/db/schema';
import {
  chosenOf,
  giftsToShow,
  offerItemsJson,
  parseItems,
  stampClick
} from '$lib/server/offer-items';
import { consumeRateLimit } from '$lib/server/rate-limit';
import { CHOICE_REFUSED, REDEEM_REFUSED, redeemOffer } from '$lib/server/redeem-offer';
import { parseRedemption, redeemsInStore, redeemsOnline } from '$lib/redemption';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

/**
 * The tracked offer link: the one URL every guest-facing offer message carries,
 * instead of a raw ordering URL. Like `/review/{token}` it is a fixed ~63
 * characters whatever the restaurant's ordering site looks like, which is a
 * length the SMS templates can be assembled against — and it must stay that
 * URL, since it is already sitting in guests' inboxes.
 *
 * An offer may carry several gifts, and the guest **picks one** (decisions.md
 * §52): the first door they tap on any gift is the pick, and from then on this
 * page is that gift alone. Until then it draws a ticket per gift.
 *
 * What it does depends on how the restaurant's guests use their offer
 * (`restaurant.redemption`, decisions.md §50):
 *
 * - **online**, with one answer — a single gift, or a gift already picked:
 *   exactly what it always did. The load stamps the click and 302s to that
 *   gift's destination; there is no page. The launch clients are online, and
 *   their links must not gain a step.
 * - **online** with a choice still to make: the page, online doors only. One
 *   link cannot 302 to several destinations, and redirecting to the first
 *   would make the pick for the guest behind a jump they never see.
 * - **in-store** and **both**: the page, with a door per mode on each ticket.
 *   "Order online" is a POST that picks and stamps the click and redirects;
 *   "Redeem in store" is a POST that picks and stamps `redeemed_at` once and
 *   shows the guest a screen for staff.
 *
 * Both doors take the gift's id in the POST body, checked against the offer the
 * URL's token resolved to — in the page and again inside the write. The token
 * stays the only credential. A door on a gift other than the pick is refused
 * with a message, and the page it re-renders shows the pick.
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
 * that stamped a click — or made a pick — would let a scanner choose for the
 * guest; the old redirect accepted that distortion for online restaurants
 * because it had no page to hide behind, and this one keeps it for them only
 * where there is no choice to steal.
 *
 * Where the online door lands is the gift's own link when its template had
 * one at issue (a snapshot — the link in the inbox keeps landing where it did)
 * and the restaurant's ordering page otherwise, read live (decisions.md §51).
 *
 * A **paused** restaurant still gets its page and its redirect: pausing
 * suppresses sends, not links already sitting in guests' inboxes. And the
 * redirect is a 302, never a 301: the ordering URL is an editable field, and a
 * permanent redirect would be cached past the edit. The destination is only
 * ever a stored column — never anything from the request — so this cannot be
 * steered anywhere an admin or owner didn't set.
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

const GONE = 'That link is no longer available.';

export const load: PageServerLoad = async ({ params, request }) => {
  const row = await lookup(params.token);
  if (!row) error(404, GONE);

  const mode = parseRedemption(row.redemption) ?? 'online';
  const online = redeemsOnline(mode);
  const chosen = chosenOf(row.items, row.chosenItemId);

  if (!redeemsInStore(mode)) {
    // One answer — one gift, or the pick — is today's redirect, unchanged. No
    // destination is a dead end: there is nowhere to send this person.
    if (chosen) {
      const destination = destinationOf(chosen, row);
      if (!destination) error(404, GONE);
      if (!isPrefetch(request)) await stampClick(row.id, chosen.id);
      redirect(302, destination);
    }
    // A choice with no working door on any gift is that same dead end with
    // more steps, so it gets the same answer.
    if (!row.items.some((item) => destinationOf(item, row))) error(404, GONE);
  }

  // No customer join and no guest name in this payload: everything a load
  // returns is serialized into the page, and this URL is a bearer credential
  // that link scanners prefetch. The item ids are in it because the doors post
  // one back — they name a gift inside an offer the holder of this token
  // already has, and every action re-checks that they do.
  return {
    restaurantName: row.restaurantName,
    logoKey: row.logoKey,
    /** The restaurant's ink for the guest paper (`$lib/guest-accent`). */
    accent: row.accent,
    timezone: row.timezone,
    isDemo: row.isDemo,
    /** Whether the gifts can be redeemed at the counter — the mode, per page. */
    canRedeemInStore: redeemsInStore(mode),
    /**
     * How many gifts this offer carries, whatever is shown. A guest who picked
     * one of three is told it is their pick; a guest who only ever had one is
     * not.
     */
    optionCount: row.items.length,
    /** The pick alone once there is one; every gift while there is a choice. */
    items: giftsToShow(row.items, row.chosenItemId).map((item) => ({
      id: item.id,
      description: item.description,
      promoCode: item.promoCode,
      /**
       * Whether this gift's online door is drawn. `both` without an ordering
       * site is a restaurant the setup gap already flags; a guest holding a
       * working gift gets the one door that works rather than a dead link.
       */
      canOrderOnline: online && Boolean(destinationOf(item, row))
    })),
    /**
     * The offer's redemption: the stored instant, for the settled "Redeemed on
     * {date}" badge, and its age, for the live screen. Only a picked gift can
     * be redeemed, so these belong to the one ticket shown once there is one.
     * The age rather than the instant is what the countdown anchors on: the
     * client maps it onto its own clock, so a phone minutes off the server
     * still counts down from the true age (see $lib/redeem-window).
     */
    redeemedAt: row.redeemedAt?.toISOString() ?? null,
    redeemedAgoMs: row.redeemedAt ? ageOf(row.redeemedAt) : null
  };
};

const TOO_MANY = 'Too many attempts — please try again in a little while.';

/**
 * Which gift the posted form names, or a 404.
 *
 * Looked up among **every** gift on the offer, not just the ones shown, so a
 * tap from a tab opened before the pick reaches the write and is refused with
 * a reason rather than a dead end. An id from another guest's offer — or
 * another restaurant's — matches nothing, the same answer as a bad token.
 */
function itemFrom<T extends { id: string }>(row: { items: T[] }, body: FormData): T {
  const id = body.get('item')?.toString() ?? '';
  const found = row.items.find((item) => item.id === id);
  if (!found) error(404, GONE);
  return found;
}

export const actions: Actions = {
  /**
   * The online door on one gift. Picks it and stamps the click (first click
   * wins, never on a prefetch — but a POST is never prefetched) and sends the
   * guest to its destination. A plain form submit, not `enhance`: the redirect
   * leaves this origin, and `applyAction` would hand it to `goto()`, which
   * refuses.
   *
   * A tap on a gift other than the pick is refused. Without `enhance` that
   * re-renders the page, which now shows the pick, with the message above it.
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
   * The in-store door: the guest marking their own gift redeemed, in front of
   * staff, which also makes it their pick. There is no auth check — the token
   * is the credential — and the safeguard that staff actually witness it is the
   * page's copy and the screen that follows, not a technical gate (decisions.md
   * §50). The token comes from the URL, never the body.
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
      error(404, GONE);
    }

    // An online-only restaurant has no in-store door; a POST to one is a
    // crafted request, not a guest, and gets the same answer as a bad token.
    if (!redeemsInStore(parseRedemption(row.redemption) ?? 'online')) error(404, GONE);

    const item = itemFrom(row, await request.formData());

    if (!(await consumeRateLimit(`go-redeem:offer:${row.id}`, 10, 3600))) {
      return fail(429, { message: TOO_MANY, item: item.id });
    }

    const result = await redeemOffer(row.id, item.id);
    // Every failure names the gift it was about, so the page raises the message
    // on that ticket; a lost pick also says so above the page, since the ticket
    // it was about is no longer drawn once the re-fetch lands.
    if (!result.ok) {
      return fail(409, {
        message: result.reason === 'chosen' ? CHOICE_REFUSED : REDEEM_REFUSED,
        item: item.id,
        refused: result.reason
      });
    }

    // The age at response time rather than zero, so any latency between the
    // stamp and this response shortens the window instead of extending it.
    return {
      redeemed: true as const,
      item: item.id,
      redeemedAgoMs: ageOf(result.redeemedAt)
    };
  }
};
