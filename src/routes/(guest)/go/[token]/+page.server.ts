import { error, fail, redirect } from '@sveltejs/kit';
import {
  openOffer,
  redeemInStore,
  useByPhone,
  useOnline,
  type Refusal
} from '#lib/server/offer-doors.js';
import { formText } from '#lib/server/validation.js';
import type { Actions, PageServerLoad } from './$types';

/**
 * The tracked offer link, the one URL every guest offer message carries. It must
 * stay this URL: the SMS templates are sized to it and it is already in inboxes.
 * What each door does is `offer-doors.ts`; this route is its HTTP. The doors are
 * POSTs so a scanner's GET cannot stamp or pick, and a redirect is a 302, never
 * a 301, since the destination is editable. The call door is a form too: the
 * page dials from inside the tap, and the stamp lands with or without scripts.
 */

const GONE = 'This gift link doesn’t work';

/** Mail clients and link scanners fetch links the guest never tapped. */
function isPrefetch(request: Request): boolean {
  return (
    request.method === 'HEAD' ||
    Boolean(request.headers.get('sec-purpose')?.includes('prefetch')) ||
    request.headers.get('purpose') === 'prefetch'
  );
}

/** The gift the posted form names. */
const itemOf = async (request: Request) => formText(await request.formData(), 'item');

/** A door's refusal, named on its gift so the page raises the message on that ticket. */
const refused = ({ reason, message, item }: Refusal) =>
  fail(reason === 'limited' ? 429 : 409, { message, item, refused: reason });

export const load: PageServerLoad = async ({ params, request }) => {
  const opened = await openOffer(params.token, { prefetch: isPrefetch(request) });
  if (opened.kind === 'gone') error(404, GONE);
  if (opened.kind === 'redirect') redirect(302, opened.to, { external: true });
  return opened.view;
};

export const actions: Actions = {
  /**
   * The online door on one gift. A plain form submit, not `enhance`: the
   * redirect leaves this origin, and `applyAction` would hand it to `goto()`,
   * which refuses.
   */
  online: async ({ params, request }) => {
    const used = await useOnline(params.token, await itemOf(request));
    if (used.kind === 'gone') error(404, GONE);
    if (used.kind === 'refused') return refused(used);
    redirect(302, used.to, { external: true });
  },

  /** The call door's stamp; the page has already dialled from inside the tap. */
  call: async ({ params, request }) => {
    const called = await useByPhone(params.token, await itemOf(request));
    if (called.kind === 'gone') error(404, GONE);
    if (called.kind === 'refused') return refused(called);
    return { called: true as const, item: called.item };
  },

  /** The in-store door. The token comes from the URL, never the body. */
  redeem: async ({ params, request, getClientAddress }) => {
    const redeemed = await redeemInStore(params.token, await itemOf(request), getClientAddress());
    if (redeemed.kind === 'gone') error(404, GONE);
    if (redeemed.kind === 'limited') return fail(429, { message: redeemed.message });
    if (redeemed.kind === 'refused') return refused(redeemed);
    return { redeemed: true as const, item: redeemed.item, redeemedAgoMs: redeemed.redeemedAgoMs };
  }
};
