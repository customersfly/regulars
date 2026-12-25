import { error, invalid } from '@sveltejs/kit';
import { form } from '$app/server';
import * as v from 'valibot';
import { requireRestaurantById } from '#lib/server/guards.js';
import { partnerById } from '#lib/server/partners.js';
import { removeCard as remove, storeCard, type Card } from '#lib/server/qr.js';

/**
 * The one upload and removal for printable cards, the restaurant's table card and each
 * partner's window card alike. Keyed by the card's owner (`.for(card.id)`); the restaurant is
 * posted beside it and a partner must belong to it.
 */
const cardOf = v.object({
  id: v.pipe(v.string(), v.minLength(1)),
  of: v.picklist(['restaurant', 'partner']),
  restaurantId: v.pipe(v.string(), v.minLength(1)),
});

/** The card and the key its PDF is stored under now, for an admin of its restaurant. */
async function locate({ id, of, restaurantId }: v.InferOutput<typeof cardOf>) {
  const r = await requireRestaurantById(restaurantId);
  if (of === 'restaurant') {
    if (id !== r.id) error(404, 'That card was not found.');
    return { card: { of, id } satisfies Card, oldKey: r.qrPdfKey };
  }
  const p = await partnerById(id);
  if (!p || p.restaurantId !== r.id) error(404, 'That partner was not found.');
  return { card: { of, id } satisfies Card, oldKey: p.qrPdfKey };
}

export const uploadCard = form(
  v.object({ ...cardOf.entries, pdf: v.optional(v.file()) }),
  async ({ pdf, ...which }) => {
    const { card, oldKey } = await locate(which);
    const outcome = await storeCard(card, oldKey, pdf);
    if ('problem' in outcome) invalid(outcome.problem);
    return { uploaded: true };
  },
);

export const removeCard = form(cardOf, async (which) => {
  const { card, oldKey } = await locate(which);
  if (!(await remove(card, oldKey))) invalid('The card could not be removed just now. Try again.');
  return { removed: true };
});
