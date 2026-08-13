import { error, fail, redirect } from '@sveltejs/kit';
import { and, eq, isNull } from 'drizzle-orm';
import { isAdmin } from '$lib/server/auth';
import { db } from '$lib/server/db';
import { offer } from '$lib/server/db/schema';
import { DEMO_OFFER_COOKIE } from '$lib/server/demo';
import { isMember } from '$lib/server/membership';
import { consumeRateLimit } from '$lib/server/rate-limit';
import { findRedeemableOffer, redeemFailurePayload, redeemOffer } from '$lib/server/redeem-offer';
import { loginUrlFor } from '$lib/server/redirect';
import { formatOfferDate } from '$lib/server/time';
import { parseCheckAmountCents } from '$lib/server/validation';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

// The redeem page is login-free in demo mode, so throttle its writes per IP to
// blunt code enumeration and stop unbounded unauthenticated updates. A
// signed-in device draws on its own budget instead: the staff phone shares the
// venue's NAT with every guest, and the IP pool must not let one guest's junk
// requests block real redemptions at the counter. The staff budget is wider
// than the anonymous one because it is per restaurant (one shared login) and a
// redemption with a check amount spends two units per table.
function limitRedeem(event: RequestEvent): Promise<boolean> {
  const { user } = event.locals;
  return user
    ? consumeRateLimit(`redeem:user:${user.id}`, 240, 3600)
    : consumeRateLimit(`redeem:ip:${event.getClientAddress()}`, 60, 3600);
}

const lookupByCode = (code: string) => findRedeemableOffer(eq(offer.code, code));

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

    // The atomic write, the honest failure reason and the inline review
    // request all live in `redeemOffer`, shared with the guest's self-redeem.
    const result = await redeemOffer(row, event.url.origin);
    if (!result.ok) return fail(409, redeemFailurePayload(result.reason));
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
