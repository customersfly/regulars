import { and, asc, eq, isNull, or, sql } from 'drizzle-orm';
import { redeemsInStore, redeemsOnline } from '#lib/redemption.js';
import { db } from '#lib/server/db/index.js';
import { customer, offer, offerItem, restaurant } from '#lib/server/db/schema.js';
import { clientKey } from '#lib/server/client-address.js';
import { errorCode } from '#lib/server/error-code.js';
import { consumeRateLimit } from '#lib/server/rate-limit.js';
import { shareableReferral } from '#lib/server/referrals.js';

/**
 * An offer's doors behind its `/go/{token}` link: what opening it shows and what each door
 * writes. Online picks the gift and stamps the click on the way to the ordering site; a call is
 * the same click with `called_at` beside it; in store is the guest's own tap in front of staff.
 * Each door is ONE conditional UPDATE writing its stamp and the pick together, first write
 * only, for a gift of this offer, never changing a pick already made. The token is the whole
 * credential.
 */

const CHOSEN = 'You’ve already picked a different gift. It’s the one shown here.';
const REDEEMED = 'This gift has already been redeemed.';
const TOO_MANY = 'Too many attempts. Please try again in a little while.';

type Gone = { kind: 'gone' };
type Redirect = { kind: 'redirect'; to: string };
/** A door that refused, with what to tell the guest. */
export type Refused = {
  kind: 'refused';
  reason: 'chosen' | 'redeemed' | 'limited';
  message: string;
};

interface Item {
  id: string;
  description: string;
  promoCode: string | null;
  orderingUrl: string | null;
}

/** The offer behind a token with every gift it was issued, or undefined for no such offer. */
async function find(token: string) {
  if (!token) return undefined;
  const [row] = await db()
    .select({
      id: offer.id,
      customerId: offer.customerId,
      chosenItemId: offer.chosenItemId,
      redeemedAt: offer.redeemedAt,
      restaurant: {
        id: restaurant.id,
        name: restaurant.name,
        logoKey: restaurant.logoKey,
        accent: restaurant.accent,
        timezone: restaurant.timezone,
        redemption: restaurant.redemption,
        orderingUrl: restaurant.orderingUrl,
        orderingPhone: restaurant.orderingPhone,
        googleReviewUrl: restaurant.googleReviewUrl,
        isDemo: restaurant.isDemo,
        pausedAt: restaurant.pausedAt,
      },
    })
    .from(offer)
    .innerJoin(restaurant, eq(restaurant.id, offer.restaurantId))
    .where(eq(offer.token, token))
    .limit(1);
  if (!row) return undefined;
  const items: Item[] = await db()
    .select({
      id: offerItem.id,
      description: offerItem.description,
      promoCode: offerItem.promoCode,
      orderingUrl: offerItem.orderingUrl,
    })
    .from(offerItem)
    .where(eq(offerItem.offerId, row.id))
    .orderBy(asc(offerItem.position), asc(offerItem.id));
  // An offer with no gifts is no issuer's doing; it is an unknown token to the guest.
  return items.length ? { ...row, items } : undefined;
}

type Found = NonNullable<Awaited<ReturnType<typeof find>>>;

/** Where one gift's online door lands: its own link, else the restaurant's. */
const destinationOf = (item: Item, row: Found) => item.orderingUrl ?? row.restaurant.orderingUrl;

/** The call door's number, or null: it needs a phone and an online door. */
const callPhoneOf = (row: Found) =>
  redeemsOnline(row.restaurant.redemption) ? row.restaurant.orderingPhone : null;

/** The gift the guest holds once there is one answer: the pick, or the only gift. */
const answerOf = (row: Found) =>
  row.chosenItemId
    ? row.items.find((i) => i.id === row.chosenItemId)
    : row.items.length === 1
      ? row.items[0]
      : undefined;

/** How old the redemption is now: an age, so a skewed phone clock cannot move the countdown. */
const ageOf = (redeemedAt: Date) => Math.max(0, Date.now() - redeemedAt.getTime());

/**
 * The page as the guest sees it. No name and no token: the URL is a bearer credential that link
 * scanners fetch.
 */
async function viewOf(row: Found) {
  const online = redeemsOnline(row.restaurant.redemption);
  const chosen = row.chosenItemId;
  const [guest] = await db()
    .select({ id: customer.id, partnerId: customer.partnerId, referralCode: customer.referralCode })
    .from(customer)
    .where(eq(customer.id, row.customerId));
  return {
    restaurantName: row.restaurant.name,
    logoKey: row.restaurant.logoKey,
    accent: row.restaurant.accent,
    timezone: row.restaurant.timezone,
    isDemo: row.restaurant.isDemo,
    canRedeemInStore: redeemsInStore(row.restaurant.redemption),
    /** The call door's number (E.164) on every gift, or null for no call door. */
    callPhone: callPhoneOf(row),
    /** `/review/{token}` resolves the URL, which stays out of the payload. */
    hasReview: Boolean(row.restaurant.googleReviewUrl),
    /** The guest's own link and what it earns, offered once the gift is spent. */
    refer: guest ? await shareableReferral(row.restaurant, guest) : null,
    /** Every gift this offer carries, whatever is shown: a refusal may name one no longer drawn. */
    optionIds: row.items.map((i) => i.id),
    /** The pick alone once there is one; every gift while there is a choice. */
    items: row.items
      .filter((i) => !chosen || i.id === chosen)
      .map((i) => ({
        id: i.id,
        description: i.description,
        promoCode: i.promoCode,
        canOrderOnline: online && Boolean(destinationOf(i, row)),
      })),
    /** The instant for the "Enjoyed" stamp; the age for the staff screen's countdown. */
    redeemedAt: row.redeemedAt?.toISOString() ?? null,
    redeemedAgoMs: row.redeemedAt ? ageOf(row.redeemedAt) : null,
  };
}

export type OfferView = Awaited<ReturnType<typeof viewOf>>;

/**
 * What opening the link does. Online only, one answer (one gift, or a pick) and no phone:
 * stamp the click and redirect. A phone is a second answer, so it always gets the page (the
 * call door re-reads the page after its tap, and a redirect would leave mid-call). A prefetch
 * or HEAD (a mail client or scanner, never the guest) is redirected without a stamp.
 */
export async function openOffer(
  token: string,
  { prefetch }: { prefetch: boolean },
): Promise<Gone | Redirect | { kind: 'page'; view: OfferView }> {
  const row = await find(token);
  if (!row) return { kind: 'gone' };

  if (!redeemsInStore(row.restaurant.redemption) && !callPhoneOf(row)) {
    const answer = answerOf(row);
    if (answer) {
      const to = destinationOf(answer, row);
      if (!to) return { kind: 'gone' };
      if (!prefetch) await stampOrGoOn(row.id, answer.id, 'click');
      return { kind: 'redirect', to };
    }
    // A choice with nowhere to go on any gift is a dead end.
    if (!row.items.some((i) => destinationOf(i, row))) return { kind: 'gone' };
  }
  return { kind: 'page', view: await viewOf(row) };
}

/** The pick holds: nothing picked yet, or this gift. */
const pickAllows = (itemId: string) =>
  or(isNull(offer.chosenItemId), eq(offer.chosenItemId, itemId));

/** The gift is this offer's: a posted id from another offer can never become this pick. */
const belongs = (itemId: string) =>
  sql`exists (select 1 from ${offerItem} where ${offerItem.id} = ${itemId} and ${offerItem.offerId} = ${offer.id})`;

type Door = 'click' | 'call' | 'redeem';

// The redemption takes the app's clock, which its age on the page is measured against.
const stampsOf = (door: Door) =>
  door === 'redeem'
    ? { redeemedAt: new Date() }
    : {
        clickedAt: sql`coalesce(${offer.clickedAt}, now())`,
        ...(door === 'call' ? { calledAt: sql`coalesce(${offer.calledAt}, now())` } : {}),
      };

/**
 * The one statement behind every door: its stamp and the pick, only for a gift of this offer
 * and while the pick allows it; a redemption also only while unredeemed. Returns whether it
 * landed.
 */
async function stamp(offerId: string, itemId: string, door: Door) {
  const updated = await db()
    .update(offer)
    .set({ ...stampsOf(door), chosenItemId: itemId })
    .where(
      and(
        eq(offer.id, offerId),
        pickAllows(itemId),
        belongs(itemId),
        door === 'redeem' ? isNull(offer.redeemedAt) : undefined,
      ),
    )
    .returning({ redeemedAt: offer.redeemedAt });
  return updated[0];
}

const chosenElsewhere = (): Refused => ({ kind: 'refused', reason: 'chosen', message: CHOSEN });

/**
 * A click or a call that cannot be written must not strand the guest on the way to their order:
 * tried twice, then they go on unstamped. True unless the pick refused it.
 */
async function stampOrGoOn(offerId: string, itemId: string, door: 'click' | 'call') {
  for (let tries = 0; tries < 2; tries++) {
    try {
      return (await stamp(offerId, itemId, door)) !== undefined;
    } catch (e) {
      if (tries === 1) {
        console.error(`doors: the ${door} on offer ${offerId} was not recorded: ${errorCode(e)}`);
      }
    }
  }
  return true;
}

/** The online door on one gift: picks it, stamps the first click, and says where to send the guest. */
export async function stampClick(
  token: string,
  itemId: string,
): Promise<Gone | Redirect | Refused> {
  const row = await find(token);
  const item = row?.items.find((i) => i.id === itemId);
  if (!row || !item || !redeemsOnline(row.restaurant.redemption)) return { kind: 'gone' };
  const to = destinationOf(item, row);
  if (!to) return { kind: 'gone' };
  return (await stampOrGoOn(row.id, item.id, 'click'))
    ? { kind: 'redirect', to }
    : chosenElsewhere();
}

/**
 * The call door on one gift: the stamp beside the dial the page already made. A call is a
 * click with a `called_at` of its own, so it picks the gift and counts as a use.
 */
export async function stampCall(
  token: string,
  itemId: string,
): Promise<Gone | { kind: 'called' } | Refused> {
  const row = await find(token);
  const item = row?.items.find((i) => i.id === itemId);
  if (!row || !item || !callPhoneOf(row)) return { kind: 'gone' };
  return (await stampOrGoOn(row.id, item.id, 'call')) ? { kind: 'called' } : chosenElsewhere();
}

/**
 * The in-store door: the guest marking their gift redeemed in front of staff, exactly once,
 * which also makes it their pick. Misses are limited per address and hits per offer, so one
 * venue's shared Wi-Fi cannot spend every guest's budget.
 */
export async function redeem(
  token: string,
  itemId: string,
  clientAddress: string,
): Promise<Gone | { kind: 'redeemed'; redeemedAgoMs: number } | Refused> {
  const row = await find(token);
  if (!row) {
    if (!(await consumeRateLimit(`redeem:ip:${clientKey(clientAddress)}`, 60, 3600))) {
      return { kind: 'refused', reason: 'limited', message: TOO_MANY };
    }
    return { kind: 'gone' };
  }
  const item = row.items.find((i) => i.id === itemId);
  if (!item || !redeemsInStore(row.restaurant.redemption)) return { kind: 'gone' };
  if (!(await consumeRateLimit(`redeem:offer:${row.id}`, 10, 3600))) {
    return { kind: 'refused', reason: 'limited', message: TOO_MANY };
  }
  const landed = await stamp(row.id, item.id, 'redeem');
  if (landed?.redeemedAt) return { kind: 'redeemed', redeemedAgoMs: ageOf(landed.redeemedAt) };
  // Read again: the row this door started from predates the race it lost.
  const [now] = await db()
    .select({ chosenItemId: offer.chosenItemId })
    .from(offer)
    .where(eq(offer.id, row.id));
  return now?.chosenItemId && now.chosenItemId !== item.id
    ? chosenElsewhere()
    : { kind: 'refused', reason: 'redeemed', message: REDEEMED };
}

/** Where `/review/{token}` sends the guest: their restaurant's Google review page, or nowhere. */
export async function reviewDestination(token: string): Promise<string | null> {
  if (!token) return null;
  const [row] = await db()
    .select({ url: restaurant.googleReviewUrl })
    .from(offer)
    .innerJoin(restaurant, eq(restaurant.id, offer.restaurantId))
    .where(eq(offer.token, token))
    .limit(1);
  return row?.url ?? null;
}
