import { error, fail, redirect } from '@sveltejs/kit';
import { openOffer, redeemInStore, TOO_MANY, useOnline } from '$lib/server/offer-doors';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

/**
 * The tracked offer link, the one URL every guest offer message carries. It must
 * stay this URL: the SMS templates are sized to it and it is already in inboxes.
 * What each door does is `offer-doors.ts`; this route is its HTTP. The doors are
 * POSTs so a scanner's GET cannot stamp or pick, and a redirect is a 302, never
 * a 301, since the destination is editable.
 */

const GONE = 'That link is no longer available.';

/** Mail clients and link scanners fetch links the guest never tapped. */
function isPrefetch(request: Request): boolean {
  return (
    request.method === 'HEAD' ||
    Boolean(request.headers.get('sec-purpose')?.includes('prefetch')) ||
    request.headers.get('purpose') === 'prefetch'
  );
}

/** The gift the posted form names. */
const itemOf = async (request: Request) => (await request.formData()).get('item')?.toString() ?? '';

export const load: PageServerLoad = async ({ params, request }) => {
  const opened = await openOffer(params.token, { prefetch: isPrefetch(request) });
  if (opened.kind === 'gone') error(404, GONE);
  if (opened.kind === 'redirect') redirect(302, opened.to);
  return opened.view;
};

export const actions: Actions = {
  /**
   * The online door on one gift. A plain form submit, not `enhance`: the
   * redirect leaves this origin, and `applyAction` would hand it to `goto()`,
   * which refuses.
   */
  online: async ({ params, request }: RequestEvent) => {
    const used = await useOnline(params.token, await itemOf(request));
    if (used.kind === 'gone') error(404, GONE);
    if (used.kind === 'refused') {
      return fail(409, { message: used.message, item: used.item, refused: 'chosen' as const });
    }
    redirect(302, used.to);
  },

  /** The in-store door. The token comes from the URL, never the body. */
  redeem: async ({ params, request, getClientAddress }: RequestEvent) => {
    const redeemed = await redeemInStore(params.token, await itemOf(request), getClientAddress());
    if (redeemed.kind === 'gone') error(404, GONE);
    if (redeemed.kind === 'limited') return fail(429, { message: TOO_MANY });
    if (redeemed.kind === 'refused') {
      // Every refusal names its gift, so the page raises the message on that ticket.
      return redeemed.reason === 'limited'
        ? fail(429, { message: redeemed.message, item: redeemed.item })
        : fail(409, { message: redeemed.message, item: redeemed.item, refused: redeemed.reason });
    }
    return { redeemed: true as const, item: redeemed.item, redeemedAgoMs: redeemed.redeemedAgoMs };
  }
};
