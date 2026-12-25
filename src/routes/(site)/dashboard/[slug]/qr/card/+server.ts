import { error } from '@sveltejs/kit';
import { requireRestaurant } from '#lib/server/guards.js';
import { findPartner } from '#lib/server/partners.js';
import { cardDownload } from '#lib/server/qr.js';
import type { RequestHandler } from './$types';

/**
 * The uploaded table card, `{slug}-table-card.pdf`, or `?partner=key` for an active partner's
 * window card. Uploading is the operator's; owners download.
 */
export const GET: RequestHandler = async ({ params, url }) => {
  const r = await requireRestaurant(params.slug);
  const key = url.searchParams.get('partner');
  const p = key ? await findPartner(r.id, key) : undefined;
  if (key && (!p || p.retiredAt)) error(404, 'That partner code was not found.');
  return cardDownload(r, p);
};
