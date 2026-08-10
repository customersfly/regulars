import { error, fail, redirect } from '@sveltejs/kit';
import { and, eq, gt, isNull } from 'drizzle-orm';
import { isAdmin } from '$lib/server/auth';
import { db } from '$lib/server/db';
import { campaign, customer, offer, restaurant } from '$lib/server/db/schema';
import { DEMO_OFFER_COOKIE } from '$lib/server/demo';
import { isMember } from '$lib/server/membership';
import { consumeRateLimit } from '$lib/server/rate-limit';
import { loginUrlFor } from '$lib/server/redirect';
import { sendReviewRequestNow } from '$lib/server/sequence';
import { formatOfferDate } from '$lib/server/time';
import { parseCheckAmountCents } from '$lib/server/validation';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

// The redeem page is login-free in demo mode, so throttle its writes per IP to
// blunt code enumeration and stop unbounded unauthenticated updates.
function limitRedeem(event: RequestEvent): Promise<boolean> {
  return consumeRateLimit(`redeem:ip:${event.getClientAddress()}`, 60, 3600);
}

async function lookupByCode(code: string) {
  const [row] = await db
    .select({
      offer,
      restaurant,
      customer,
      sequenceChannels: campaign.sequenceChannels,
      reviewChannels: campaign.reviewChannels
    })
    .from(offer)
    .innerJoin(restaurant, eq(offer.restaurantId, restaurant.id))
    .innerJoin(customer, eq(offer.customerId, customer.id))
    // For the review request this page now sends, which reads `reviewChannels`
    // (both columns are selected so the row satisfies the sequence job's `Row`
    // shape). The stages hang off the campaign that issued the offer, because
    // `kind` is the stage and not the campaign (decisions.md §6), so this join
    // is the only way to ask whether they text — the same one
    // `dueReviewRequests` makes. A join rather than a
    // second lookup inside the action: `offer.campaign_id` is NOT NULL behind a
    // foreign key so it cannot drop a row, and it costs no extra round trip on
    // a request a staff phone is waiting on.
    .innerJoin(campaign, eq(campaign.id, offer.campaignId))
    .where(eq(offer.code, code))
    .limit(1);
  return row;
}

function normalizeCode(raw: FormDataEntryValue | string | null): string {
  return (raw?.toString() ?? '').trim().toUpperCase();
}

function offerStatus(row: NonNullable<Awaited<ReturnType<typeof lookupByCode>>>) {
  return row.offer.redeemedAt
    ? ('redeemed' as const)
    : row.offer.expiresAt <= new Date()
      ? ('expired' as const)
      : ('valid' as const);
}

/**
 * Who may redeem this offer. The demo restaurant stays open — playing the staff
 * role without an account is the point of the walkthrough (functional spec §8).
 * Every real restaurant needs its own staff credential, or a CustomersFly admin.
 *
 * Owners are deliberately excluded even for their own restaurant: their view is
 * read-only, and redemption is the one write that moves the revenue numbers
 * their dashboard reports.
 */
async function assertCanRedeem(
  row: NonNullable<Awaited<ReturnType<typeof lookupByCode>>>,
  event: RequestEvent
) {
  if (row.restaurant.isDemo) return;

  const { user } = event.locals;
  // Signed out on a restaurant phone that just scanned a QR: send them to log
  // in and come straight back to the code they scanned. The return path is
  // built from the code rather than event.url, which in a form action is
  // `/redeem?/redeem` — the scanned code already stripped out of it.
  if (!user) redirect(302, loginUrlFor(`/redeem?code=${encodeURIComponent(row.offer.code)}`));
  if (isAdmin(user)) return;

  if (user.role === 'staff') {
    // A staff login holds exactly one membership — its identity *is* a
    // restaurant — so this asks the same question the old scalar comparison
    // did, through the one mechanism that now answers it.
    if (await isMember(user.id, row.restaurant.id)) return;
    error(403, 'This offer belongs to a different restaurant.');
  }

  // Signed in, but as an owner (or anything else that isn't staff). Their
  // restaurant may well be the right one, so don't claim otherwise.
  error(403, 'Only restaurant staff can redeem offers.');
}

export const load: PageServerLoad = async (event) => {
  const code = normalizeCode(event.url.searchParams.get('code'));
  // With no offer looked up there is no restaurant to ask, so fall back to the
  // demo walkthrough's own cookie. Being signed out is NOT the same signal: a
  // real staff member whose session expired would then be shown "no staff
  // login needed", which is the opposite of what happens when they enter a code.
  const isDemoVisitor = !!event.cookies.get(DEMO_OFFER_COOKIE);

  if (!code) return { code: '', isDemo: isDemoVisitor, lookup: null };

  const row = await lookupByCode(code);
  if (!row) return { code, isDemo: isDemoVisitor, lookup: { status: 'not-found' as const } };
  await assertCanRedeem(row, event);

  const tz = row.restaurant.timezone;
  return {
    code,
    isDemo: row.restaurant.isDemo,
    lookup: {
      status: offerStatus(row),
      firstName: row.customer.firstName,
      description: row.offer.description,
      restaurantName: row.restaurant.name,
      // Formatted in the restaurant's zone so the date is consistent everywhere.
      expiresLabel: formatOfferDate(row.offer.expiresAt, tz),
      redeemedLabel: row.offer.redeemedAt ? formatOfferDate(row.offer.redeemedAt, tz) : null,
      checkAmountCents: row.offer.checkAmountCents
    }
  };
};

export const actions: Actions = {
  redeem: async (event) => {
    if (!(await limitRedeem(event))) {
      return fail(429, { message: 'Too many attempts — please try again in a little while.' });
    }
    const formData = await event.request.formData();
    const code = normalizeCode(formData.get('code'));
    if (!code) return fail(400, { message: 'Missing offer code.' });

    const row = await lookupByCode(code);
    if (!row) return fail(404, { message: 'That code was not found.' });
    await assertCanRedeem(row, event);

    // One-time redemption enforced at the database level: a conditional
    // UPDATE that only lands if the offer is still unredeemed and unexpired
    // (neon-http has no interactive transactions — this is the atomic path).
    const redeemedAt = new Date();
    const updated = await db
      .update(offer)
      .set({ redeemedAt })
      .where(
        and(eq(offer.id, row.offer.id), isNull(offer.redeemedAt), gt(offer.expiresAt, new Date()))
      )
      .returning({ id: offer.id });

    if (updated.length === 0) {
      // Re-read to report the real reason: the snapshot above is from before
      // the update, so in a redeem race the loser's `row` still looks valid.
      const [fresh] = await db
        .select({ redeemedAt: offer.redeemedAt })
        .from(offer)
        .where(eq(offer.id, row.offer.id))
        .limit(1);
      const alreadyRedeemed = (fresh ?? row.offer).redeemedAt !== null;
      return fail(409, {
        failedStatus: alreadyRedeemed ? ('redeemed' as const) : ('expired' as const),
        message: alreadyRedeemed ? 'This offer was already redeemed.' : 'This offer has expired.'
      });
    }

    // Past the guard above, so only the request that actually redeemed the
    // offer sends: the loser of a redeem race mails nobody.
    //
    // Awaited, like the welcome send at signup, and for the same reason —
    // handing this to a background task would buy back a few hundred
    // milliseconds and give up ever knowing whether it went out. It never
    // throws: the redemption is already written and already succeeded, and a
    // message is not worth failing it over.
    //
    // The claim inside is what stops the hourly backstop sending a second copy;
    // nothing about the timing of the two is doing that work.
    await sendReviewRequestNow({ ...row, offer: { ...row.offer, redeemedAt } }, event.url.origin);
    return { redeemed: true as const };
  },

  recordCheck: async (event) => {
    if (!(await limitRedeem(event))) {
      return fail(429, {
        redeemed: true as const,
        message: 'Too many attempts — please try again in a little while.'
      });
    }
    const formData = await event.request.formData();
    const code = normalizeCode(formData.get('code'));
    const amountRaw = (formData.get('amount')?.toString() ?? '').trim();

    const cents = parseCheckAmountCents(amountRaw);
    if (cents === null) {
      return fail(400, { redeemed: true as const, message: 'Please enter a valid amount.' });
    }

    const row = await lookupByCode(code);
    if (!row) return fail(404, { message: 'That code was not found.' });
    await assertCanRedeem(row, event);
    if (!row.offer.redeemedAt) {
      return fail(409, { message: 'Confirm the redemption before recording a check amount.' });
    }

    // First write wins: guarding on a null amount stops the value being
    // overwritten on repeat calls (staff corrections are an admin action). If
    // the guard matches no row, an amount is already on file — report that
    // honestly rather than falsely confirming this value was saved.
    const updated = await db
      .update(offer)
      .set({ checkAmountCents: cents })
      .where(and(eq(offer.id, row.offer.id), isNull(offer.checkAmountCents)))
      .returning({ id: offer.id });
    if (updated.length === 0) {
      return { redeemed: true as const, alreadyRecorded: true as const };
    }
    return { redeemed: true as const, checkSaved: true as const };
  }
};
