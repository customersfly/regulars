import { error, invalid, redirect } from '@sveltejs/kit';
import { form, getRequestEvent } from '$app/server';
import * as v from 'valibot';
import { redeem, stampCall, stampClick } from '#lib/server/doors.js';

/**
 * The gift page's three doors. Every door is a POST, so a scanner's GET can neither stamp nor
 * pick. The gift is the button pressed (`item`); the token is the page's own URL, never the body.
 * A refusal is a plain-string `invalid` the page raises above the tickets.
 */

const GONE = 'This gift link doesn’t work';

const door = v.object({ item: v.pipe(v.optional(v.string(), ''), v.trim()) });

const token = () => getRequestEvent().params.token ?? '';

/** Picks the gift, stamps the click and leaves for the ordering site, with or without scripts. */
export const orderOnline = form(door, async ({ item }) => {
  const used = await stampClick(token(), item);
  if (used.kind === 'gone') error(404, GONE);
  if (used.kind === 'refused') invalid(used.message);
  redirect(303, used.to, { external: true });
});

/** The stamp beside the dial the page already made inside the tap. */
export const callToOrder = form(door, async ({ item }) => {
  const called = await stampCall(token(), item);
  if (called.kind === 'gone') error(404, GONE);
  if (called.kind === 'refused') invalid(called.message);
  return { called: true };
});

/** The guest's own tap in front of staff. */
export const redeemInStore = form(door, async ({ item }) => {
  const redeemed = await redeem(token(), item, getRequestEvent().getClientAddress());
  if (redeemed.kind === 'gone') error(404, GONE);
  if (redeemed.kind === 'refused') invalid(redeemed.message);
  return { redeemedAgoMs: redeemed.redeemedAgoMs };
});
