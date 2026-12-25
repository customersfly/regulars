import { invalid } from '@sveltejs/kit';
import { form } from '$app/server';
import * as v from 'valibot';
import * as gifts from '#lib/server/campaigns.js';
import { requireRestaurant } from '#lib/server/guards.js';
import { refuse } from '#lib/server/refuse.js';
import { LIBRARY } from '#lib/components/campaigns/library.js';

/**
 * The gift forms of the campaign screens: an automation's set and the library broadcasts draw
 * on. `.for(id)` posts the gift's id (or, to add, the set's campaign id or `LIBRARY`); every
 * write is scoped by the guarded restaurant, so another restaurant's id matches nothing.
 */

const text = v.optional(v.string(), '');
const slug = v.pipe(v.string(), v.minLength(1));
const id = v.pipe(v.string(), v.minLength(1));
const fields = { id, slug, name: text, description: text, promoCode: text, orderingUrl: text };
const GONE = 'That gift is not here any more. Reload the page.';

export const addGift = form(v.object(fields), async ({ id, slug, ...input }, issue) => {
  const r = await requireRestaurant(slug);
  const added = await gifts.addGift(r.id, id === LIBRARY ? null : id, input);
  if ('problems' in added) refuse(issue, added.problems);
  return { id: added.id };
});

export const editGift = form(v.object(fields), async ({ id, slug, ...input }, issue) => {
  const r = await requireRestaurant(slug);
  const saved = await gifts.editGift(r.id, id, input);
  if ('problems' in saved) refuse(issue, saved.problems);
  return { saved: true };
});

// The direction is posted, not a position: a stale page cannot misplace a gift.
export const moveGift = form(
  v.object({ id, slug, direction: v.picklist(['up', 'down']) }),
  async ({ id, slug, direction }) => {
    const r = await requireRestaurant(slug);
    if (!(await gifts.moveGift(r.id, id, direction))) invalid(GONE);
    return { moved: true };
  },
);

export const retireGift = form(v.object({ id, slug }), async ({ id, slug }) => {
  const r = await requireRestaurant(slug);
  const retired = await gifts.retireGift(r.id, id);
  if ('problems' in retired) invalid(retired.problems[0][1]);
  return { retired: true };
});

export const restoreGift = form(v.object({ id, slug }), async ({ id, slug }) => {
  const r = await requireRestaurant(slug);
  const restored = await gifts.restoreGift(r.id, id);
  if ('problems' in restored) invalid(restored.problems[0][1]);
  return { restored: true };
});
