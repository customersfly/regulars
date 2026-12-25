import { error } from '@sveltejs/kit';
import { requireRestaurantById } from '#lib/server/guards.js';
import { findPartner } from '#lib/server/partners.js';
import { cardDownload } from '#lib/server/qr.js';
import type { RequestHandler } from './$types';

/** The stored table card PDF, or `?partner=key` for a partner's window card. */
export const GET: RequestHandler = async ({ params, url }) => {
  const r = await requireRestaurantById(params.id);
  const key = url.searchParams.get('partner');
  const p = key ? await findPartner(r.id, key) : undefined;
  if (key && !p) error(404, 'That partner code was not found.');
  return cardDownload(r, p);
};
