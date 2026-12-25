import { error } from '@sveltejs/kit';
import { form, getRequestEvent, query } from '$app/server';
import * as v from 'valibot';
import { requireRestaurantById } from '#lib/server/guards.js';
import * as partners from '#lib/server/partners.js';
import { printable, qrSvg } from '#lib/server/qr.js';
import { refuse } from '#lib/server/refuse.js';

const id = v.pipe(v.string(), v.minLength(1));
// Read here, not in the page: inside a query only the request itself may be read.
const originOf = () => new URL(getRequestEvent().request.url).origin;

/** The restaurant's own code and card, and every partner code with its signups. */
export const getPrint = query(id, async (restaurantId) => {
  const r = await requireRestaurantById(restaurantId);
  const origin = originOf();
  const list = await partners.listPartners(r.id);
  return {
    restaurant: { id: r.id, slug: r.slug, timezone: r.timezone },
    print: await printable(origin, r),
    partners: list.map((p) => {
      const url = partners.partnerSignupUrl(origin, r.slug, p.key);
      return {
        id: p.id,
        name: p.name,
        key: p.key,
        retired: p.retiredAt !== null,
        hasCard: p.qrPdfKey !== null,
        signups: p.signups,
        url,
        svg: qrSvg(url),
      };
    }),
  };
});

/** One partner's code and window card. */
export const getPartnerPrint = query(
  v.object({ id, key: v.string() }),
  async ({ id: restaurantId, key }) => {
    const r = await requireRestaurantById(restaurantId);
    const p = await partners.findPartner(r.id, key);
    if (!p) error(404, 'That partner code was not found.');
    const signups =
      (await partners.listPartners(r.id)).find((row) => row.id === p.id)?.signups ?? 0;
    return {
      restaurant: { id: r.id, slug: r.slug, timezone: r.timezone },
      partner: { id: p.id, name: p.name, key: p.key, retired: p.retiredAt !== null, signups },
      print: await printable(originOf(), r, p),
    };
  },
);

/** A new partner code. Its key is printed, so it never changes afterwards. */
export const addPartner = form(
  v.object({ id, name: v.optional(v.string(), ''), key: v.optional(v.string(), '') }),
  async ({ id: restaurantId, ...input }, issue) => {
    const r = await requireRestaurantById(restaurantId);
    const outcome = await partners.addPartner(r.id, input);
    if ('problems' in outcome) refuse(issue, outcome.problems);
    return { name: outcome.partner.name };
  },
);

/**
 * Retires or restores a partner, keyed by the partner (`.for(partner.id)`). The state asked
 * for, never a flip; a retired code still credits its partner.
 */
export const retirePartner = form(
  v.object({ id, restaurantId: id, retired: v.picklist(['true', 'false']) }),
  async ({ id: partnerId, restaurantId, retired }) => {
    const r = await requireRestaurantById(restaurantId);
    const row = await partners.setPartnerRetired(r.id, partnerId, retired === 'true');
    if (!row) error(404, 'That partner was not found.');
    return { name: row.name, retired: row.retiredAt !== null };
  },
);
