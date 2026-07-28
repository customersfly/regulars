import { fail } from '@sveltejs/kit';
import { restaurantFromParams } from '$lib/server/admin-routes';
import { parsePage } from '$lib/server/paging';
import {
  extendExpiry,
  listOffers,
  offerTotals,
  overrideCheckAmount,
  parseFilter,
  undoRedemption
} from '$lib/server/redemptions';
import { parseCheckAmountCents } from '$lib/server/validation';
import type { Actions, PageServerLoad } from './$types';

// Wiring only. Authorization is the /admin guard in +layout.server.ts, which
// every route under the prefix inherits.

export const load: PageServerLoad = async (event) => {
  const rest = await restaurantFromParams(event);
  const filter = parseFilter(event.url.searchParams.get('filter'));
  const [offers, totals] = await Promise.all([
    listOffers(rest.id, parsePage(event.url), filter),
    offerTotals(rest.id)
  ]);
  return { restaurant: rest, filter, offers, totals };
};

// The offer id comes from the form — it names a row rather than a route — and
// every function in redemptions.ts re-scopes it to this restaurant inside its
// own WHERE, so a posted id from another restaurant matches nothing.
export const actions: Actions = {
  undo: async (event) => {
    const rest = await restaurantFromParams(event);
    const id = (await event.request.formData()).get('offerId')?.toString() ?? '';
    const result = await undoRedemption(rest.id, id);
    if (!result.ok) {
      return fail(400, {
        message:
          result.reason === 'slot-taken'
            ? 'This guest has since been issued another offer from the same send. Redeem or let that one expire before undoing this.'
            : 'That offer is not redeemed.'
      });
    }
    return { undone: true as const };
  },

  recordCheck: async (event) => {
    const rest = await restaurantFromParams(event);
    const formData = await event.request.formData();
    const id = formData.get('offerId')?.toString() ?? '';
    const raw = (formData.get('amount')?.toString() ?? '').trim();

    // An empty box clears the amount — the way to say "staff typed a number
    // that never happened" without undoing the redemption itself. Anything
    // non-empty goes through the same parser the redeem page uses, so the two
    // writers of this column cannot disagree about what a valid figure is.
    let cents: number | null = null;
    if (raw) {
      cents = parseCheckAmountCents(raw);
      if (cents === null) return fail(400, { message: 'Please enter a valid amount.' });
    }

    const result = await overrideCheckAmount(rest.id, id, cents);
    if (!result.ok) return fail(400, { message: 'That offer is not redeemed.' });
    return { checkSaved: true as const };
  },

  extend: async (event) => {
    const rest = await restaurantFromParams(event);
    const formData = await event.request.formData();
    const id = formData.get('offerId')?.toString() ?? '';
    const days = Number(formData.get('days')?.toString() ?? '');
    if (!Number.isInteger(days) || days < 1 || days > 365) {
      return fail(400, { message: 'Choose between 1 and 365 days.' });
    }

    const result = await extendExpiry(rest.id, id, days, rest.timezone);
    if (!result.ok) {
      return fail(400, {
        message:
          result.reason === 'redeemed'
            ? 'That offer is redeemed — undo the redemption first.'
            : result.reason === 'not-later'
              ? 'That is not later than the current expiry.'
              : 'That offer no longer exists.'
      });
    }
    return { extended: true as const };
  }
};
